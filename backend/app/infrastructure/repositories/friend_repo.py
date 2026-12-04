import secrets
from datetime import datetime

from sqlalchemy import delete, exists, func, literal, or_, select, update
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.infrastructure.db.tables import (
    FriendRequestNoticeRow,
    FriendRequestRow,
    FriendshipRow,
    HabitRow,
    HabitShareRow,
    UserRow,
)


def generate_friend_code() -> str:
    return secrets.token_urlsafe(9)


def _pair(a: int, b: int) -> tuple[int, int]:
    return (a, b) if a < b else (b, a)


class FriendRepo:
    def __init__(self, session: AsyncSession):
        self.session = session

    async def get_by_code(self, code: str) -> UserRow | None:
        result = await self.session.execute(select(UserRow).where(UserRow.friend_code == code))
        return result.scalar_one_or_none()

    async def ensure_code(self, user: UserRow) -> str:
        if user.friend_code is None:
            await self.session.execute(
                update(UserRow)
                .where(UserRow.id == user.id, UserRow.friend_code.is_(None))
                .values(friend_code=generate_friend_code())
                .execution_options(synchronize_session=False)
            )
            await self.session.commit()
            await self.session.refresh(user)
        return user.friend_code

    async def rotate_code(self, user: UserRow) -> str:
        user.friend_code = generate_friend_code()
        await self.session.commit()
        return user.friend_code

    async def get(self, a: int, b: int) -> FriendshipRow | None:
        low, high = _pair(a, b)
        query = select(FriendshipRow).where(
            FriendshipRow.user_low_id == low, FriendshipRow.user_high_id == high
        )
        return (await self.session.execute(query)).scalar_one_or_none()

    async def are_friends(self, a: int, b: int) -> bool:
        return await self.get(a, b) is not None

    async def _insert_friendship(self, a: int, b: int) -> None:
        low, high = _pair(a, b)
        result = await self.session.execute(
            insert(FriendshipRow)
            .values(user_low_id=low, user_high_id=high)
            .on_conflict_do_nothing(index_elements=["user_low_id", "user_high_id"])
        )
        if result.rowcount == 1:
            await self._delete_shares(a, b)
            await self._delete_shares(b, a)

    async def _clear_requests(self, a: int, b: int) -> None:
        await self.session.execute(
            delete(FriendRequestRow).where(
                or_(
                    (FriendRequestRow.from_user_id == a) & (FriendRequestRow.to_user_id == b),
                    (FriendRequestRow.from_user_id == b) & (FriendRequestRow.to_user_id == a),
                )
            )
        )

    async def add(self, a: int, b: int) -> FriendshipRow:
        if await self.get(a, b) is None:
            await self._insert_friendship(a, b)
        await self._clear_requests(a, b)
        await self.session.commit()
        return await self.get(a, b)

    async def accept_request(self, request_id: int, recipient_id: int) -> FriendshipRow | None:
        claimed = await self.session.execute(
            delete(FriendRequestRow)
            .where(FriendRequestRow.id == request_id, FriendRequestRow.to_user_id == recipient_id)
            .returning(FriendRequestRow.from_user_id)
        )
        sender_id = claimed.scalar_one_or_none()
        if sender_id is None:
            await self.session.rollback()
            return None
        await self._insert_friendship(sender_id, recipient_id)
        await self._clear_requests(sender_id, recipient_id)
        await self.session.commit()
        return await self.get(sender_id, recipient_id)

    async def remove(self, a: int, b: int) -> None:
        friendship = await self.get(a, b)
        if friendship is not None:
            await self.session.delete(friendship)
            await self._delete_shares(a, b)
            await self._delete_shares(b, a)
            await self.session.commit()

    async def _delete_shares(self, owner_id: int, viewer_id: int) -> None:
        owned = select(HabitRow.id).where(HabitRow.user_id == owner_id)
        await self.session.execute(
            delete(HabitShareRow).where(HabitShareRow.user_id == viewer_id, HabitShareRow.habit_id.in_(owned))
        )

    async def friends_of(self, user_id: int) -> list[tuple[UserRow, FriendshipRow]]:
        query = (
            select(UserRow, FriendshipRow)
            .join(
                FriendshipRow,
                or_(
                    (FriendshipRow.user_low_id == user_id) & (FriendshipRow.user_high_id == UserRow.id),
                    (FriendshipRow.user_high_id == user_id) & (FriendshipRow.user_low_id == UserRow.id),
                ),
            )
            .order_by(FriendshipRow.id.desc())
        )
        return [tuple(row) for row in (await self.session.execute(query)).all()]

    async def count(self, user_id: int) -> int:
        query = select(func.count()).select_from(FriendshipRow).where(
            or_(FriendshipRow.user_low_id == user_id, FriendshipRow.user_high_id == user_id)
        )
        return (await self.session.execute(query)).scalar_one()

    async def find_request(self, from_id: int, to_id: int) -> FriendRequestRow | None:
        query = select(FriendRequestRow).where(
            FriendRequestRow.from_user_id == from_id, FriendRequestRow.to_user_id == to_id
        )
        return (await self.session.execute(query)).scalar_one_or_none()

    async def create_request(self, from_id: int, to_id: int, max_outgoing: int) -> bool:
        low, high = _pair(from_id, to_id)
        not_friends = ~exists().where(
            FriendshipRow.user_low_id == low, FriendshipRow.user_high_id == high
        )
        under_cap = (
            select(func.count())
            .select_from(FriendRequestRow)
            .where(FriendRequestRow.from_user_id == from_id)
            .scalar_subquery()
            < max_outgoing
        )
        result = await self.session.execute(
            insert(FriendRequestRow)
            .from_select(
                ["from_user_id", "to_user_id"],
                select(literal(from_id), literal(to_id)).where(not_friends, under_cap),
            )
            .on_conflict_do_nothing(index_elements=["from_user_id", "to_user_id"])
        )
        await self.session.commit()
        return result.rowcount == 1

    async def delete_request(self, request_id: int, user_id: int, *, as_recipient: bool) -> bool:
        party = FriendRequestRow.to_user_id if as_recipient else FriendRequestRow.from_user_id
        result = await self.session.execute(
            delete(FriendRequestRow).where(FriendRequestRow.id == request_id, party == user_id)
        )
        await self.session.commit()
        return result.rowcount == 1

    async def outgoing_count(self, user_id: int) -> int:
        query = select(func.count()).select_from(FriendRequestRow).where(
            FriendRequestRow.from_user_id == user_id
        )
        return (await self.session.execute(query)).scalar_one()

    async def requests_with_users(
        self, user_id: int, *, incoming: bool
    ) -> list[tuple[UserRow, FriendRequestRow]]:
        mine, other = (
            (FriendRequestRow.to_user_id, FriendRequestRow.from_user_id)
            if incoming
            else (FriendRequestRow.from_user_id, FriendRequestRow.to_user_id)
        )
        query = (
            select(UserRow, FriendRequestRow)
            .join(FriendRequestRow, other == UserRow.id)
            .where(mine == user_id)
            .order_by(FriendRequestRow.id.desc())
        )
        return [tuple(row) for row in (await self.session.execute(query)).all()]

    async def claim_notice(self, from_id: int, to_id: int, sent_at: datetime, since: datetime) -> bool:
        result = await self.session.execute(
            insert(FriendRequestNoticeRow)
            .values(from_user_id=from_id, to_user_id=to_id, last_sent_at=sent_at)
            .on_conflict_do_update(
                index_elements=["from_user_id", "to_user_id"],
                set_={"last_sent_at": sent_at},
                where=FriendRequestNoticeRow.last_sent_at <= since,
            )
        )
        await self.session.commit()
        return result.rowcount == 1

    async def release_notice(self, from_id: int, to_id: int, sent_at: datetime) -> None:
        await self.session.execute(
            delete(FriendRequestNoticeRow).where(
                FriendRequestNoticeRow.from_user_id == from_id,
                FriendRequestNoticeRow.to_user_id == to_id,
                FriendRequestNoticeRow.last_sent_at == sent_at,
            )
        )
        await self.session.commit()
