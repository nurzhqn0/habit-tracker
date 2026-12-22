"""Stats use case — every detail-screen chart card, computed from one loaded context."""

from dataclasses import dataclass
from datetime import date as Date
from datetime import timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from app.application import habit_math
from app.domain.errors import NotFoundError
from app.domain.models.entry import SKIP, YES_MANUAL, Entry
from app.domain.models.habit import Habit
from app.domain.services.statistics import (
    TruncateField,
    compute_weekday_frequency,
    count_skipped_days,
    grouped_sum,
    truncate_date,
)
from app.domain.services.streak_engine import best_streaks
from app.infrastructure.db.tables import HabitRow, RoomHabitRow
from app.infrastructure.repositories.habit_repo import EntryRepo, HabitRepo
from app.infrastructure.repositories.room_repo import RoomRepo
from app.infrastructure.repositories.user_repo import UserRepo


@dataclass
class StatsContext:
    habit: Habit
    computed: dict[Date, Entry]
    today: Date
    first_weekday: int


async def _find_habit(
    session: AsyncSession, user_id: int, habit_id: int
) -> HabitRow | RoomHabitRow:
    try:
        return await HabitRepo(session).get_owned(habit_id, user_id)
    except NotFoundError:
        room_habit = await session.get(RoomHabitRow, habit_id)
        rooms = RoomRepo(session)
        if room_habit is None or await rooms.membership(room_habit.room_id, user_id) is None:
            raise NotFoundError("Habit not found")
        return room_habit


async def _context(
    session: AsyncSession, user_id: int, row: HabitRow | RoomHabitRow, since: Date | None
) -> StatsContext:
    habit = habit_math.to_domain(row)
    if isinstance(row, RoomHabitRow):
        entry_rows = await RoomRepo(session).entries_for_room_habit_user(row.id, user_id)
    else:
        entry_rows = await EntryRepo(session).all_for_habit(row.id)

    if since is not None:
        entry_rows = [r for r in entry_rows if r.date >= since]
    prefs = await UserRepo(session).get_or_create_preferences(user_id)
    return StatsContext(
        habit=habit,
        computed=habit_math.computed_entries_for(habit, entry_rows),
        today=habit_math.user_today(prefs),
        first_weekday=prefs.first_weekday,
    )


def _overview(ctx: StatsContext, scores: list) -> dict:
    by_date = {s.date: s.value for s in scores}
    today_score = by_date.get(ctx.today, scores[-1].value if scores else 0.0)
    month_ago = by_date.get(ctx.today - timedelta(days=30), 0.0)
    year_ago = by_date.get(ctx.today - timedelta(days=365), 0.0)
    total = sum(
        1 for e in ctx.computed.values()
        if (e.value == YES_MANUAL if not ctx.habit.is_numerical else e.value > 0)
    )
    return {
        "score_today": today_score,
        "score_month_diff": today_score - month_ago,
        "score_year_diff": today_score - year_ago,
        "total_count": total,
        "streak": habit_math.current_streak(ctx.habit, ctx.computed, ctx.today),
    }


_BUCKETS = {
    "day": TruncateField.DAY,
    "week": TruncateField.WEEK,
    "month": TruncateField.MONTH,
    "quarter": TruncateField.QUARTER,
    "year": TruncateField.YEAR,
}


def _scores_series(
    ctx: StatsContext, scores: list, bucket: str, from_date: Date | None
) -> list[dict]:
    if from_date:
        scores = [s for s in scores if s.date >= from_date]
    field = _BUCKETS[bucket]
    if field == TruncateField.DAY:
        return [{"date": s.date, "value": s.value} for s in scores]

    groups: dict[Date, list[float]] = {}
    for s in scores:
        groups.setdefault(truncate_date(s.date, field, ctx.first_weekday), []).append(s.value)
    return [
        {"date": d, "value": sum(values) / len(values)} for d, values in sorted(groups.items())
    ]


def _history(ctx: StatsContext, year: int | None) -> dict:
    entries = ctx.computed
    if year:
        entries = {d: e for d, e in entries.items() if d.year == year}
    return {
        "today": ctx.today,
        "first_weekday": ctx.first_weekday,
        "target_value": ctx.habit.target_value,
        "target_type": int(ctx.habit.target_type),
        "type": int(ctx.habit.type),
        "entries": {d.isoformat(): e.value for d, e in sorted(entries.items())},
    }


def _bar(ctx: StatsContext, bucket: str) -> list[dict]:
    entries = sorted(ctx.computed.values(), key=lambda e: e.date, reverse=True)
    sums = grouped_sum(entries, _BUCKETS[bucket], ctx.habit.is_numerical, ctx.first_weekday)
    return [{"date": e.date, "value": e.value} for e in reversed(sums)]


def _weekdays(ctx: StatsContext) -> list[dict]:
    """Totals per weekday Mon..Sun across all history."""
    totals = [0] * 7
    for e in ctx.computed.values():
        if ctx.habit.is_numerical:
            if e.value > 0:
                totals[e.date.weekday()] += e.value
        elif e.value == YES_MANUAL:
            totals[e.date.weekday()] += 1
    return [{"weekday": i, "value": totals[i]} for i in range(7)]


def _frequency(ctx: StatsContext) -> list[dict]:
    """Per-month weekday totals for the frequency dot chart. Weekdays Sunday-first."""
    by_month = compute_weekday_frequency(list(ctx.computed.values()), ctx.habit.is_numerical)
    return [
        # uhabits layout is Saturday=0, Sunday=1 .. Friday=6; rotate to Sunday-first.
        {"month": month.isoformat()[:7], "weekdays": totals[1:] + totals[:1]}
        for month, totals in sorted(by_month.items())
    ]


def _streaks(ctx: StatsContext, limit: int) -> list[dict]:
    all_streaks = habit_math.streaks_for(ctx.habit, ctx.computed, ctx.today)
    return [
        {"start": s.start, "end": s.end, "length": s.length}
        for s in best_streaks(all_streaks, limit)
    ]


def _target(ctx: StatsContext) -> list[dict]:
    """Numerical target card: actual vs adjusted target for week/month/quarter/year."""
    habit = ctx.habit
    entries = sorted(ctx.computed.values(), key=lambda e: e.date, reverse=True)
    daily_target = habit.target_value / habit.frequency.denominator * habit.frequency.numerator

    result = []
    for label, field, days in (
        ("week", TruncateField.WEEK, 7),
        ("month", TruncateField.MONTH, 30),
        ("quarter", TruncateField.QUARTER, 91),
        ("year", TruncateField.YEAR, 365),
    ):
        sums = grouped_sum(entries, field, is_numerical=True, first_weekday=ctx.first_weekday)
        skips = count_skipped_days(entries, field, first_weekday=ctx.first_weekday)
        period_start = truncate_date(ctx.today, field, ctx.first_weekday)
        actual = next((e.value / 1000 for e in sums if e.date == period_start), 0.0)
        skipped = next((e.value for e in skips if e.date == period_start), 0)
        result.append(
            {
                "period": label,
                "actual": actual,
                "target": max(0.0, daily_target * (days - skipped)),
            }
        )
    return result


def _notes(ctx: StatsContext, limit: int = 50) -> list[dict]:
    with_notes = sorted(
        (e for e in ctx.computed.values() if e.notes), key=lambda e: e.date, reverse=True
    )
    return [
        {"date": e.date, "value": e.value, "notes": e.notes, "skip": e.value == SKIP}
        for e in with_notes[:limit]
    ]


async def bundle(session: AsyncSession, user_id: int, habit_id: int, **options) -> dict:
    row = await _find_habit(session, user_id, habit_id)
    return await bundle_for(session, user_id, row, **options)


async def bundle_for(
    session: AsyncSession,
    user_id: int,
    row: HabitRow | RoomHabitRow,
    *,
    score_bucket: str,
    score_from: Date | None,
    year: int | None,
    bar_bucket: str,
    streaks_limit: int,
    since: Date | None = None,
) -> dict:
    """Every stats card of one habit, from a single load of its habit, entries and prefs."""
    ctx = await _context(session, user_id, row, since)
    scores = habit_math.scores_for(ctx.habit, ctx.computed, ctx.today)
    return {
        "overview": _overview(ctx, scores),
        "scores": _scores_series(ctx, scores, score_bucket, score_from),
        "history": _history(ctx, year),
        "bar": _bar(ctx, bar_bucket),
        "weekdays": _weekdays(ctx),
        "frequency": _frequency(ctx),
        "streaks": _streaks(ctx, streaks_limit),
        "target": _target(ctx),
        "notes": _notes(ctx),
    }
