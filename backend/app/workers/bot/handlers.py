import asyncio
from datetime import date as Date

from aiogram import F, Router
from aiogram.exceptions import TelegramAPIError
from aiogram.filters import Command, CommandStart
from aiogram.types import (
    CallbackQuery,
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    Message,
    WebAppInfo,
)
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.application.use_cases import entries as entries_uc
from app.config import get_settings
from app.domain.errors import DomainError
from app.domain.models.entry import SKIP, YES_MANUAL
from app.domain.models.habit import HabitType
from app.infrastructure.db.tables import UserRow
from app.infrastructure.repositories.habit_repo import HabitRepo

router = Router()


# Filled by main.py at startup.
session_factory: async_sessionmaker | None = None

# (telegram_id, habit_id, iso_date) snoozed until minute-of-day; consumed by scheduler.
snoozed: dict[tuple[int, int, str], int] = {}

SNOOZE_MINUTES = 60


async def _user_by_telegram(session, telegram_id: int) -> UserRow | None:
    result = await session.execute(select(UserRow).where(UserRow.telegram_id == telegram_id))
    return result.scalar_one_or_none()


def done_value(habit) -> int:
    """Entry value for a bot "Done" tap. Numerical entries are stored as value*1000."""
    if habit.type == HabitType.NUMERICAL:
        return int(habit.target_value * 1000)
    return YES_MANUAL


def _open_app_keyboard() -> InlineKeyboardMarkup:
    """An 'Open app' Mini App button."""
    origin = get_settings().frontend_origin.replace("http://", "https://", 1)
    return InlineKeyboardMarkup(
        inline_keyboard=[
            [InlineKeyboardButton(text="📲 Open app", web_app=WebAppInfo(url=f"{origin}/app"))]
        ]
    )


@router.message(CommandStart())
async def on_start(message: Message) -> None:
    assert session_factory is not None
    async with session_factory() as session:
        user = await _user_by_telegram(session, message.from_user.id)
        if user is None:
            await message.answer(
                "I don't recognize this Telegram account yet.\n"
                "Open the app first (tap the menu button below), then send /start again.",
                reply_markup=_open_app_keyboard(),
            )
            return
        user.bot_linked = True
        await session.commit()
    await message.answer(
        f"Connected! 🎉 Hi {message.from_user.first_name} — I'll send your habit reminders here.",
        reply_markup=_open_app_keyboard(),
    )


@router.callback_query(F.data.startswith("e:"))
async def on_entry_action(callback: CallbackQuery) -> None:
    assert session_factory is not None
    try:
        _, habit_id_raw, date_raw, action = (callback.data or "").split(":")
        habit_id = int(habit_id_raw)
        entry_date = Date.fromisoformat(date_raw)
    except ValueError:
        await callback.answer("Invalid action")
        return

    async with session_factory() as session:
        user = await _user_by_telegram(session, callback.from_user.id)
        if user is None:
            await callback.answer("Account not linked")
            return

        if action == "later":
            snoozed[(callback.from_user.id, habit_id, date_raw)] = SNOOZE_MINUTES
            await callback.answer(f"Okay — I'll remind you in {SNOOZE_MINUTES} minutes")
            if callback.message:
                await callback.message.edit_reply_markup(reply_markup=None)
            return

        try:
            habit = await HabitRepo(session).get_owned(habit_id, user.id)
            value = done_value(habit) if action == "done" else SKIP
            await entries_uc.upsert_entry(session, user.id, habit_id, entry_date, value, None)
        except DomainError:
            from app.infrastructure.db.tables import RoomHabitRow, RoomMemberRow
            from app.application.use_cases import rooms as rooms_uc
            room_habit = await session.get(RoomHabitRow, habit_id)
            if room_habit:
                membership = (
                    await session.execute(
                        select(RoomMemberRow).where(
                            RoomMemberRow.room_id == room_habit.room_id,
                            RoomMemberRow.user_id == user.id,
                        )
                    )
                ).scalar_one_or_none()
                if membership:
                    value = done_value(room_habit) if action == "done" else SKIP
                    await rooms_uc.upsert_room_habit_entry(
                        session, user.id, room_habit.room_id, room_habit.id, entry_date, value, None
                    )
                else:
                    await callback.answer("Habit not found")
                    return
            else:
                await callback.answer("Habit not found")
                return


    await callback.answer("Saved ✅" if action == "done" else "Skipped ⏭")
    if callback.message:
        suffix = "✅ Done" if action == "done" else "⏭ Skipped"
        await callback.message.edit_text(f"{callback.message.text}\n\n{suffix}")


def is_admin_user(user) -> bool:
    if not user or not getattr(user, "username", None):
        return False
    u = user.username.lstrip("@").lower()
    admin = get_settings().admin_username.lstrip("@").lower()
    return u == "nurzhqn0" or (bool(admin) and u == admin)


@router.message(Command("broadcast"))
async def on_broadcast(message: Message) -> None:
    if not is_admin_user(message.from_user):
        await message.answer("⛔ Access denied. The broadcast command is restricted to administrators.")
        return

    text_to_send: str | None = None
    is_reply = message.reply_to_message is not None

    if not is_reply:
        parts = (message.text or "").split(maxsplit=1)
        if len(parts) > 1 and parts[1].strip():
            text_to_send = parts[1].strip()
        else:
            await message.answer(
                "📢 <b>Broadcast Usage:</b>\n\n"
                "• Send: <code>/broadcast &lt;message&gt;</code>\n"
                "• Or reply to any message/media with <code>/broadcast</code> to forward it to all bot users.",
                parse_mode="HTML",
            )
            return

    assert session_factory is not None
    async with session_factory() as session:
        result = await session.execute(
            select(UserRow.telegram_id).where(
                UserRow.bot_linked.is_(True),
                UserRow.telegram_id.is_not(None),
            )
        )
        recipient_ids = [row[0] for row in result.all()]

    if not recipient_ids:
        await message.answer("⚠️ No bot-linked users found to broadcast to.")
        return

    status_msg = await message.answer(f"🚀 Starting broadcast to {len(recipient_ids)} users...")

    sent_count = 0
    failed_count = 0

    for tg_id in recipient_ids:
        try:
            if is_reply and message.reply_to_message:
                await message.reply_to_message.send_copy(chat_id=tg_id)
            elif text_to_send and message.bot:
                await message.bot.send_message(
                    chat_id=tg_id,
                    text=text_to_send,
                    reply_markup=_open_app_keyboard(),
                )
            sent_count += 1
            await asyncio.sleep(0.05)
        except TelegramAPIError:
            failed_count += 1
        except Exception:
            failed_count += 1

    await status_msg.edit_text(
        f"📢 <b>Broadcast completed!</b>\n\n"
        f"✅ <b>Delivered:</b> {sent_count}\n"
        f"❌ <b>Failed:</b> {failed_count}\n"
        f"👥 <b>Total:</b> {len(recipient_ids)}",
        parse_mode="HTML",
    )

