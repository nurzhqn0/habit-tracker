from fastapi import APIRouter, Request

from app.api.deps import CurrentUserDep, SessionDep, SettingsDep
from app.api.schemas.friends import (
    FriendInviteCardOut,
    FriendInviteOut,
    FriendOut,
    FriendProfileOut,
    FriendRequestIn,
    FriendRequestOut,
    FriendRequestResultOut,
    FriendRequestsOut,
    FriendShareOut,
    FriendSummaryOut,
    SharedHabitOut,
)
from app.application.use_cases import friend_requests as requests_uc
from app.application.use_cases import habit_sharing as sharing_uc
from app.domain.errors import NotFoundError, ValidationError
from app.infrastructure.db.tables import FriendRequestRow, FriendshipRow, UserRow
from app.infrastructure.repositories.friend_repo import FriendRepo

router = APIRouter(prefix="/friends", tags=["friends"])


def _avatar(user_id: int) -> str:
    return f"/api/v1/avatars/{user_id}"


def _friend_out(user: UserRow, friendship: FriendshipRow) -> FriendOut:
    return FriendOut(
        id=user.id, first_name=user.first_name, username=user.username,
        photo_url=_avatar(user.id), since=friendship.created_at,
    )


def _invite_out(code: str, settings: SettingsDep) -> FriendInviteOut:
    link = f"https://t.me/{settings.bot_username}/habitflow?startapp=friend_{code}"
    return FriendInviteOut(invite_code=code, link=link)


async def _owner_of_code(repo: FriendRepo, code: str) -> UserRow:
    owner = await repo.get_by_code(code)
    if owner is None:
        raise NotFoundError("Invite link is invalid or expired")
    return owner


@router.get("", response_model=list[FriendOut])
async def list_friends(user: CurrentUserDep, session: SessionDep) -> list[FriendOut]:
    rows = await FriendRepo(session).friends_of(user.id)
    return [_friend_out(friend, friendship) for friend, friendship in rows]


@router.get("/invite", response_model=FriendInviteOut)
async def my_invite(user: CurrentUserDep, session: SessionDep, settings: SettingsDep) -> FriendInviteOut:
    return _invite_out(await FriendRepo(session).ensure_code(user), settings)


@router.post("/invite/rotate", response_model=FriendInviteOut)
async def rotate_invite(
    user: CurrentUserDep, session: SessionDep, settings: SettingsDep
) -> FriendInviteOut:
    return _invite_out(await FriendRepo(session).rotate_code(user), settings)


@router.get("/invite/{code}", response_model=FriendInviteCardOut)
async def invite_card(code: str, user: CurrentUserDep, session: SessionDep) -> FriendInviteCardOut:
    repo = FriendRepo(session)
    owner = await _owner_of_code(repo, code)
    return FriendInviteCardOut(
        id=owner.id, first_name=owner.first_name, username=owner.username,
        photo_url=_avatar(owner.id), is_self=owner.id == user.id,
        already_friends=await repo.are_friends(owner.id, user.id),
    )


@router.post("/invite/{code}/accept", response_model=FriendOut)
async def accept_invite(code: str, user: CurrentUserDep, session: SessionDep) -> FriendOut:
    repo = FriendRepo(session)
    owner = await _owner_of_code(repo, code)
    if owner.id == user.id:
        raise ValidationError("This is your own invite link")
    return _friend_out(owner, await repo.add(owner.id, user.id))


def _request_out(user: UserRow, request: FriendRequestRow) -> FriendRequestOut:
    return FriendRequestOut(
        request_id=request.id, id=user.id, first_name=user.first_name, username=user.username,
        photo_url=_avatar(user.id), created_at=request.created_at,
    )


@router.post("/requests", response_model=FriendRequestResultOut)
async def send_request(
    body: FriendRequestIn,
    request: Request,
    user: CurrentUserDep,
    session: SessionDep,
    settings: SettingsDep,
) -> FriendRequestResultOut:
    link = f"https://t.me/{settings.bot_username}/habitflow?startapp=friends"
    bot = getattr(request.app.state, "bot", None)
    status, username = await requests_uc.send_request(session, bot, user, body.username, link)
    return FriendRequestResultOut(status=status, username=username)


@router.get("/requests", response_model=FriendRequestsOut)
async def list_requests(user: CurrentUserDep, session: SessionDep) -> FriendRequestsOut:
    repo = FriendRepo(session)
    return FriendRequestsOut(
        incoming=[_request_out(u, r) for u, r in await repo.requests_with_users(user.id, incoming=True)],
        outgoing=[_request_out(u, r) for u, r in await repo.requests_with_users(user.id, incoming=False)],
    )


@router.post("/requests/{request_id}/accept", response_model=FriendOut)
async def accept_request(request_id: int, user: CurrentUserDep, session: SessionDep) -> FriendOut:
    friendship = await FriendRepo(session).accept_request(request_id, user.id)
    if friendship is None:
        raise NotFoundError("Friend request not found")
    other_id = friendship.user_low_id if friendship.user_high_id == user.id else friendship.user_high_id
    return _friend_out(await session.get(UserRow, other_id), friendship)


@router.post("/requests/{request_id}/decline", status_code=204)
async def decline_request(request_id: int, user: CurrentUserDep, session: SessionDep) -> None:
    if not await FriendRepo(session).delete_request(request_id, user.id, as_recipient=True):
        raise NotFoundError("Friend request not found")


@router.delete("/requests/{request_id}", status_code=204)
async def cancel_request(request_id: int, user: CurrentUserDep, session: SessionDep) -> None:
    if not await FriendRepo(session).delete_request(request_id, user.id, as_recipient=False):
        raise NotFoundError("Friend request not found")


@router.get("/{user_id}", response_model=FriendProfileOut)
async def friend_profile(user_id: int, user: CurrentUserDep, session: SessionDep) -> FriendProfileOut:
    repo = FriendRepo(session)
    friend = await session.get(UserRow, user_id)
    if friend is None or not await repo.are_friends(user.id, user_id):
        raise NotFoundError("Friend not found")
    summary, items = await sharing_uc.shared_with_viewer(session, friend.id, user.id)
    return FriendProfileOut(
        id=friend.id, first_name=friend.first_name, username=friend.username,
        photo_url=_avatar(friend.id), friend_count=await repo.count(friend.id),
        summary=FriendSummaryOut(**summary.__dict__) if summary else None,
        shared_habits=[
            SharedHabitOut(
                id=item.habit.id, name=item.habit.name, color=item.habit.color,
                score=item.score, streak=item.streak, last7=item.last7,
                last7_done=item.last7_done, last7_skipped=item.last7_skipped,
            )
            for item in items
        ],
    )


@router.get("/{user_id}/shares", response_model=list[FriendShareOut])
async def list_shares(user_id: int, user: CurrentUserDep, session: SessionDep) -> list[FriendShareOut]:
    return [
        FriendShareOut(
            habit_id=habit.id, name=habit.name, color=habit.color,
            shared=shared, all_friends=habit.share_all_friends,
        )
        for habit, shared in await sharing_uc.shares_with_friend(session, user.id, user_id)
    ]


@router.put("/{user_id}/shares/{habit_id}", status_code=204)
async def share_habit(user_id: int, habit_id: int, user: CurrentUserDep, session: SessionDep) -> None:
    await sharing_uc.share_with_friend(session, user.id, user_id, habit_id)


@router.delete("/{user_id}/shares/{habit_id}", status_code=204)
async def unshare_habit(user_id: int, habit_id: int, user: CurrentUserDep, session: SessionDep) -> None:
    await sharing_uc.unshare_with_friend(session, user.id, user_id, habit_id)


@router.delete("/{user_id}", status_code=204)
async def remove_friend(user_id: int, user: CurrentUserDep, session: SessionDep) -> None:
    await FriendRepo(session).remove(user.id, user_id)
