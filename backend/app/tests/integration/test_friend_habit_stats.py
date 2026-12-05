from datetime import UTC, date, datetime
from zoneinfo import ZoneInfo

from app.tests.integration.conftest import bearer, login
from app.tests.integration.test_friends import befriend, make_users
from app.tests.integration.test_shared_habits import check_in, make_habit, share


def path(owner_id, habit_id, suffix="") -> str:
    return f"/friends/{owner_id}/habits/{habit_id}{suffix}"


async def both(client, headers, owner_id, habit_id):
    return [
        await client.get(path(owner_id, habit_id, suffix), headers=headers)
        for suffix in ("", "/stats/all")
    ]


async def noted_habit(client, owner, name="Meditate") -> tuple[int, date]:
    today = datetime.now(UTC).date()
    habit = await make_habit(client, owner, name)
    await check_in(client, owner, habit, today)
    response = await client.put(
        f"/habits/{habit}/entries/{today}", json={"value": 2, "notes": "private journal"}, headers=owner
    )
    assert response.status_code == 200, response.text
    return habit, today


async def test_a_friend_with_the_habit_shared_gets_both_endpoints(client):
    [(a, a_id), (b, b_id)] = await make_users(client, 9000, 9001)
    await befriend(client, a, b)
    habit, today = await noted_habit(client, a)
    await share(client, a, habit, friend_ids=[b_id])

    detail, stats = await both(client, b, a_id, habit)

    assert detail.status_code == 200, detail.text
    assert detail.json()["id"] == habit and detail.json()["name"] == "Meditate"
    assert stats.status_code == 200, stats.text
    body = stats.json()
    assert body["overview"]["streak"] == 1
    assert body["history"]["today"] == str(today)


async def test_all_friends_sharing_opens_it_for_a_later_friend(client):
    [(a, a_id), (b, _), (c, _)] = await make_users(client, 9010, 9011, 9012)
    await befriend(client, a, b)
    habit, _ = await noted_habit(client, a)
    await share(client, a, habit, all_friends=True)
    await befriend(client, a, c)

    for viewer in (b, c):
        assert [r.status_code for r in await both(client, viewer, a_id, habit)] == [200, 200]


async def test_stats_follow_the_owners_timezone_and_hide_notes(client):
    [(a, a_id), (b, b_id)] = await make_users(client, 9020, 9021)
    await befriend(client, a, b)
    utc_today = datetime.now(UTC).date()
    zone = next(
        name
        for name in ("Pacific/Kiritimati", "Etc/GMT+12")
        if datetime.now(ZoneInfo(name)).date() != utc_today
    )
    owner_today = datetime.now(ZoneInfo(zone)).date()
    habit = await make_habit(client, a)
    await share(client, a, habit, friend_ids=[b_id])
    assert (await client.patch("/me/preferences", json={"timezone": zone}, headers=a)).status_code == 200
    await check_in(client, a, habit, owner_today)
    response = await client.put(
        f"/habits/{habit}/entries/{owner_today}",
        json={"value": 2, "notes": "private journal"},
        headers=a,
    )
    assert response.status_code == 200
    own_view = (await client.get(f"/habits/{habit}/stats/all", headers=a)).json()
    assert own_view["notes"] != []

    await client.patch("/me/preferences", json={"timezone": "Pacific/Auckland"}, headers=b)
    body = (await client.get(path(a_id, habit, "/stats/all"), headers=b)).json()

    assert body["overview"]["streak"] == 1
    assert body["history"]["today"] == str(owner_today)
    assert body["notes"] == []
    assert "private journal" not in str(body)


async def test_reminder_is_hidden_in_the_habit_response(client):
    [(a, a_id), (b, b_id)] = await make_users(client, 9030, 9031)
    await befriend(client, a, b)
    habit = await make_habit(client, a, reminder_hour=7, reminder_min=30)
    await share(client, a, habit, friend_ids=[b_id])
    assert (await client.get(f"/habits/{habit}", headers=a)).json()["reminder_hour"] == 7

    body = (await client.get(path(a_id, habit), headers=b)).json()

    assert body["reminder_hour"] is None and body["reminder_min"] is None


async def test_an_unshared_habit_is_404(client):
    [(a, a_id), (b, b_id), (c, c_id)] = await make_users(client, 9040, 9041, 9042)
    await befriend(client, a, b)
    await befriend(client, a, c)
    habit, _ = await noted_habit(client, a)

    assert [r.status_code for r in await both(client, b, a_id, habit)] == [404, 404]

    await share(client, a, habit, friend_ids=[c_id])

    assert [r.status_code for r in await both(client, b, a_id, habit)] == [404, 404]
    assert [r.status_code for r in await both(client, c, a_id, habit)] == [200, 200]


async def test_removing_the_friendship_closes_it(client):
    [(a, a_id), (b, b_id)] = await make_users(client, 9050, 9051)
    await befriend(client, a, b)
    habit, _ = await noted_habit(client, a)
    await share(client, a, habit, all_friends=True)
    assert [r.status_code for r in await both(client, b, a_id, habit)] == [200, 200]

    assert (await client.delete(f"/friends/{b_id}", headers=a)).status_code == 204

    assert [r.status_code for r in await both(client, b, a_id, habit)] == [404, 404]


async def test_a_stranger_gets_404(client):
    [(a, a_id), (stranger, _)] = await make_users(client, 9060, 9061)
    habit, _ = await noted_habit(client, a)
    await share(client, a, habit, all_friends=True)

    assert [r.status_code for r in await both(client, stranger, a_id, habit)] == [404, 404]
    assert [r.status_code for r in await both(client, stranger, 999999, habit)] == [404, 404]


async def test_a_habit_of_someone_else_is_404_even_when_others_are_shared(client):
    [(a, a_id), (b, b_id)] = await make_users(client, 9070, 9071)
    await befriend(client, a, b)
    shared, _ = await noted_habit(client, a, "Shared")
    await share(client, a, shared, all_friends=True)
    viewers_own = await make_habit(client, b, "Viewer's own")
    await share(client, b, viewers_own, all_friends=True)
    missing = shared + viewers_own + 100

    assert [r.status_code for r in await both(client, b, a_id, viewers_own)] == [404, 404]
    assert [r.status_code for r in await both(client, b, a_id, missing)] == [404, 404]


async def test_a_room_habit_id_is_404(client):
    owner = bearer(await login(client, 9080))
    viewer = bearer(await login(client, 9081))
    owner_id = (await client.get("/me", headers=owner)).json()["id"]
    await befriend(client, owner, viewer)
    mine = await make_habit(client, owner, "Mine")
    await share(client, owner, mine, all_friends=True)
    room = (await client.post("/rooms", json={"name": "Room"}, headers=owner)).json()
    room_habits = [
        (await client.post(f"/rooms/{room['id']}/habits", json={"name": f"R{i}"}, headers=owner)).json()
        for i in range(2)
    ]
    room_habit_id = room_habits[-1]["id"]
    assert room_habit_id != mine

    assert [r.status_code for r in await both(client, viewer, owner_id, room_habit_id)] == [404, 404]
