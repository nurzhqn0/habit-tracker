from datetime import date
from typing import Literal

from fastapi import APIRouter, Query

from sqlalchemy import select

from app.api.deps import CurrentUserDep, SessionDep
from app.api.schemas.habits import (
    EntryChangeOut,
    EntryOut,
    EntryUpsert,
    HabitCreate,
    HabitOut,
    HabitOverviewOut,
    HabitPatch,
    HabitSharing,
    ReorderRequest,
)
from app.application.use_cases import entries as entries_uc
from app.application.use_cases import habit_sharing as sharing_uc
from app.application.use_cases import habits as habits_uc
from app.infrastructure.db.tables import HabitLinkRow
from app.infrastructure.repositories.habit_repo import HabitRepo
from app.infrastructure.repositories.room_repo import RoomRepo

router = APIRouter(prefix="/habits", tags=["habits"])


@router.get("", response_model=list[HabitOut])
async def list_habits(user: CurrentUserDep, session: SessionDep) -> list[HabitOut]:
    habits = await HabitRepo(session).list_for_user(user.id)
    linked_ids = set((await session.execute(
        select(HabitLinkRow.habit_id).where(HabitLinkRow.user_id == user.id)
    )).scalars())
    result = []
    for h in habits:
        out = HabitOut.model_validate(h)
        out.is_linked = h.id in linked_ids
        result.append(out)
    return result


@router.get("/overview", response_model=list[HabitOverviewOut])
async def overview(
    user: CurrentUserDep,
    session: SessionDep,
    from_date: date = Query(alias="from"),
    to_date: date = Query(alias="to"),
    sort: Literal["manual", "name", "color", "score", "status"] = "manual",
) -> list[HabitOverviewOut]:
    items = await habits_uc.get_overview(session, user.id, from_date, to_date, sort)
    linked_ids = set((await session.execute(
        select(HabitLinkRow.habit_id).where(HabitLinkRow.user_id == user.id)
    )).scalars())
    result = []
    for i in items:
        out = HabitOut.model_validate(i.habit)
        out.is_linked = i.habit.id in linked_ids
        result.append(
            HabitOverviewOut(
                habit=out,
                score=i.score,
                streak=i.streak,
                entries=i.entries,
                notes=i.notes,
            )
        )
    return result


@router.post("", response_model=HabitOut, status_code=201)
async def create_habit(body: HabitCreate, user: CurrentUserDep, session: SessionDep) -> HabitOut:
    habit = await habits_uc.create_habit(session, user.id, body.model_dump())
    out = HabitOut.model_validate(habit)
    out.is_linked = False
    return out


@router.get("/{habit_id}", response_model=HabitOut)
async def get_habit(habit_id: int, user: CurrentUserDep, session: SessionDep) -> HabitOut:
    habit = await HabitRepo(session).get_owned(habit_id, user.id)
    link = await RoomRepo(session).link_for_habit(habit_id)
    out = HabitOut.model_validate(habit)
    out.is_linked = link is not None
    return out


@router.patch("/{habit_id}", response_model=HabitOut)
async def update_habit(
    habit_id: int, body: HabitPatch, user: CurrentUserDep, session: SessionDep
) -> HabitOut:
    fields = body.model_dump(exclude_none=True, exclude={"clear_reminder"})
    if body.clear_reminder:
        fields["reminder_hour"] = None
        fields["reminder_min"] = None
    habit = await habits_uc.update_habit(session, user.id, habit_id, fields)
    link = await RoomRepo(session).link_for_habit(habit_id)
    out = HabitOut.model_validate(habit)
    out.is_linked = link is not None
    return out


@router.delete("/{habit_id}", status_code=204)
async def delete_habit(habit_id: int, user: CurrentUserDep, session: SessionDep) -> None:
    await habits_uc.delete_habit(session, user.id, habit_id)


@router.put("/positions", status_code=204)
async def reorder(body: ReorderRequest, user: CurrentUserDep, session: SessionDep) -> None:
    await habits_uc.reorder_habits(session, user.id, body.ordered_ids)


@router.get("/{habit_id}/sharing", response_model=HabitSharing)
async def get_sharing(habit_id: int, user: CurrentUserDep, session: SessionDep) -> HabitSharing:
    all_friends, friend_ids = await sharing_uc.get_sharing(session, user.id, habit_id)
    return HabitSharing(all_friends=all_friends, friend_ids=friend_ids)


@router.put("/{habit_id}/sharing", response_model=HabitSharing)
async def set_sharing(
    habit_id: int, body: HabitSharing, user: CurrentUserDep, session: SessionDep
) -> HabitSharing:
    all_friends, friend_ids = await sharing_uc.set_sharing(
        session, user.id, habit_id, body.all_friends, body.friend_ids
    )
    return HabitSharing(all_friends=all_friends, friend_ids=friend_ids)


@router.get("/{habit_id}/entries", response_model=list[EntryOut])
async def get_entries(
    habit_id: int,
    user: CurrentUserDep,
    session: SessionDep,
    from_date: date = Query(alias="from"),
    to_date: date = Query(alias="to"),
) -> list[EntryOut]:
    computed = await entries_uc.get_computed_entries(session, user.id, habit_id, from_date, to_date)
    return [
        EntryOut(date=d, value=value, notes=notes)
        for d, (value, notes) in sorted(computed.items(), reverse=True)
    ]


@router.put("/{habit_id}/entries/{entry_date}", response_model=EntryChangeOut)
async def upsert_entry(
    habit_id: int, entry_date: date, body: EntryUpsert, user: CurrentUserDep, session: SessionDep
) -> EntryChangeOut:
    change = await entries_uc.upsert_entry(session, user.id, habit_id, entry_date, body.value, body.notes)
    return EntryChangeOut(**change.__dict__)


@router.post("/{habit_id}/entries/{entry_date}/toggle", response_model=EntryChangeOut)
async def toggle_entry(
    habit_id: int, entry_date: date, user: CurrentUserDep, session: SessionDep
) -> EntryChangeOut:
    change = await entries_uc.toggle_entry(session, user.id, habit_id, entry_date)
    return EntryChangeOut(**change.__dict__)


@router.delete("/{habit_id}/entries/{entry_date}", response_model=EntryChangeOut)
async def delete_entry(
    habit_id: int, entry_date: date, user: CurrentUserDep, session: SessionDep
) -> EntryChangeOut:
    change = await entries_uc.delete_entry(session, user.id, habit_id, entry_date)
    return EntryChangeOut(**change.__dict__)
