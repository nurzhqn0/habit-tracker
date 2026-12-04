from sqlalchemy import delete, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.infrastructure.db.tables import HabitRow, HabitShareRow


class HabitShareRepo:
    def __init__(self, session: AsyncSession):
        self.session = session

    async def friend_ids(self, habit_id: int) -> list[int]:
        query = select(HabitShareRow.user_id).where(HabitShareRow.habit_id == habit_id).order_by(HabitShareRow.user_id)
        return list((await self.session.execute(query)).scalars())

    async def replace(self, habit: HabitRow, all_friends: bool, friend_ids: set[int]) -> None:
        habit.share_all_friends = all_friends
        await self.session.execute(delete(HabitShareRow).where(HabitShareRow.habit_id == habit.id))
        self.session.add_all(HabitShareRow(habit_id=habit.id, user_id=friend_id) for friend_id in friend_ids)
        await self.session.commit()

    async def visible_to(self, owner_id: int, viewer_id: int) -> list[HabitRow]:
        shared_with_viewer = select(HabitShareRow.habit_id).where(HabitShareRow.user_id == viewer_id)
        query = (
            select(HabitRow)
            .where(
                HabitRow.user_id == owner_id,
                or_(HabitRow.share_all_friends.is_(True), HabitRow.id.in_(shared_with_viewer)),
            )
            .order_by(HabitRow.position, HabitRow.id)
        )
        return list((await self.session.execute(query)).scalars())
