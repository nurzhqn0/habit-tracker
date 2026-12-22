from dataclasses import asdict
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.api.deps import CurrentUserDep, SessionDep
from app.api.routers.stats import StatsQueryDep
from app.api.schemas.habits import HabitOut, HabitOverviewOut
from app.application.use_cases import rooms as rooms_uc
from app.application.use_cases import stats as stats_uc
from app.infrastructure.db.tables import HabitRow, RoomHabitRow
from app.infrastructure.repositories.room_repo import RoomRepo

router = APIRouter(prefix="/rooms/{room_id}/members/{member_id}", tags=["member-view"])


@router.get("/overview", response_model=list[HabitOverviewOut])
async def member_overview(
    room_id: int,
    member_id: int,
    user: CurrentUserDep,
    session: SessionDep,
    from_date: date = Query(alias="from"),
    to_date: date = Query(alias="to"),
) -> list[HabitOverviewOut]:
    items = await rooms_uc.member_overview(session, user.id, room_id, member_id, from_date, to_date)
    return [
        HabitOverviewOut(
            habit=HabitOut.model_validate(i.habit) if hasattr(i.habit, "uuid") else HabitOut(
                id=i.habit.id,
                user_id=member_id,
                uuid=f"room-{i.habit.id}",
                name=i.habit.name,
                question="",
                description=i.habit.description,
                type=i.habit.type,
                color=i.habit.color,
                position=0,
                freq_num=i.habit.freq_num,
                freq_den=i.habit.freq_den,
                reminder_hour=None,
                reminder_min=None,
                reminder_days=127,
                target_type=i.habit.target_type,
                target_value=i.habit.target_value,
                unit=i.habit.unit,
                created_at=i.habit.created_at,
                modified_at=i.habit.created_at,
            ),
            score=i.score,
            streak=i.streak,
            entries=i.entries,
            notes=i.notes,
        )
        for i in items
    ]


async def _member_access(
    room_id: int, member_id: int, habit_id: int, user: CurrentUserDep, session: SessionDep
) -> tuple[HabitRow | RoomHabitRow, date]:
    """Authorizes admin access; returns the matched habit and the member's join date (history floor)."""
    habit = await rooms_uc.authorize_member_habit(session, user.id, room_id, member_id, habit_id)
    membership = await RoomRepo(session).membership(room_id, member_id)
    return habit, membership.joined_at.date()


habit_router = APIRouter(prefix="/habits/{habit_id}")

AccessDep = Annotated[tuple[HabitRow | RoomHabitRow, date], Depends(_member_access)]


@habit_router.get("", response_model=HabitOut)
async def member_habit(member_id: int, access: AccessDep) -> HabitOut:
    habit, _ = access
    if isinstance(habit, HabitRow):
        return habit
    return HabitOut(
        id=habit.id,
        user_id=member_id,
        uuid=f"room-{habit.id}",
        name=habit.name,
        question="",
        description=habit.description,
        type=habit.type,
        color=habit.color,
        position=0,
        freq_num=habit.freq_num,
        freq_den=habit.freq_den,
        reminder_hour=None,
        reminder_min=None,
        reminder_days=127,
        target_type=habit.target_type,
        target_value=habit.target_value,
        unit=habit.unit,
        created_at=habit.created_at,
        modified_at=habit.created_at,
    )



@habit_router.get("/stats/all")
async def all_stats(
    member_id: int, session: SessionDep, query: StatsQueryDep, access: AccessDep
) -> dict:
    habit, since = access
    return await stats_uc.bundle_for(session, member_id, habit, since=since, **asdict(query))


router.include_router(habit_router)
