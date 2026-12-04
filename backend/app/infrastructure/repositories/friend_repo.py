import secrets

from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.infrastructure.db.tables import FriendshipRow, UserRow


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
            await self.session.commit()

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
