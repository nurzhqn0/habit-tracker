from dataclasses import dataclass
from datetime import date as Date
from datetime import timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from app.application import habit_math
from app.application.use_cases import entries as entries_uc
from app.application.use_cases import habits as habits_uc
from app.domain.errors import ConflictError, ForbiddenError, NotFoundError, ValidationError
from app.domain.models.entry import SKIP, UNKNOWN, YES_MANUAL, next_toggle_value
from app.infrastructure.db.tables import EntryRow, HabitLinkRow, HabitRow, RoomHabitRow, RoomRow

from app.infrastructure.repositories.habit_repo import EntryRepo, HabitRepo
from app.infrastructure.repositories.room_repo import RoomRepo, generate_invite_code
from app.infrastructure.repositories.user_repo import UserRepo


ROOM_HABIT_FIELDS = {
    "name", "description", "question", "type", "color", "freq_num", "freq_den",
    "reminder_hour", "reminder_min", "reminder_days", "target_type", "target_value", "unit",
}


async def _require_member(session: AsyncSession, room_id: int, user_id: int) -> RoomRow:
    repo = RoomRepo(session)
    room = await repo.get(room_id)
    if await repo.membership(room_id, user_id) is None:
        raise NotFoundError("Room not found")
    return room


async def _require_owner(session: AsyncSession, room_id: int, user_id: int) -> RoomRow:
    room = await _require_member(session, room_id, user_id)
    if room.owner_id != user_id:
        raise ForbiddenError("Only the room owner can do this")
    return room


async def _require_admin(session: AsyncSession, room_id: int, user_id: int) -> RoomRow:
    room = await _require_member(session, room_id, user_id)
    if room.owner_id == user_id:
        return room
    membership = await RoomRepo(session).membership(room_id, user_id)
    if membership.role not in ("owner", "admin"):
        raise ForbiddenError("Only room admins can do this")
    return room


async def create_room(session: AsyncSession, user_id: int, name: str, description: str) -> RoomRow:
    if not name.strip():
        raise ValidationError("Room name must not be empty")
    room = await RoomRepo(session).create(user_id, name.strip(), description)
    await session.commit()
    return room


async def update_room(session: AsyncSession, user_id: int, room_id: int, fields: dict) -> RoomRow:
    room = await _require_admin(session, room_id, user_id)
    if "name" in fields and fields["name"] is not None:
        if not str(fields["name"]).strip():
            raise ValidationError("Room name must not be empty")
        room.name = str(fields["name"]).strip()
    if "description" in fields and fields["description"] is not None:
        room.description = fields["description"]
    for flag in ("show_leaderboard", "show_members"):
        if fields.get(flag) is not None:
            setattr(room, flag, fields[flag])
    await session.commit()
    return room


async def delete_room(session: AsyncSession, user_id: int, room_id: int) -> None:
    room = await _require_owner(session, room_id, user_id)
    await session.delete(room)
    await session.commit()


async def rotate_invite(session: AsyncSession, user_id: int, room_id: int) -> str:
    room = await _require_admin(session, room_id, user_id)
    room.invite_code = generate_invite_code()
    await session.commit()
    return room.invite_code


async def invite_by_username(
    session: AsyncSession, bot, user_id: int, room_id: int, username: str, join_link: str
) -> tuple[str, str]:
    """Invites a user by Telegram username; returns (status, normalized username)."""
    room = await _require_admin(session, room_id, user_id)
    uname = username.strip().lstrip("@")
    target = await UserRepo(session).find_by_username(uname)
    if target is None:
        return "not_registered", uname
    if await RoomRepo(session).membership(room_id, target.id) is not None:
        return "already_member", uname
    if bot is None:
        return "not_linked", uname

    from aiogram.exceptions import TelegramAPIError
    from aiogram.types import InlineKeyboardButton, InlineKeyboardMarkup

    inviter = await UserRepo(session).get_by_id(user_id)
    try:
        await bot.send_message(
            target.telegram_id,
            f"👋 {inviter.first_name} invited you to join *{room.name}* on HabitFlow",
            parse_mode="Markdown",
            reply_markup=InlineKeyboardMarkup(
                inline_keyboard=[[InlineKeyboardButton(text="Join room", url=join_link)]]
            ),
        )
    except TelegramAPIError:
        return "not_linked", uname
    if not target.bot_linked:
        # Delivery succeeded, so the user has started the bot; heal a stale flag.
        target.bot_linked = True
        await session.commit()
    return "sent", uname


async def join_room(session: AsyncSession, user_id: int, code: str) -> RoomRow:
    repo = RoomRepo(session)
    room = await repo.get_by_invite_code(code)
    if room is None:
        raise NotFoundError("Invalid invite code")
    if await repo.membership(room.id, user_id) is not None:
        return room
    from app.infrastructure.db.tables import RoomMemberRow

    session.add(RoomMemberRow(room_id=room.id, user_id=user_id, role="member"))
    await repo.add_event(room.id, user_id, "member_joined")
    await session.commit()
    return room


async def remove_member(session: AsyncSession, user_id: int, room_id: int, target_user_id: int) -> None:
    repo = RoomRepo(session)
    room = await _require_member(session, room_id, user_id)
    if target_user_id != user_id and room.owner_id != user_id:
        actor = await repo.membership(room_id, user_id)
        target = await repo.membership(room_id, target_user_id)
        if actor.role != "admin" or (target is not None and target.role != "member"):
            raise ForbiddenError("Only the room owner or an admin can remove members")
    if target_user_id == room.owner_id:
        raise ValidationError("The owner cannot leave their own room; delete it instead")

    membership = await repo.membership(room_id, target_user_id)
    if membership is None:
        raise NotFoundError("Member not found")

    # Unlink the member's habits from this room.
    for room_habit in await repo.room_habits(room_id):
        link = await repo.link_for_user(room_habit.id, target_user_id)
        if link is not None:
            await session.delete(link)

    await session.delete(membership)
    await repo.add_event(room_id, target_user_id, "member_left")
    await session.commit()


async def set_member_role(
    session: AsyncSession, user_id: int, room_id: int, target_user_id: int, role: str
) -> None:
    room = await _require_owner(session, room_id, user_id)
    if target_user_id == room.owner_id:
        raise ValidationError("The owner's role cannot be changed; transfer ownership instead")
    membership = await RoomRepo(session).membership(room_id, target_user_id)
    if membership is None:
        raise NotFoundError("Member not found")
    membership.role = role
    await session.commit()


async def transfer_ownership(
    session: AsyncSession, user_id: int, room_id: int, target_user_id: int
) -> RoomRow:
    room = await _require_owner(session, room_id, user_id)
    if target_user_id == user_id:
        raise ValidationError("You already own this room")
    repo = RoomRepo(session)
    target = await repo.membership(room_id, target_user_id)
    if target is None:
        raise NotFoundError("Member not found")
    old_owner = await repo.membership(room_id, user_id)
    room.owner_id = target_user_id
    target.role = "owner"
    old_owner.role = "admin"
    await session.commit()
    return room


async def create_room_habit(session: AsyncSession, user_id: int, room_id: int, fields: dict) -> RoomHabitRow:
    await _require_admin(session, room_id, user_id)
    if not str(fields.get("name", "")).strip():
        raise ValidationError("Habit name must not be empty")
    repo = RoomRepo(session)
    habit = RoomHabitRow(
        room_id=room_id, created_by=user_id, position=await repo.next_habit_position(room_id),
        **{k: v for k, v in fields.items() if k in ROOM_HABIT_FIELDS},
    )
    session.add(habit)
    await session.flush()
    await repo.add_event(room_id, user_id, "room_habit_created", room_habit_id=habit.id)
    await session.commit()
    return habit


async def reorder_room_habits(
    session: AsyncSession, user_id: int, room_id: int, ordered_ids: list[int]
) -> None:
    await _require_admin(session, room_id, user_id)
    habits = {h.id: h for h in await RoomRepo(session).room_habits(room_id)}
    if len(ordered_ids) != len(habits) or set(ordered_ids) != set(habits):
        raise ValidationError("ordered_ids must contain exactly all room habit ids")
    for position, habit_id in enumerate(ordered_ids):
        habits[habit_id].position = position
    await session.commit()


async def update_room_habit(
    session: AsyncSession, user_id: int, room_id: int, room_habit_id: int, fields: dict
) -> RoomHabitRow:
    await _require_admin(session, room_id, user_id)
    habit = await RoomRepo(session).get_room_habit(room_id, room_habit_id)
    for key, value in fields.items():
        if key in ROOM_HABIT_FIELDS:
            setattr(habit, key, value)

    # Propagate reminder changes to all linked habits
    reminder_fields = {"reminder_hour", "reminder_min", "reminder_days", "question"}
    if any(k in fields for k in reminder_fields):
        links = await RoomRepo(session).links_for_room_habits([room_habit_id])
        for link in links:
            linked_habit = await session.get(HabitRow, link.habit_id)
            if linked_habit is not None:
                linked_habit.reminder_hour = habit.reminder_hour
                linked_habit.reminder_min = habit.reminder_min
                linked_habit.reminder_days = habit.reminder_days
                if habit.question:
                    linked_habit.question = habit.question

    await session.commit()
    return habit


async def delete_room_habit(session: AsyncSession, user_id: int, room_id: int, room_habit_id: int) -> None:
    await _require_admin(session, room_id, user_id)
    habit = await RoomRepo(session).get_room_habit(room_id, room_habit_id)
    await session.delete(habit)
    await session.commit()


async def _load_linked_habits(
    session: AsyncSession, links: list[HabitLinkRow]
) -> tuple[dict[int, HabitRow], dict[int, list[EntryRow]]]:
    habits = await HabitRepo(session).get_many([link.habit_id for link in links])
    owned = {
        link.habit_id: habits[link.habit_id]
        for link in links
        if link.habit_id in habits and habits[link.habit_id].user_id == link.user_id
    }
    return owned, await EntryRepo(session).all_for_habits(list(owned))


@dataclass
class RoomHabitOverviewItem:
    habit: RoomHabitRow
    score: float
    streak: int
    entries: dict[Date, int]
    notes: dict[Date, str]
    linked_habit_id: int | None = None
    linked_habit_name: str | None = None
    members_linked: int = 0


async def get_room_habits_overview(
    session: AsyncSession,
    user_id: int,
    room_id: int,
    from_date: Date | None,
    to_date: Date | None,
) -> list[RoomHabitOverviewItem]:
    await _require_member(session, room_id, user_id)
    repo = RoomRepo(session)
    room_habits = await repo.room_habits(room_id)
    if not room_habits:
        return []

    room_habit_ids = [h.id for h in room_habits]
    links = await repo.links_for_room_habits(room_habit_ids)
    user_links = {link.room_habit_id: link for link in links if link.user_id == user_id}
    members_linked_counts = {
        hid: sum(1 for link_obj in links if link_obj.room_habit_id == hid) for hid in room_habit_ids
    }

    user_room_entries = await repo.all_room_entries_for_user_habits(room_habit_ids, user_id)

    prefs = await UserRepo(session).get_or_create_preferences(user_id)
    today = habit_math.user_today(prefs)
    to_date = to_date or today
    from_date = from_date or to_date - timedelta(days=6)
    owned_habits, linked_entries = await _load_linked_habits(session, list(user_links.values()))

    items: list[RoomHabitOverviewItem] = []
    for rh in room_habits:
        link = user_links.get(rh.id)
        habit_row = owned_habits.get(link.habit_id) if link is not None else None
        if habit_row is not None:
            domain_habit = habit_math.to_domain(habit_row)
            entry_rows = linked_entries[habit_row.id]
            computed = habit_math.computed_entries_for(domain_habit, entry_rows)
            score = habit_math.score_on(domain_habit, computed, today)
            streak = habit_math.current_streak(domain_habit, computed, today)
            notes_dict = {
                r.date: r.notes for r in entry_rows if r.notes and from_date <= r.date <= to_date
            }
            items.append(
                RoomHabitOverviewItem(
                    habit=rh,
                    score=score,
                    streak=streak,
                    entries={d: e.value for d, e in computed.items() if from_date <= d <= to_date},
                    notes=notes_dict,
                    linked_habit_id=habit_row.id,
                    linked_habit_name=habit_row.name,
                    members_linked=members_linked_counts.get(rh.id, 0),
                )
            )
            continue

        # Direct in-room habit
        domain_habit = habit_math.to_domain(rh)
        entry_rows = user_room_entries.get(rh.id, [])
        computed = habit_math.computed_entries_for(domain_habit, entry_rows)
        score = habit_math.score_on(domain_habit, computed, today)
        streak = habit_math.current_streak(domain_habit, computed, today)
        notes_dict = {
            r.date: r.notes for r in entry_rows if r.notes and from_date <= r.date <= to_date
        }
        items.append(
            RoomHabitOverviewItem(
                habit=rh,
                score=score,
                streak=streak,
                entries={d: e.value for d, e in computed.items() if from_date <= d <= to_date},
                notes=notes_dict,
                linked_habit_id=None,
                linked_habit_name=None,
                members_linked=members_linked_counts.get(rh.id, 0),
            )
        )

    return items


async def toggle_room_habit_entry(
    session: AsyncSession, user_id: int, room_id: int, room_habit_id: int, date: Date
) -> entries_uc.EntryChange:
    await _require_member(session, room_id, user_id)
    repo = RoomRepo(session)
    room_habit = await repo.get_room_habit(room_id, room_habit_id)
    link = await repo.link_for_user(room_habit_id, user_id)
    if link is not None:
        return await entries_uc.toggle_entry(session, user_id, link.habit_id, date)

    if room_habit.type != 0:
        raise ValidationError("Toggle applies only to yes/no habits; use PUT for numerical")

    habit = habit_math.to_domain(room_habit)
    prefs = await UserRepo(session).get_or_create_preferences(user_id)
    entry_rows = await repo.entries_for_room_habit_user(room_habit_id, user_id)
    computed = habit_math.computed_entries_for(habit, entry_rows)

    current = computed[date].value if date in computed else UNKNOWN
    next_value = next_toggle_value(current, prefs.skip_days_enabled, prefs.show_question_marks)

    existing = await repo.get_room_entry(room_habit_id, user_id, date)
    if next_value == UNKNOWN and not (existing and existing.notes):
        await repo.delete_room_entry(room_habit_id, user_id, date)
    else:
        await repo.upsert_room_entry(room_habit_id, user_id, date, next_value)

    if next_value != SKIP and _is_success(room_habit, next_value) and not _is_success(room_habit, current):
        await repo.add_event(
            room_id, user_id, "entry_completed",
            room_habit_id=room_habit.id, entry_date=date, value=next_value,
        )

    await session.commit()

    refreshed_rows = await repo.entries_for_room_habit_user(room_habit_id, user_id)
    refreshed_computed = habit_math.computed_entries_for(habit, refreshed_rows)
    today = habit_math.user_today(prefs)
    score = habit_math.score_on(habit, refreshed_computed, today)
    streak = habit_math.current_streak(habit, refreshed_computed, today)
    return entries_uc.EntryChange(
        value=next_value,
        score=score,
        streak=streak,
        entries={d: e.value for d, e in refreshed_computed.items()},
    )


async def upsert_room_habit_entry(
    session: AsyncSession,
    user_id: int,
    room_id: int,
    room_habit_id: int,
    date: Date,
    value: int,
    notes: str | None = None,
) -> entries_uc.EntryChange:
    await _require_member(session, room_id, user_id)
    repo = RoomRepo(session)
    room_habit = await repo.get_room_habit(room_id, room_habit_id)
    link = await repo.link_for_user(room_habit_id, user_id)
    if link is not None:
        return await entries_uc.upsert_entry(session, user_id, link.habit_id, date, value, notes)

    if room_habit.type == 0 and value not in (-1, 0, 1, 2, 3):
        raise ValidationError("Invalid value for a yes/no habit")
    if room_habit.type == 1 and value < -1:
        raise ValidationError("Invalid value for a numerical habit")

    existing = await repo.get_room_entry(room_habit_id, user_id, date)
    previous_value = existing.value if existing else UNKNOWN
    if value == UNKNOWN and not notes:
        await repo.delete_room_entry(room_habit_id, user_id, date)
    else:
        await repo.upsert_room_entry(room_habit_id, user_id, date, value, notes or "")

    if value != SKIP and _is_success(room_habit, value) and not _is_success(room_habit, previous_value):
        await repo.add_event(
            room_id, user_id, "entry_completed",
            room_habit_id=room_habit.id, entry_date=date, value=value,
        )

    await session.commit()

    habit = habit_math.to_domain(room_habit)
    prefs = await UserRepo(session).get_or_create_preferences(user_id)
    today = habit_math.user_today(prefs)
    refreshed_rows = await repo.entries_for_room_habit_user(room_habit_id, user_id)
    refreshed_computed = habit_math.computed_entries_for(habit, refreshed_rows)
    score = habit_math.score_on(habit, refreshed_computed, today)
    streak = habit_math.current_streak(habit, refreshed_computed, today)
    return entries_uc.EntryChange(
        value=value,
        score=score,
        streak=streak,
        entries={d: e.value for d, e in refreshed_computed.items()},
    )


async def delete_room_habit_entry(
    session: AsyncSession, user_id: int, room_id: int, room_habit_id: int, date: Date
) -> entries_uc.EntryChange:
    await _require_member(session, room_id, user_id)
    repo = RoomRepo(session)
    room_habit = await repo.get_room_habit(room_id, room_habit_id)
    link = await repo.link_for_user(room_habit_id, user_id)
    if link is not None:
        return await entries_uc.delete_entry(session, user_id, link.habit_id, date)

    await repo.delete_room_entry(room_habit_id, user_id, date)
    await session.commit()

    habit = habit_math.to_domain(room_habit)
    prefs = await UserRepo(session).get_or_create_preferences(user_id)
    today = habit_math.user_today(prefs)
    refreshed_rows = await repo.entries_for_room_habit_user(room_habit_id, user_id)
    refreshed_computed = habit_math.computed_entries_for(habit, refreshed_rows)
    score = habit_math.score_on(habit, refreshed_computed, today)
    streak = habit_math.current_streak(habit, refreshed_computed, today)
    return entries_uc.EntryChange(
        value=UNKNOWN,
        score=score,
        streak=streak,
        entries={d: e.value for d, e in refreshed_computed.items()},
    )


async def link_habit(
    session: AsyncSession, user_id: int, room_id: int, room_habit_id: int, habit_id: int | None
) -> HabitRow:
    """Links an existing personal habit, or creates one from the room habit template."""
    await _require_member(session, room_id, user_id)
    repo = RoomRepo(session)
    room_habit = await repo.get_room_habit(room_id, room_habit_id)

    if await repo.link_for_user(room_habit_id, user_id) is not None:
        raise ConflictError("You already linked a habit to this room habit")

    entry_repo = EntryRepo(session)
    room_entries = await repo.entries_for_room_habit_user(room_habit_id, user_id)

    if habit_id is not None:
        habit = await HabitRepo(session).get_owned(habit_id, user_id)
        if habit.type != room_habit.type:
            raise ValidationError("Habit type does not match the room habit")
        existing_link = await repo.link_for_habit(habit.id)
        if existing_link is not None:
            raise ConflictError("This habit is already linked to a room habit")
        habit.reminder_hour = room_habit.reminder_hour
        habit.reminder_min = room_habit.reminder_min
        habit.reminder_days = room_habit.reminder_days
        if room_habit.question:
            habit.question = room_habit.question
        personal_entries = {r.date: r for r in await entry_repo.all_for_habit(habit.id)}
        for rentry in room_entries:
            if rentry.date not in personal_entries:
                await entry_repo.upsert(habit.id, rentry.date, rentry.value, rentry.notes)
            await repo.delete_room_entry(room_habit_id, user_id, rentry.date)
    else:
        habit = await HabitRepo(session).create(
            user_id,
            name=room_habit.name,
            question=room_habit.question,
            description=room_habit.description,
            type=room_habit.type,
            color=room_habit.color,
            freq_num=room_habit.freq_num,
            freq_den=room_habit.freq_den,
            reminder_hour=room_habit.reminder_hour,
            reminder_min=room_habit.reminder_min,
            reminder_days=room_habit.reminder_days,
            target_type=room_habit.target_type,
            target_value=room_habit.target_value,
            unit=room_habit.unit,
        )
        for rentry in room_entries:
            await entry_repo.upsert(habit.id, rentry.date, rentry.value, rentry.notes)
            await repo.delete_room_entry(room_habit_id, user_id, rentry.date)

    session.add(HabitLinkRow(room_habit_id=room_habit_id, habit_id=habit.id, user_id=user_id))
    await repo.add_event(room_id, user_id, "habit_linked", room_habit_id=room_habit_id)
    await session.commit()
    return habit


async def unlink_habit(session: AsyncSession, user_id: int, room_id: int, room_habit_id: int) -> None:
    await _require_member(session, room_id, user_id)
    repo = RoomRepo(session)
    link = await repo.link_for_user(room_habit_id, user_id)
    if link is None:
        raise NotFoundError("No linked habit")

    entry_repo = EntryRepo(session)
    personal_entries = await entry_repo.all_for_habit(link.habit_id)
    for pentry in personal_entries:
        await repo.upsert_room_entry(room_habit_id, user_id, pentry.date, pentry.value, pentry.notes)

    await session.delete(link)
    await session.commit()



@dataclass
class LeaderboardRow:
    user_id: int
    first_name: str
    username: str | None
    photo_url: str | None
    score: float
    streak: int
    completions: int
    linked_habits: int


def _is_success(habit_row: HabitRow | RoomHabitRow, value: int) -> bool:
    if habit_row.type == 1:
        if habit_row.target_type == 0:
            return value / 1000.0 >= habit_row.target_value
        return value != -1 and value / 1000.0 <= habit_row.target_value
    return value in (YES_MANUAL, SKIP) or value == 1


async def leaderboard(
    session: AsyncSession,
    user_id: int,
    room_id: int,
    period: str = "week",
    window: tuple[Date, Date] | None = None,
) -> list[LeaderboardRow]:
    room = await _require_member(session, room_id, user_id)
    repo = RoomRepo(session)
    if not room.show_leaderboard and room.owner_id != user_id:
        caller = await repo.membership(room_id, user_id)
        if caller.role not in ("owner", "admin"):
            raise ForbiddenError("The leaderboard is hidden in this room")
    members = await repo.members_with_users(room_id)
    room_habits = await repo.room_habits(room_id)
    room_habit_ids = [rh.id for rh in room_habits]
    links = await repo.links_for_room_habits(room_habit_ids)
    links_by_user: dict[int, list[HabitLinkRow]] = {}
    for link in links:
        links_by_user.setdefault(link.user_id, []).append(link)

    room_entries_by_habit_user = await repo.all_room_entries_for_habits(room_habit_ids)
    prefs_by_user = await UserRepo(session).preferences_for_users([user.id for _, user in members])
    owned_habits, linked_entries = await _load_linked_habits(session, links)

    rows: list[LeaderboardRow] = []
    for membership, user in members:
        today = habit_math.user_today(prefs_by_user.get(user.id))
        if window is not None:
            since, until = window
        elif period == "week":
            since, until = today - timedelta(days=6), today
        elif period == "month":
            since, until = today - timedelta(days=29), today
        else:
            since, until = Date(1970, 1, 1), today

        best_score = 0.0
        best_streak = 0
        completions = 0
        user_links = links_by_user.get(user.id, [])
        user_link_by_rh = {link_obj.room_habit_id: link_obj for link_obj in user_links}
        joined = membership.joined_at.date()


        for room_habit in room_habits:
            link = user_link_by_rh.get(room_habit.id)
            if link is not None:
                habit_row = owned_habits.get(link.habit_id)
                if habit_row is None:
                    continue
                habit = habit_math.to_domain(habit_row)
                entry_rows = [r for r in linked_entries[habit_row.id] if r.date >= joined]
            else:
                habit = habit_math.to_domain(room_habit)
                entry_rows = [
                    r for r in room_entries_by_habit_user.get((room_habit.id, user.id), [])
                    if r.date >= joined
                ]

            computed = habit_math.computed_entries_for(habit, entry_rows)
            best_score = max(best_score, habit_math.score_on(habit, computed, today))
            best_streak = max(best_streak, habit_math.current_streak(habit, computed, today))
            completions += sum(
                1
                for d, e in computed.items()
                if since <= d <= until and _is_success(room_habit, e.value)
            )

        rows.append(
            LeaderboardRow(
                user_id=user.id,
                first_name=user.first_name,
                username=user.username,
                photo_url=f"/api/v1/avatars/{user.id}",
                score=best_score,
                streak=best_streak,
                completions=completions,
                linked_habits=len(user_links),
            )
        )

    rows.sort(key=lambda r: (-r.score, -r.completions, -r.streak))
    return rows


async def authorize_member_habit(
    session: AsyncSession, caller_id: int, room_id: int, member_id: int, habit_id: int
) -> HabitRow | RoomHabitRow:
    """Read access for room admins/owners to a member's habit, either linked or room habit."""
    await _require_admin(session, room_id, caller_id)
    repo = RoomRepo(session)
    if await repo.membership(room_id, member_id) is None:
        raise NotFoundError("Member not found")
    link = await repo.link_for_habit(habit_id)
    if link is not None and link.user_id == member_id:
        room_habit = await session.get(RoomHabitRow, link.room_habit_id)
        if room_habit is not None and room_habit.room_id == room_id:
            return await HabitRepo(session).get_owned(habit_id, member_id)
    room_habit = await session.get(RoomHabitRow, habit_id)
    if room_habit is not None and room_habit.room_id == room_id:
        return room_habit
    raise NotFoundError("Habit not found")


async def member_overview(
    session: AsyncSession,
    caller_id: int,
    room_id: int,
    member_id: int,
    from_date: Date,
    to_date: Date,
) -> list[habits_uc.HabitOverviewItem]:
    await _require_admin(session, room_id, caller_id)
    repo = RoomRepo(session)
    membership = await repo.membership(room_id, member_id)
    if membership is None:
        raise NotFoundError("Member not found")
    room_habits = await repo.room_habits(room_id)
    room_habit_ids = [rh.id for rh in room_habits]
    links = await repo.links_for_room_habits(room_habit_ids)
    member_links = {link_obj.room_habit_id: link_obj for link_obj in links if link_obj.user_id == member_id}
    member_room_entries = await repo.all_room_entries_for_user_habits(room_habit_ids, member_id)


    user_repo = UserRepo(session)
    member_prefs = await user_repo.get_or_create_preferences(member_id)
    today = habit_math.user_today(member_prefs)
    joined = membership.joined_at.date()
    owned_habits, linked_entries = await _load_linked_habits(session, list(member_links.values()))

    items: list[habits_uc.HabitOverviewItem] = []
    for rh in room_habits:
        link = member_links.get(rh.id)
        habit_row = owned_habits.get(link.habit_id) if link is not None else None
        if habit_row is not None:
            domain_habit = habit_math.to_domain(habit_row)
            entry_rows = [r for r in linked_entries[habit_row.id] if r.date >= joined]
            computed = habit_math.computed_entries_for(domain_habit, entry_rows)
            score = habit_math.score_on(domain_habit, computed, today)
            streak = habit_math.current_streak(domain_habit, computed, today)
            notes_dict = {
                r.date: r.notes for r in entry_rows if r.notes and from_date <= r.date <= to_date
            }
            items.append(
                habits_uc.HabitOverviewItem(
                    habit=habit_row,
                    score=score,
                    streak=streak,
                    entries={d: e.value for d, e in computed.items() if from_date <= d <= to_date},
                    notes=notes_dict,
                )
            )
            continue

        # Unlinked room habit
        domain_habit = habit_math.to_domain(rh)
        entry_rows = [r for r in member_room_entries.get(rh.id, []) if r.date >= joined]
        computed = habit_math.computed_entries_for(domain_habit, entry_rows)
        score = habit_math.score_on(domain_habit, computed, today)
        streak = habit_math.current_streak(domain_habit, computed, today)
        notes_dict = {
            r.date: r.notes for r in entry_rows if r.notes and from_date <= r.date <= to_date
        }
        items.append(
            habits_uc.HabitOverviewItem(
                habit=rh,
                score=score,
                streak=streak,
                entries={d: e.value for d, e in computed.items() if from_date <= d <= to_date},
                notes=notes_dict,
            )
        )

    return items


async def record_entry_activity(
    session: AsyncSession,
    user_id: int,
    habit_row: HabitRow,
    entry_date: Date,
    value: int,
    previous_value: int,
) -> None:
    """Called after an entry change on a linked habit: logs a completion event.

    Success is judged against the ROOM habit's target, not the member's personal one.
    """
    repo = RoomRepo(session)
    link = await repo.link_for_habit(habit_row.id)
    if link is None or link.user_id != user_id:
        return
    room_habit = await session.get(RoomHabitRow, link.room_habit_id)
    if room_habit is None:
        return
    if value == SKIP or not _is_success(room_habit, value) or _is_success(room_habit, previous_value):
        return
    await repo.add_event(
        room_habit.room_id, user_id, "entry_completed",
        room_habit_id=room_habit.id, entry_date=entry_date, value=value,
    )

