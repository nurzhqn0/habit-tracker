from dataclasses import asdict, dataclass
from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query

from app.api.deps import CurrentUserDep, SessionDep
from app.application.use_cases import stats as stats_uc

router = APIRouter(prefix="/habits/{habit_id}/stats", tags=["stats"])

Bucket = Literal["day", "week", "month", "quarter", "year"]


@dataclass
class StatsQuery:
    score_bucket: Bucket = "day"
    score_from: date | None = None
    year: int | None = None
    bar_bucket: Bucket = "week"
    streaks_limit: Annotated[int, Query(le=50)] = 10


StatsQueryDep = Annotated[StatsQuery, Depends()]


@router.get("/all")
async def all_stats(
    habit_id: int, user: CurrentUserDep, session: SessionDep, query: StatsQueryDep
) -> dict:
    return await stats_uc.bundle(session, user.id, habit_id, **asdict(query))
