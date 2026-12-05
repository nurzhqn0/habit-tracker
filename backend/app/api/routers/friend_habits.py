from dataclasses import asdict

from fastapi import APIRouter

from app.api.deps import CurrentUserDep, SessionDep
from app.api.routers.stats import StatsQueryDep
from app.api.schemas.habits import HabitOut
from app.application.use_cases import habit_sharing as sharing_uc
from app.application.use_cases import stats as stats_uc

router = APIRouter(prefix="/friends/{user_id}/habits/{habit_id}", tags=["friend-habits"])


@router.get("", response_model=HabitOut)
async def friend_habit(
    user_id: int, habit_id: int, user: CurrentUserDep, session: SessionDep
) -> HabitOut:
    habit = await sharing_uc.visible_habit(session, user_id, user.id, habit_id)
    return HabitOut.model_validate(habit).model_copy(update={"reminder_hour": None, "reminder_min": None})


@router.get("/stats/all")
async def friend_habit_stats(
    user_id: int, habit_id: int, user: CurrentUserDep, session: SessionDep, query: StatsQueryDep
) -> dict:
    await sharing_uc.visible_habit(session, user_id, user.id, habit_id)
    bundle = await stats_uc.bundle(session, user_id, habit_id, **asdict(query))
    return {**bundle, "notes": []}
