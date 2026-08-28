from datetime import date, timedelta

from app.domain.models.entry import NO, SKIP, UNKNOWN, YES_AUTO, YES_MANUAL, Entry
from app.domain.models.habit import TargetType
from app.domain.models.streak import Streak
from app.domain.services.streak_engine import best_streaks, compute_streaks

TODAY = date(2015, 1, 25)


def day(offset: int) -> date:
    return TODAY - timedelta(days=offset)


def entries(values: dict[int, int]) -> dict:
    return {day(d): Entry(day(d), v) for d, v in values.items()}


def boolean_streaks(values: dict[int, int], from_days_ago: int) -> list[Streak]:
    return compute_streaks(
        False, TargetType.AT_LEAST, 0.0, entries(values), day(from_days_ago), TODAY
    )


def test_consecutive_days_merge():
    streaks = boolean_streaks({0: YES_MANUAL, 1: YES_MANUAL, 2: YES_MANUAL, 5: YES_MANUAL}, 10)
    assert streaks == [Streak(day(2), day(0)), Streak(day(5), day(5))]
    assert streaks[0].length == 3


def test_skip_and_auto_count_no_breaks():
    streaks = boolean_streaks({0: YES_MANUAL, 1: SKIP, 2: YES_AUTO, 3: NO, 4: YES_MANUAL}, 10)
    assert streaks == [Streak(day(2), day(0)), Streak(day(4), day(4))]


def test_numerical_at_least():
    streaks = compute_streaks(
        True, TargetType.AT_LEAST, 2.0, entries({0: 2000, 1: 1999, 2: 3000}), day(5), TODAY
    )
    assert streaks == [Streak(day(0), day(0)), Streak(day(2), day(2))]


def test_numerical_at_most():
    streaks = compute_streaks(
        True, TargetType.AT_MOST, 2.0, entries({0: 1000, 1: 5000, 2: 0, 3: UNKNOWN}), day(3), TODAY
    )
    # 0 <= 2.0 counts; UNKNOWN never counts; missing days are UNKNOWN.
    assert streaks == [Streak(day(0), day(0)), Streak(day(2), day(2))]


def test_best_streaks_ranking():
    streaks = [
        Streak(day(2), day(0)),  # length 3, newest
        Streak(day(10), day(6)),  # length 5
        Streak(day(20), day(18)),  # length 3, oldest
    ]
    best = best_streaks(streaks, 2)
    # Top 2 by length: the 5-day streak and the newer 3-day streak; output newest first.
    assert best == [Streak(day(2), day(0)), Streak(day(10), day(6))]


def test_weekly_streak_calendar_weeks():
    from app.application.habit_math import current_streak
    from app.domain.models.frequency import Frequency, WEEKLY
    from app.domain.models.habit import Habit, HabitType
    from app.domain.services.entry_list import compute_entries

    habit = Habit(
        id=1,
        user_id=1,
        uuid="u-1",
        name="Weekly Run",
        question="",
        description="",
        type=HabitType.YES_NO,
        color=1,
        position=0,
        frequency=WEEKLY,
        reminder_hour=None,
        reminder_min=None,
        reminder_days=127,
        target_type=TargetType.AT_LEAST,
        target_value=0,
        unit="",
    )

    # Week 2: Mon Jan 19 (day 6) .. Sun Jan 25 (day 0)
    # Week 1: Mon Jan 12 (day 13) .. Sun Jan 18 (day 7)

    # 1. User signs Thursday (day 3) and Friday (day 2) in Week 2
    raw = {day(2): Entry(day(2), YES_MANUAL), day(3): Entry(day(3), YES_MANUAL)}
    computed = compute_entries(raw, WEEKLY, is_numerical=False)
    assert current_streak(habit, computed, TODAY) == 1

    # 2. User also signed Wednesday (day 10) in Week 1 -> 2 consecutive calendar weeks!
    raw[day(10)] = Entry(day(10), YES_MANUAL)
    computed = compute_entries(raw, WEEKLY, is_numerical=False)
    assert current_streak(habit, computed, TODAY) == 2

    # 3. If today is during Week 2 (e.g. Wednesday day 4) and user only signed Week 1,
    # streak is still 1 (current week is in progress).
    raw_only_w1 = {day(10): Entry(day(10), YES_MANUAL)}
    computed_w1 = compute_entries(raw_only_w1, WEEKLY, is_numerical=False)
    assert current_streak(habit, computed_w1, day(4)) == 1

    # 4. If user signed Week 1 (Jan 12..18), skipped Week 2 (Jan 19..25), and today is Mon Jan 26,
    # streak is broken (0).
    mon_w3 = date(2015, 1, 26)
    assert current_streak(habit, computed_w1, mon_w3) == 0

    # 5. User signs all 7 days from Monday to Sunday (days 6 through 0) -> exactly 1 week streak
    raw_7_days = {day(d): Entry(day(d), YES_MANUAL) for d in range(7)}
    computed_7_days = compute_entries(raw_7_days, WEEKLY, is_numerical=False)
    assert current_streak(habit, computed_7_days, TODAY) == 1

    # 6. Weekly habit requiring 3 times per week (Frequency(3, 7)) signed 7 days -> 1 week streak
    habit_3_per_week = Habit(
        id=2,
        user_id=1,
        uuid="u-2",
        name="3x per week",
        question="",
        description="",
        type=HabitType.YES_NO,
        color=1,
        position=0,
        frequency=Frequency(3, 7),
        reminder_hour=None,
        reminder_min=None,
        reminder_days=127,
        target_type=TargetType.AT_LEAST,
        target_value=0,
        unit="",
    )
    assert current_streak(habit_3_per_week, computed_7_days, TODAY) == 1

