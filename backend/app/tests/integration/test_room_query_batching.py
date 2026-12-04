from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import event, update

from app.infrastructure.db.tables import HabitLinkRow, RoomMemberRow
from app.tests.integration.conftest import bearer, login

TODAY = datetime.now(UTC).date()
WINDOW = {"from": str(TODAY - timedelta(days=6)), "to": str(TODAY)}


@contextmanager
def count_statements(client):
    engine = client.session_factory.kw["bind"].sync_engine
    statements: list[str] = []

    def on_execute(conn, cursor, statement, parameters, context, executemany):
        statements.append(statement)

    event.listen(engine, "before_cursor_execute", on_execute)
    try:
        yield statements
    finally:
        event.remove(engine, "before_cursor_execute", on_execute)


async def build_room(client, owner, base_id: int, members: int, habits: int, name: str = "Crew"):
    room = (await client.post("/rooms", json={"name": name}, headers=owner)).json()
    room_habits = [
        (await client.post(f"/rooms/{room['id']}/habits", json={"name": f"Habit {i}"}, headers=owner)).json()
        for i in range(habits)
    ]
    users = {}
    for offset in range(members):
        tokens = await login(client, base_id + offset)
        headers = bearer(tokens)
        await client.post("/rooms/join", json={"code": room["invite_code"]}, headers=headers)
        users[tokens["user"]["id"]] = headers
    linked: dict[int, dict[int, int]] = {}
    for user_id, headers in users.items():
        linked[user_id] = {}
        for room_habit in room_habits:
            response = await client.post(
                f"/rooms/{room['id']}/habits/{room_habit['id']}/link", json={}, headers=headers
            )
            habit_id = response.json()["habit_id"]
            linked[user_id][room_habit["id"]] = habit_id
            await client.post(f"/habits/{habit_id}/entries/{TODAY}/toggle", headers=headers)
    return room, room_habits, users, linked


async def measure(client, base_id: int, members: int, habits: int, path_for, as_member: bool) -> int:
    owner = bearer(await login(client, base_id - 1))
    room, _, users, _ = await build_room(client, owner, base_id, members, habits)
    member_id = next(iter(users))
    path, params = path_for(room["id"], member_id)
    caller = users[member_id] if as_member else owner
    with count_statements(client) as statements:
        response = await client.get(path, params=params, headers=caller)
    assert response.status_code == 200, response.text
    return len(statements)


ENDPOINTS = {
    "leaderboard": (lambda room_id, member_id: (f"/rooms/{room_id}/leaderboard", {}), False),
    "room_habits": (lambda room_id, member_id: (f"/rooms/{room_id}/habits", WINDOW), True),
    "member_overview": (
        lambda room_id, member_id: (f"/rooms/{room_id}/members/{member_id}/overview", WINDOW),
        False,
    ),
}


@pytest.mark.parametrize("endpoint", list(ENDPOINTS))
async def test_statement_count_does_not_grow_with_members_or_habits(client, endpoint):
    path_for, as_member = ENDPOINTS[endpoint]
    five = await measure(client, 10_000, 5, 3, path_for, as_member)
    ten = await measure(client, 20_000, 10, 3, path_for, as_member)
    ten_more_habits = await measure(client, 30_000, 10, 6, path_for, as_member)
    assert five == ten == ten_more_habits


async def test_leaderboard_uses_each_members_own_timezone(client):
    owner = bearer(await login(client, 6000))
    room = (await client.post("/rooms", json={"name": "Zones"}, headers=owner)).json()
    room_habit = (
        await client.post(f"/rooms/{room['id']}/habits", json={"name": "Run"}, headers=owner)
    ).json()

    ids = {}
    for tg_id, zone in ((6001, "Pacific/Kiritimati"), (6002, "Pacific/Pago_Pago")):
        tokens = await login(client, tg_id)
        headers = bearer(tokens)
        await client.patch("/me/preferences", json={"timezone": zone}, headers=headers)
        await client.post("/rooms/join", json={"code": room["invite_code"]}, headers=headers)
        habit_id = (
            await client.post(f"/rooms/{room['id']}/habits/{room_habit['id']}/link", json={}, headers=headers)
        ).json()["habit_id"]
        local_today = datetime.now(ZoneInfo(zone)).date()
        response = await client.post(f"/habits/{habit_id}/entries/{local_today}/toggle", headers=headers)
        assert response.status_code == 200, response.text
        ids[tokens["user"]["id"]] = zone

    async with client.session_factory() as session:
        await session.execute(
            update(RoomMemberRow)
            .where(RoomMemberRow.room_id == room["id"])
            .values(joined_at=datetime.now(UTC).replace(tzinfo=None) - timedelta(days=2))
        )
        await session.commit()

    board = (await client.get(f"/rooms/{room['id']}/leaderboard", headers=owner)).json()
    for row in board:
        if row["user_id"] in ids:
            assert row["completions"] == 1, ids[row["user_id"]]
            assert row["streak"] == 1
            assert row["linked_habits"] == 1


async def test_responses_for_mixed_room(client):
    owner = bearer(await login(client, 7000))
    room, room_habits, users, linked = await build_room(client, owner, 7001, 3, 3)
    a, b, c = list(users)
    rh1, rh2, rh3 = (rh["id"] for rh in room_habits)

    await client.put(
        f"/habits/{linked[b][rh1]}/entries/{TODAY}",
        json={"value": 2, "notes": "felt good"},
        headers=users[b],
    )
    foreign = (await client.post("/habits", json={"name": "Foreign"}, headers=owner)).json()
    async with client.session_factory() as session:
        await session.execute(
            update(HabitLinkRow).where(HabitLinkRow.habit_id == linked[c][rh2]).values(habit_id=foreign["id"])
        )
        await session.commit()

    board = (await client.get(f"/rooms/{room['id']}/leaderboard", headers=owner)).json()
    by_user = {row["user_id"]: row for row in board}
    assert len(board) == 4
    assert by_user[a]["completions"] == 3
    assert by_user[a]["linked_habits"] == 3
    assert by_user[b]["completions"] == 3
    assert by_user[c]["completions"] == 2  # the broken link is skipped
    assert by_user[c]["linked_habits"] == 3
    assert by_user[c]["streak"] == 1
    owner_row = next(r for r in board if r["user_id"] not in users)
    assert owner_row["completions"] == 0
    assert owner_row["linked_habits"] == 0
    assert [r["completions"] for r in board] == sorted((r["completions"] for r in board), reverse=True)

    overview = (await client.get(f"/rooms/{room['id']}/habits", params=WINDOW, headers=owner)).json()
    assert [item["habit"]["id"] for item in overview] == [rh1, rh2, rh3]
    assert all(item["linked_habit_id"] is None for item in overview)
    assert all(item["members_linked"] == 3 for item in overview)
    assert all(item["entries"] == {} and item["notes"] == {} for item in overview)

    as_b = (await client.get(f"/rooms/{room['id']}/habits", params=WINDOW, headers=users[b])).json()
    assert [item["linked_habit_id"] for item in as_b] == [linked[b][rh] for rh in (rh1, rh2, rh3)]
    assert as_b[0]["notes"] == {str(TODAY): "felt good"}
    assert as_b[0]["entries"] == {str(TODAY): 2}
    assert as_b[0]["streak"] == 1
    assert as_b[1]["notes"] == {}

    as_c = (await client.get(f"/rooms/{room['id']}/habits", params=WINDOW, headers=users[c])).json()
    assert as_c[0]["linked_habit_id"] == linked[c][rh1]
    assert as_c[1]["linked_habit_id"] is None
    assert as_c[1]["linked_habit_name"] is None
    assert as_c[1]["entries"] == {}
    assert as_c[2]["linked_habit_id"] == linked[c][rh3]

    member_b = (
        await client.get(f"/rooms/{room['id']}/members/{b}/overview", params=WINDOW, headers=owner)
    ).json()
    assert [item["habit"]["id"] for item in member_b] == [linked[b][rh] for rh in (rh1, rh2, rh3)]
    assert member_b[0]["notes"] == {str(TODAY): "felt good"}
    assert member_b[0]["entries"][str(TODAY)] == 2

    member_c = (
        await client.get(f"/rooms/{room['id']}/members/{c}/overview", params=WINDOW, headers=owner)
    ).json()
    assert member_c[0]["habit"]["id"] == linked[c][rh1]
    assert member_c[1]["habit"]["id"] == rh2
    assert member_c[1]["habit"]["uuid"] == f"room-{rh2}"
    assert member_c[1]["entries"] == {}
    assert member_c[2]["habit"]["id"] == linked[c][rh3]
