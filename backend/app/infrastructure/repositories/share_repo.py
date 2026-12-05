from sqlalchemy import delete, exists, literal, or_, select
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.infrastructure.db.tables import FriendshipRow, HabitRow, HabitShareRow, UserRow


def _friends_with(owner_id: int, friend_id):
    return exists().where(
        or_(
            (FriendshipRow.user_low_id == owner_id) & (FriendshipRow.user_high_id == friend_id),
            (FriendshipRow.user_high_id == owner_id) & (FriendshipRow.user_low_id == friend_id),
        )
    )


class HabitShareRepo:
    def __init__(self, session: AsyncSession):
        self.session = session

    async def friend_ids(self, habit: HabitRow) -> list[int]:
        query = (
            select(HabitShareRow.user_id)
            .where(HabitShareRow.habit_id == habit.id, _friends_with(habit.user_id, HabitShareRow.user_id))
            .order_by(HabitShareRow.user_id)
        )
        return list((await self.session.execute(query)).scalars())

    async def replace(self, habit: HabitRow, all_friends: bool, friend_ids: set[int]) -> None:
        habit.share_all_friends = all_friends
        await self.session.execute(delete(HabitShareRow).where(HabitShareRow.habit_id == habit.id))
        if friend_ids:
            current_friends = select(literal(habit.id), UserRow.id).where(
                UserRow.id.in_(friend_ids), _friends_with(habit.user_id, UserRow.id)
            )
            await self.session.execute(
                insert(HabitShareRow).from_select(["habit_id", "user_id"], current_friends)
            )
        await self.session.commit()

    async def shares_with(self, owner_id: int, friend_id: int) -> list[tuple[HabitRow, bool]]:
        shared = exists().where(HabitShareRow.habit_id == HabitRow.id, HabitShareRow.user_id == friend_id)
        query = (
            select(HabitRow, shared)
            .where(HabitRow.user_id == owner_id)
            .order_by(HabitRow.position, HabitRow.id)
        )
        return [(habit, bool(is_shared)) for habit, is_shared in await self.session.execute(query)]

    async def add(self, habit: HabitRow, friend_id: int) -> None:
        pair = select(HabitRow.id, literal(friend_id)).where(
            HabitRow.id == habit.id, _friends_with(habit.user_id, friend_id)
        )
        await self.session.execute(
            insert(HabitShareRow)
            .from_select(["habit_id", "user_id"], pair)
            .on_conflict_do_nothing()
        )
        await self.session.commit()

    async def remove(self, habit: HabitRow, friend_id: int) -> None:
        await self.session.execute(
            delete(HabitShareRow).where(HabitShareRow.habit_id == habit.id, HabitShareRow.user_id == friend_id)
        )
        await self.session.commit()

    @staticmethod
    def _visible_query(owner_id: int, viewer_id: int):
        shared_with_viewer = select(HabitShareRow.habit_id).where(HabitShareRow.user_id == viewer_id)
        return select(HabitRow).where(
            HabitRow.user_id == owner_id,
            or_(HabitRow.share_all_friends.is_(True), HabitRow.id.in_(shared_with_viewer)),
        )

    async def visible_to(self, owner_id: int, viewer_id: int) -> list[HabitRow]:
        query = self._visible_query(owner_id, viewer_id).order_by(HabitRow.position, HabitRow.id)
        return list((await self.session.execute(query)).scalars())

    async def visible_habit(self, owner_id: int, viewer_id: int, habit_id: int) -> HabitRow | None:
        query = self._visible_query(owner_id, viewer_id).where(HabitRow.id == habit_id)
        return (await self.session.execute(query)).scalar_one_or_none()
