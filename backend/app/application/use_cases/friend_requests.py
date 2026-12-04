import logging
from datetime import UTC, datetime, timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.errors import TooManyRequestsError
from app.infrastructure.db.tables import UserRow
from app.infrastructure.repositories.friend_repo import FriendRepo
from app.infrastructure.repositories.user_repo import UserRepo

logger = logging.getLogger(__name__)

MAX_PENDING_OUTGOING = 50
NOTICE_COOLDOWN = timedelta(hours=24)


def _now() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None)


async def send_request(
    session: AsyncSession, bot, sender: UserRow, username: str, open_link: str
) -> tuple[str, str]:
    uname = username.strip().lstrip("@")
    target = await UserRepo(session).find_by_username(uname)
    if target is None:
        return "not_registered", uname
    if target.id == sender.id:
        return "self", uname
    repo = FriendRepo(session)
    if await repo.are_friends(sender.id, target.id):
        return "already_friends", uname
    if await repo.find_request(sender.id, target.id) is not None:
        return "already_sent", uname
    if await repo.find_request(target.id, sender.id) is not None:
        await repo.add(sender.id, target.id)
        return "accepted", uname
    if await repo.outgoing_count(sender.id) >= MAX_PENDING_OUTGOING:
        raise TooManyRequestsError("Too many pending friend requests")
    if await repo.create_request(sender.id, target.id) is None:
        return "already_sent", uname
    await _notify(repo, bot, sender, target, open_link)
    return "sent", uname


async def _notify(repo: FriendRepo, bot, sender: UserRow, target: UserRow, open_link: str) -> None:
    if bot is None or not target.bot_linked:
        return
    now = _now()
    if await repo.notice_sent_since(sender.id, target.id, now - NOTICE_COOLDOWN):
        return

    from aiogram.exceptions import TelegramAPIError
    from aiogram.types import InlineKeyboardButton, InlineKeyboardMarkup

    handle = f" (@{sender.username})" if sender.username else ""
    try:
        await bot.send_message(
            target.telegram_id,
            f"{sender.first_name}{handle} wants to be friends on HabitFlow",
            reply_markup=InlineKeyboardMarkup(
                inline_keyboard=[[InlineKeyboardButton(text="Open", url=open_link)]]
            ),
        )
    except TelegramAPIError:
        logger.warning("friend request message to user %s failed", target.id)
        return
    await repo.record_notice(sender.id, target.id, now)
