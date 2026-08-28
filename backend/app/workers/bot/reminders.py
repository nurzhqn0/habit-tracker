"""Due-reminder computation. Pure of aiogram — testable with a frozen `now_utc`.

Weekday mask convention: bit i set = reminder fires on weekday i (Mon=0 .. Sun=6),
matching the frontend ReminderPicker.
"""

from dataclasses import dataclass
from datetime import date as Date
from datetime import datetime
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.application import habit_math
from app.domain.errors import NotFoundError
from app.infrastructure.db.tables import (
    HabitRow,
    RoomHabitRow,
    RoomMemberRow,
    UserPreferencesRow,
    UserRow,
)
from app.infrastructure.repositories.habit_repo import EntryRepo, HabitRepo
from app.infrastructure.repositories.room_repo import RoomRepo


@dataclass
class DueReminder:
    telegram_id: int
    user_id: int
    habit_id: int
    habit_name: str
    question: str
    is_numerical: bool
    local_date: Date


def _local_now(now_utc: datetime, tz_name: str) -> datetime:
    try:
        return now_utc.astimezone(ZoneInfo(tz_name))
    except (ZoneInfoNotFoundError, ValueError):
        return now_utc.astimezone(ZoneInfo("UTC"))


async def find_due_reminders(session: AsyncSession, now_utc: datetime) -> list[DueReminder]:
    # 1. Personal habits
    query = (
        select(HabitRow, UserRow, UserPreferencesRow)
        .join(UserRow, HabitRow.user_id == UserRow.id)
        .join(UserPreferencesRow, UserPreferencesRow.user_id == UserRow.id)
        .where(
            HabitRow.reminder_hour.is_not(None),
            UserRow.bot_linked.is_(True),
            UserPreferencesRow.reminders_enabled.is_(True),
        )
    )
    rows = (await session.execute(query)).all()

    due: list[DueReminder] = []
    entry_repo = EntryRepo(session)

    for habit_row, user_row, prefs in rows:
        local = _local_now(now_utc, prefs.timezone)
        if habit_row.reminder_hour != local.hour or (habit_row.reminder_min or 0) != local.minute:
            continue
        if not (habit_row.reminder_days >> local.weekday()) & 1:
            continue

        # Skip habits already completed (or skipped) today.
        habit = habit_math.to_domain(habit_row)
        entry_rows = await entry_repo.all_for_habit(habit_row.id)
        computed = habit_math.computed_entries_for(habit, entry_rows)
        today_entry = computed.get(local.date())
        if today_entry is not None and today_entry.value > 0:
            continue

        due.append(
            DueReminder(
                telegram_id=user_row.telegram_id,
                user_id=user_row.id,
                habit_id=habit_row.id,
                habit_name=habit_row.name,
                question=habit_row.question,
                is_numerical=habit_row.type == 1,
                local_date=local.date(),
            )
        )

    # 2. Room habits
    room_query = (
        select(RoomHabitRow, RoomMemberRow, UserRow, UserPreferencesRow)
        .join(RoomMemberRow, RoomHabitRow.room_id == RoomMemberRow.room_id)
        .join(UserRow, RoomMemberRow.user_id == UserRow.id)
        .join(UserPreferencesRow, UserPreferencesRow.user_id == UserRow.id)
        .where(
            RoomHabitRow.reminder_hour.is_not(None),
            UserRow.bot_linked.is_(True),
            UserPreferencesRow.reminders_enabled.is_(True),
        )
    )
    room_rows = (await session.execute(room_query)).all()
    room_repo = RoomRepo(session)
    habit_repo = HabitRepo(session)

    for room_habit_row, membership, user_row, prefs in room_rows:
        local = _local_now(now_utc, prefs.timezone)
        if room_habit_row.reminder_hour != local.hour or (room_habit_row.reminder_min or 0) != local.minute:
            continue
        if not (room_habit_row.reminder_days >> local.weekday()) & 1:
            continue

        # Check if already completed today
        link = await room_repo.link_for_user(room_habit_row.id, user_row.id)
        if link is not None:
            try:
                p_habit_row = await habit_repo.get_owned(link.habit_id, user_row.id)
                p_habit = habit_math.to_domain(p_habit_row)
                p_entry_rows = await entry_repo.all_for_habit(p_habit_row.id)
                computed = habit_math.computed_entries_for(p_habit, p_entry_rows)
                today_entry = computed.get(local.date())
                if today_entry is not None and today_entry.value > 0:
                    continue
            except NotFoundError:
                pass
        else:
            domain_habit = habit_math.to_domain(room_habit_row)
            r_entries = await room_repo.entries_for_room_habit_user(room_habit_row.id, user_row.id)
            computed = habit_math.computed_entries_for(domain_habit, r_entries)
            today_entry = computed.get(local.date())
            if today_entry is not None and today_entry.value > 0:
                continue

        due.append(
            DueReminder(
                telegram_id=user_row.telegram_id,
                user_id=user_row.id,
                habit_id=room_habit_row.id,
                habit_name=room_habit_row.name,
                question=room_habit_row.question or f"Did you complete {room_habit_row.name} today?",
                is_numerical=room_habit_row.type == 1,
                local_date=local.date(),
            )
        )

    return due

