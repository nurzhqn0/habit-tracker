from dataclasses import dataclass
from datetime import timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from app.application import habit_math
from app.domain.errors import NotFoundError, ValidationError
from app.infrastructure.db.tables import HabitRow
from app.infrastructure.repositories.friend_repo import FriendRepo
from app.infrastructure.repositories.habit_repo import EntryRepo, HabitRepo
from app.infrastructure.repositories.share_repo import HabitShareRepo
from app.infrastructure.repositories.user_repo import UserRepo

UNKNOWN = -1
YES_AUTO = 1
YES_MANUAL = 2
SKIP = 3


@dataclass
class SharedHabit:
    habit: HabitRow
    score: float
    streak: int
    last7: list[int]
    last7_done: list[bool]
    last7_skipped: list[bool]


@dataclass
class SharedSummary:
    habits: int
    best_streak: int
    today_percent: int


async def get_sharing(session: AsyncSession, user_id: int, habit_id: int) -> tuple[bool, list[int]]:
    habit = await HabitRepo(session).get_owned(habit_id, user_id)
    return habit.share_all_friends, await HabitShareRepo(session).friend_ids(habit)


async def set_sharing(
    session: AsyncSession, user_id: int, habit_id: int, all_friends: bool, friend_ids: list[int]
) -> tuple[bool, list[int]]:
    habit = await HabitRepo(session).get_owned(habit_id, user_id)
    wanted = set(friend_ids)
    current_friends = {friend.id for friend, _ in await FriendRepo(session).friends_of(user_id)}
    if not wanted <= current_friends:
        raise ValidationError("friend_ids must all be your friends")
    repo = HabitShareRepo(session)
    await repo.replace(habit, all_friends, wanted)
    return habit.share_all_friends, await repo.friend_ids(habit)


async def visible_habit(
    session: AsyncSession, owner_id: int, viewer_id: int, habit_id: int
) -> HabitRow:
    habit = None
    if await FriendRepo(session).are_friends(owner_id, viewer_id):
        habit = await HabitShareRepo(session).visible_habit(owner_id, viewer_id, habit_id)
    if habit is None:
        raise NotFoundError("Habit not found")
    return habit


async def _require_friend(session: AsyncSession, user_id: int, friend_id: int) -> None:
    if not await FriendRepo(session).are_friends(user_id, friend_id):
        raise NotFoundError("Friend not found")


async def shares_with_friend(
    session: AsyncSession, user_id: int, friend_id: int
) -> list[tuple[HabitRow, bool]]:
    await _require_friend(session, user_id, friend_id)
    return await HabitShareRepo(session).shares_with(user_id, friend_id)


async def share_with_friend(session: AsyncSession, user_id: int, friend_id: int, habit_id: int) -> None:
    await _require_friend(session, user_id, friend_id)
    habit = await HabitRepo(session).get_owned(habit_id, user_id)
    await HabitShareRepo(session).add(habit, friend_id)


async def unshare_with_friend(session: AsyncSession, user_id: int, friend_id: int, habit_id: int) -> None:
    await _require_friend(session, user_id, friend_id)
    habit = await HabitRepo(session).get_owned(habit_id, user_id)
    await HabitShareRepo(session).remove(habit, friend_id)


def _done(habit: HabitRow, value: int) -> bool:
    if habit.type == 1:
        if habit.target_type == 0:
            return value / 1000.0 >= habit.target_value
        return value != UNKNOWN and value / 1000.0 <= habit.target_value
    return value in (YES_AUTO, YES_MANUAL)


async def shared_with_viewer(
    session: AsyncSession, owner_id: int, viewer_id: int
) -> tuple[SharedSummary | None, list[SharedHabit]]:
    rows = await HabitShareRepo(session).visible_to(owner_id, viewer_id)
    if not rows:
        return None, []
    today = habit_math.user_today(await UserRepo(session).get_or_create_preferences(owner_id))
    days = [today - timedelta(days=offset) for offset in range(6, -1, -1)]
    entries_by_habit = await EntryRepo(session).all_for_habits([row.id for row in rows])

    items: list[SharedHabit] = []
    for row in rows:
        habit = habit_math.to_domain(row)
        computed = habit_math.computed_entries_for(habit, entries_by_habit[row.id])
        last7 = [computed[day].value if day in computed else UNKNOWN for day in days]
        last7_done = [_done(row, value) for value in last7]
        items.append(
            SharedHabit(
                habit=row,
                score=habit_math.score_on(habit, computed, today),
                streak=habit_math.current_streak(habit, computed, today),
                last7=last7,
                last7_done=last7_done,
                last7_skipped=[row.type == 0 and value == SKIP for value in last7],
            )
        )
    summary = SharedSummary(
        habits=len(items),
        best_streak=max(item.streak for item in items),
        today_percent=round(100 * sum(item.last7_done[-1] for item in items) / len(items)),
    )
    return summary, items
