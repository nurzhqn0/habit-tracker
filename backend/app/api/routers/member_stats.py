from dataclasses import asdict
from datetime import date

from fastapi import APIRouter, Depends, Query

from app.api.deps import CurrentUserDep, SessionDep
from app.api.routers.stats import StatsQueryDep
from app.api.schemas.habits import HabitOut, HabitOverviewOut
from app.application.use_cases import rooms as rooms_uc
from app.application.use_cases import stats as stats_uc
from app.domain.errors import NotFoundError
from app.infrastructure.repositories.habit_repo import HabitRepo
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


async def _member_since(
    room_id: int, member_id: int, habit_id: int, user: CurrentUserDep, session: SessionDep
) -> date:
    """Authorizes admin access and returns the member's join date (history floor)."""
    await rooms_uc.authorize_member_habit(session, user.id, room_id, member_id, habit_id)
    membership = await RoomRepo(session).membership(room_id, member_id)
    return membership.joined_at.date()


habit_router = APIRouter(prefix="/habits/{habit_id}")

SinceDep = Depends(_member_since)


@habit_router.get("", response_model=HabitOut)
async def member_habit(
    room_id: int, habit_id: int, member_id: int, session: SessionDep, since: date = SinceDep
) -> HabitOut:
    try:
        return await HabitRepo(session).get_owned(habit_id, member_id)
    except NotFoundError:
        room_habit = await RoomRepo(session).get_room_habit(room_id, habit_id)
        return HabitOut(
            id=room_habit.id,
            user_id=member_id,
            uuid=f"room-{room_habit.id}",
            name=room_habit.name,
            question="",
            description=room_habit.description,
            type=room_habit.type,
            color=room_habit.color,
            position=0,
            freq_num=room_habit.freq_num,
            freq_den=room_habit.freq_den,
            reminder_hour=None,
            reminder_min=None,
            reminder_days=127,
            target_type=room_habit.target_type,
            target_value=room_habit.target_value,
            unit=room_habit.unit,
            created_at=room_habit.created_at,
            modified_at=room_habit.created_at,
        )



@habit_router.get("/stats/all")
async def all_stats(
    habit_id: int, member_id: int, session: SessionDep, query: StatsQueryDep, since: date = SinceDep
) -> dict:
    return await stats_uc.bundle(session, member_id, habit_id, since=since, **asdict(query))


router.include_router(habit_router)
