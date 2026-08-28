"""find_due_reminders with a frozen now_utc across timezones, masks, and completion states."""

from datetime import UTC, datetime

import pytest

from app.infrastructure.db.base import create_engine, create_session_factory
from app.infrastructure.db.tables import Base, EntryRow, HabitRow, UserPreferencesRow, UserRow
from app.workers.bot.reminders import find_due_reminders

# Frozen instant: 2026-07-06 09:00 UTC — a Monday. Almaty (UTC+5) local 14:00.
NOW = datetime(2026, 7, 6, 9, 0, tzinfo=UTC)


@pytest.fixture
async def session_factory():
    engine = create_engine("sqlite+aiosqlite://")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    yield create_session_factory(engine)
    await engine.dispose()


async def seed(
    session,
    telegram_id=1,
    timezone="UTC",
    bot_linked=True,
    reminders_enabled=True,
    hour=9,
    minute=0,
    days=127,
):
    user = UserRow(telegram_id=telegram_id, first_name="U", bot_linked=bot_linked)
    session.add(user)
    await session.flush()
    session.add(UserPreferencesRow(user_id=user.id, timezone=timezone, reminders_enabled=reminders_enabled))
    habit = HabitRow(
        user_id=user.id, uuid=f"u{telegram_id}", name="Habit",
        reminder_hour=hour, reminder_min=minute, reminder_days=days,
    )
    session.add(habit)
    await session.flush()
    return user, habit


async def test_due_at_exact_local_minute(session_factory):
    async with session_factory() as session:
        await seed(session, timezone="UTC", hour=9, minute=0)
        await seed(session, telegram_id=2, timezone="UTC", hour=9, minute=1)  # not yet
        await session.commit()
        due = await find_due_reminders(session, NOW)
    assert [d.telegram_id for d in due] == [1]


async def test_timezone_awareness(session_factory):
    async with session_factory() as session:
        # Almaty is UTC+5 → local 14:00 at the frozen instant.
        await seed(session, telegram_id=1, timezone="Asia/Almaty", hour=14, minute=0)
        await seed(session, telegram_id=2, timezone="Asia/Almaty", hour=9, minute=0)  # local 9am ≠ now
        await session.commit()
        due = await find_due_reminders(session, NOW)
    assert [d.telegram_id for d in due] == [1]


async def test_weekday_mask(session_factory):
    async with session_factory() as session:
        await seed(session, telegram_id=1, days=1)  # Monday-only bit 0 — NOW is a Monday
        await seed(session, telegram_id=2, days=1 << 1)  # Tuesday only
        await session.commit()
        due = await find_due_reminders(session, NOW)
    assert [d.telegram_id for d in due] == [1]


async def test_skips_completed_and_gates(session_factory):
    async with session_factory() as session:
        _, habit = await seed(session, telegram_id=1)  # completed today
        session.add(EntryRow(habit_id=habit.id, date=NOW.date(), value=2))
        await seed(session, telegram_id=2, bot_linked=False)
        await seed(session, telegram_id=3, reminders_enabled=False)
        await seed(session, telegram_id=5)  # the only eligible one
        await session.commit()
        due = await find_due_reminders(session, NOW)
    assert [d.telegram_id for d in due] == [5]


async def test_skip_entry_counts_as_handled(session_factory):
    async with session_factory() as session:
        _, habit = await seed(session, telegram_id=1)
        session.add(EntryRow(habit_id=habit.id, date=NOW.date(), value=3))  # SKIP
        await session.commit()
        due = await find_due_reminders(session, NOW)
    assert due == []


async def test_room_habit_reminders(session_factory):
    from app.infrastructure.db.tables import RoomHabitEntryRow, RoomHabitRow, RoomMemberRow, RoomRow

    async with session_factory() as session:
        owner = UserRow(telegram_id=101, first_name="Owner", bot_linked=True)
        member = UserRow(telegram_id=102, first_name="Member", bot_linked=True)
        session.add_all([owner, member])
        await session.flush()
        session.add_all([
            UserPreferencesRow(user_id=owner.id, timezone="UTC", reminders_enabled=True),
            UserPreferencesRow(user_id=member.id, timezone="UTC", reminders_enabled=True),
        ])
        room = RoomRow(name="Squad", owner_id=owner.id, invite_code="code")
        session.add(room)
        await session.flush()
        session.add_all([
            RoomMemberRow(room_id=room.id, user_id=owner.id, role="owner"),
            RoomMemberRow(room_id=room.id, user_id=member.id, role="member"),
        ])
        rh = RoomHabitRow(
            room_id=room.id,
            created_by=owner.id,
            name="Daily Standup",
            question="Attended standup?",
            reminder_hour=9,
            reminder_min=0,
            reminder_days=127,
        )
        session.add(rh)
        await session.flush()
        # Member already completed it directly in the room
        session.add(RoomHabitEntryRow(room_habit_id=rh.id, user_id=member.id, date=NOW.date(), value=2))
        await session.commit()

        due = await find_due_reminders(session, NOW)
    # Only owner is due because member completed today!
    assert len(due) == 1
    assert due[0].telegram_id == 101
    assert due[0].habit_name == "Daily Standup"
    assert due[0].question == "Attended standup?"

