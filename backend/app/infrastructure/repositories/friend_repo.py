import secrets
from datetime import datetime

from sqlalchemy import delete, func, or_, select
from sqlalchemy.exc import IntegrityError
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
            user.friend_code = generate_friend_code()
            await self.session.commit()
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

    async def add(self, a: int, b: int) -> FriendshipRow:
        existing = await self.get(a, b)
        if existing is not None:
            return existing
        low, high = _pair(a, b)
        friendship = FriendshipRow(user_low_id=low, user_high_id=high)
        self.session.add(friendship)
        await self.session.execute(
            delete(FriendRequestRow).where(
                or_(
                    (FriendRequestRow.from_user_id == a) & (FriendRequestRow.to_user_id == b),
                    (FriendRequestRow.from_user_id == b) & (FriendRequestRow.to_user_id == a),
                )
            )
        )
        try:
            await self.session.commit()
        except IntegrityError:
            await self.session.rollback()
            return await self.get(a, b)
        return friendship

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

    async def get_request(self, request_id: int) -> FriendRequestRow | None:
        return await self.session.get(FriendRequestRow, request_id)

    async def create_request(self, from_id: int, to_id: int) -> FriendRequestRow | None:
        request = FriendRequestRow(from_user_id=from_id, to_user_id=to_id)
        self.session.add(request)
        try:
            await self.session.commit()
        except IntegrityError:
            await self.session.rollback()
            return None
        return request

    async def delete_request(self, request: FriendRequestRow) -> None:
        await self.session.delete(request)
        await self.session.commit()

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

    async def notice_sent_since(self, from_id: int, to_id: int, since: datetime) -> bool:
        query = select(FriendRequestNoticeRow).where(
            FriendRequestNoticeRow.from_user_id == from_id,
            FriendRequestNoticeRow.to_user_id == to_id,
            FriendRequestNoticeRow.last_sent_at > since,
        )
        return (await self.session.execute(query)).scalar_one_or_none() is not None

    async def record_notice(self, from_id: int, to_id: int, sent_at: datetime) -> None:
        query = select(FriendRequestNoticeRow).where(
            FriendRequestNoticeRow.from_user_id == from_id, FriendRequestNoticeRow.to_user_id == to_id
        )
        notice = (await self.session.execute(query)).scalar_one_or_none()
        if notice is None:
            self.session.add(
                FriendRequestNoticeRow(from_user_id=from_id, to_user_id=to_id, last_sent_at=sent_at)
            )
        else:
            notice.last_sent_at = sent_at
        await self.session.commit()
