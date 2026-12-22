from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import func, select

from app.infrastructure.db.tables import HabitRow, HabitShareRow
from app.infrastructure.repositories.friend_repo import FriendRepo
from app.infrastructure.repositories.share_repo import HabitShareRepo
from app.tests.integration.test_friends import befriend, make_users


async def make_habit(client, headers, name="Meditate", **overrides) -> int:
    response = await client.post("/habits", json={"name": name, **overrides}, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()["id"]


async def share(client, headers, habit_id, *, all_friends=False, friend_ids=()):
    response = await client.put(
        f"/habits/{habit_id}/sharing",
        json={"all_friends": all_friends, "friend_ids": list(friend_ids)},
        headers=headers,
    )
    assert response.status_code == 200, response.text
    return response.json()


async def check_in(client, headers, habit_id, day, value=2):
    response = await client.put(f"/habits/{habit_id}/entries/{day}", json={"value": value}, headers=headers)
    assert response.status_code == 200, response.text


async def profile(client, viewer_headers, owner_id) -> dict:
    response = await client.get(f"/friends/{owner_id}", headers=viewer_headers)
    assert response.status_code == 200, response.text
    return response.json()


def shared_names(body) -> list[str]:
    return [h["name"] for h in body["shared_habits"]]


async def share_rows(client) -> int:
    async with client.session_factory() as session:
        return (await session.execute(select(func.count()).select_from(HabitShareRow))).scalar_one()


async def test_a_habit_is_invisible_until_shared(client):
    [(a, a_id), (b, _)] = await make_users(client, 8000, 8001)
    await befriend(client, a, b)
    await make_habit(client, a)

    body = await profile(client, b, a_id)

    assert body["summary"] is None
    assert body["shared_habits"] == []


async def test_a_habit_is_visible_to_the_ticked_friend_only(client):
    [(a, a_id), (b, b_id), (c, _)] = await make_users(client, 8010, 8011, 8012)
    await befriend(client, a, b)
    await befriend(client, a, c)
    habit = await make_habit(client, a)

    saved = await share(client, a, habit, friend_ids=[b_id])

    assert saved == {"all_friends": False, "friend_ids": [b_id]}
    assert shared_names(await profile(client, b, a_id)) == ["Meditate"]
    seen_by_c = await profile(client, c, a_id)
    assert seen_by_c["shared_habits"] == [] and seen_by_c["summary"] is None


async def test_all_friends_includes_friends_added_later(client):
    [(a, a_id), (b, _), (c, _)] = await make_users(client, 8020, 8021, 8022)
    await befriend(client, a, b)
    habit = await make_habit(client, a)

    await share(client, a, habit, all_friends=True)
    await befriend(client, a, c)

    assert shared_names(await profile(client, b, a_id)) == ["Meditate"]
    assert shared_names(await profile(client, c, a_id)) == ["Meditate"]


async def test_all_friends_survives_remove_and_add_again(client):
    [(a, a_id), (b, b_id)] = await make_users(client, 8030, 8031)
    await befriend(client, a, b)
    habit = await make_habit(client, a)
    await share(client, a, habit, all_friends=True)

    assert (await client.delete(f"/friends/{b_id}", headers=a)).status_code == 204
    assert (await client.get(f"/friends/{a_id}", headers=b)).status_code == 404
    await befriend(client, a, b)

    assert shared_names(await profile(client, b, a_id)) == ["Meditate"]


async def test_sharing_defaults_to_nothing_and_put_replaces(client):
    [(a, _), (b, b_id), (c, c_id)] = await make_users(client, 8040, 8041, 8042)
    await befriend(client, a, b)
    await befriend(client, a, c)
    habit = await make_habit(client, a)

    first = await client.get(f"/habits/{habit}/sharing", headers=a)
    assert first.json() == {"all_friends": False, "friend_ids": []}

    await share(client, a, habit, friend_ids=[b_id, c_id, b_id])
    await share(client, a, habit, friend_ids=[c_id])

    after = (await client.get(f"/habits/{habit}/sharing", headers=a)).json()
    assert after == {"all_friends": False, "friend_ids": [c_id]}


async def test_friend_ids_must_be_current_friends(client):
    [(a, a_id), (b, b_id), (c, c_id)] = await make_users(client, 8050, 8051, 8052)
    await befriend(client, a, b)
    habit = await make_habit(client, a)

    stranger = await client.put(
        f"/habits/{habit}/sharing", json={"all_friends": False, "friend_ids": [b_id, c_id]}, headers=a
    )
    own = await client.put(
        f"/habits/{habit}/sharing", json={"all_friends": False, "friend_ids": [a_id]}, headers=a
    )

    assert stranger.status_code == 422
    assert own.status_code == 422
    assert await share_rows(client) == 0
    assert (await client.get(f"/habits/{habit}/sharing", headers=a)).json()["friend_ids"] == []


async def test_only_the_owner_manages_sharing(client):
    [(a, _), (b, _)] = await make_users(client, 8060, 8061)
    await befriend(client, a, b)
    habit = await make_habit(client, a)
    await share(client, a, habit, all_friends=True)

    assert (await client.get(f"/habits/{habit}/sharing", headers=b)).status_code == 404
    put = await client.put(
        f"/habits/{habit}/sharing", json={"all_friends": False, "friend_ids": []}, headers=b
    )
    assert put.status_code == 404
    assert (await client.get("/habits/999999/sharing", headers=a)).status_code == 404


async def test_removing_a_friend_deletes_shares_both_ways(client):
    [(a, a_id), (b, b_id), (c, c_id)] = await make_users(client, 8070, 8071, 8072)
    await befriend(client, a, b)
    await befriend(client, a, c)
    mine = await make_habit(client, a, "Mine")
    theirs = await make_habit(client, b, "Theirs")
    await share(client, a, mine, friend_ids=[b_id, c_id])
    await share(client, b, theirs, friend_ids=[a_id])
    assert await share_rows(client) == 3

    assert (await client.delete(f"/friends/{b_id}", headers=a)).status_code == 204

    assert await share_rows(client) == 1
    assert (await client.get(f"/habits/{mine}/sharing", headers=a)).json()["friend_ids"] == [c_id]
    assert (await client.get(f"/habits/{theirs}/sharing", headers=b)).json()["friend_ids"] == []
    await befriend(client, a, b)
    assert (await profile(client, b, a_id))["shared_habits"] == []
    assert (await profile(client, a, b_id))["shared_habits"] == []


async def test_summary_counts_only_habits_shared_with_the_viewer(client):
    [(a, a_id), (b, b_id), (c, _)] = await make_users(client, 8080, 8081, 8082)
    await befriend(client, a, b)
    await befriend(client, a, c)
    today = datetime.now(UTC).date()
    run = await make_habit(client, a, "Run")
    read = await make_habit(client, a, "Read")
    await make_habit(client, a, "Private")
    for day in (today - timedelta(days=1), today):
        await check_in(client, a, run, day)
    await share(client, a, run, all_friends=True)
    await share(client, a, read, friend_ids=[b_id])

    seen_by_b = await profile(client, b, a_id)
    seen_by_c = await profile(client, c, a_id)

    assert seen_by_b["summary"] == {"habits": 2, "best_streak": 2, "today_percent": 50}
    assert seen_by_c["summary"] == {"habits": 1, "best_streak": 2, "today_percent": 100}
    assert seen_by_b["friend_count"] == 2


async def test_shared_habit_rows_follow_the_owners_manual_order(client):
    [(a, a_id), (b, _)] = await make_users(client, 8090, 8091)
    await befriend(client, a, b)
    today = datetime.now(UTC).date()
    first = await make_habit(client, a, "First", color=3)
    second = await make_habit(client, a, "Second")
    third = await make_habit(client, a, "Third")
    for habit in (first, second, third):
        await share(client, a, habit, all_friends=True)
    await check_in(client, a, second, today)
    reorder = await client.put("/habits/positions", json={"ordered_ids": [third, first, second]}, headers=a)
    assert reorder.status_code == 204

    body = await profile(client, b, a_id)

    assert shared_names(body) == ["Third", "First", "Second"]
    row = body["shared_habits"][2]
    assert set(row) == {"id", "name", "color", "score", "streak", "last7", "last7_done", "last7_skipped"}
    assert row["id"] == second
    assert row["streak"] == 1 and row["score"] > 0
    assert row["last7"] == [-1, -1, -1, -1, -1, -1, 2]
    assert row["last7_done"] == [False] * 6 + [True]
    assert body["shared_habits"][1]["color"] == 3


async def test_today_and_last7_use_the_owners_timezone(client):
    [(a, a_id), (b, _)] = await make_users(client, 8100, 8101)
    await befriend(client, a, b)
    utc_today = datetime.now(UTC).date()
    zone = next(
        name
        for name in ("Pacific/Kiritimati", "Etc/GMT+12")
        if datetime.now(ZoneInfo(name)).date() != utc_today
    )
    owner_today = datetime.now(ZoneInfo(zone)).date()
    habit = await make_habit(client, a)
    await share(client, a, habit, all_friends=True)
    await check_in(client, a, habit, owner_today)

    before = await profile(client, b, a_id)
    assert before["summary"]["today_percent"] == 0
    assert before["shared_habits"][0]["last7"] != [-1] * 6 + [2]

    patched = await client.patch("/me/preferences", json={"timezone": zone}, headers=a)
    assert patched.status_code == 200

    after = await profile(client, b, a_id)
    assert after["summary"]["today_percent"] == 100
    assert after["shared_habits"][0]["last7"] == [-1] * 6 + [2]


async def test_viewer_timezone_does_not_matter(client):
    [(a, a_id), (b, _)] = await make_users(client, 8110, 8111)
    await befriend(client, a, b)
    habit = await make_habit(client, a)
    await share(client, a, habit, all_friends=True)
    await check_in(client, a, habit, datetime.now(UTC).date())

    await client.patch("/me/preferences", json={"timezone": "Pacific/Kiritimati"}, headers=b)

    assert (await profile(client, b, a_id))["summary"]["today_percent"] == 100


async def test_deleting_a_habit_drops_its_shares(client):
    [(a, a_id), (b, b_id)] = await make_users(client, 8120, 8121)
    await befriend(client, a, b)
    habit = await make_habit(client, a)
    await share(client, a, habit, friend_ids=[b_id])

    assert (await client.delete(f"/habits/{habit}", headers=a)).status_code == 204

    assert await share_rows(client) == 0
    assert (await profile(client, b, a_id))["shared_habits"] == []


async def test_sharing_requires_auth(client):
    assert (await client.get("/habits/1/sharing")).status_code == 401
    body = {"all_friends": True, "friend_ids": []}
    assert (await client.put("/habits/1/sharing", json=body)).status_code == 401


async def test_last7_done_follows_the_same_rule_as_today_percent(client):
    [(a, a_id), (b, _)] = await make_users(client, 8110, 8111)
    await befriend(client, a, b)
    today = datetime.now(UTC).date().isoformat()
    at_least = await make_habit(client, a, "Read", type=1, target_type=0, target_value=10.0)
    at_most = await make_habit(client, a, "Coffee", type=1, target_type=1, target_value=2.0)
    missed = await make_habit(client, a, "Run", type=1, target_type=0, target_value=10.0)
    yes_no = await make_habit(client, a, "Meditate")
    for habit in (at_least, at_most, missed, yes_no):
        await share(client, a, habit, all_friends=True)
    await check_in(client, a, at_least, today, 10000)
    await check_in(client, a, at_most, today, 0)
    await check_in(client, a, missed, today, 2)
    await check_in(client, a, yes_no, today, 2)

    body = await profile(client, b, a_id)

    done_today = {h["name"]: h["last7_done"][-1] for h in body["shared_habits"]}
    assert done_today == {"Read": True, "Coffee": True, "Run": False, "Meditate": True}
    assert all(len(h["last7_done"]) == 7 and not any(h["last7_done"][:-1]) for h in body["shared_habits"])
    assert body["summary"]["today_percent"] == 75


async def test_last7_skipped_marks_only_skipped_yes_no_days(client):
    [(a, a_id), (b, _)] = await make_users(client, 8170, 8171)
    await befriend(client, a, b)
    today = datetime.now(UTC).date()
    meditate = await make_habit(client, a, "Meditate")
    pages = await make_habit(client, a, "Pages", type=1, target_type=0, target_value=10.0)
    run = await make_habit(client, a, "Run")
    for habit in (meditate, pages, run):
        await share(client, a, habit, all_friends=True)
    await check_in(client, a, meditate, today - timedelta(days=1), 2)
    await check_in(client, a, run, today, 2)
    before = await profile(client, b, a_id)

    await check_in(client, a, meditate, today, 3)
    await check_in(client, a, pages, today, 3)
    body = await profile(client, b, a_id)

    rows = {h["name"]: h for h in body["shared_habits"]}
    assert rows["Meditate"]["last7_skipped"] == [False] * 6 + [True]
    assert rows["Meditate"]["last7_done"] == [False] * 5 + [True, False]
    assert rows["Pages"]["last7"][-1] == 3
    assert rows["Pages"]["last7_skipped"] == [False] * 7
    assert rows["Run"]["last7_skipped"] == [False] * 7
    assert body["summary"]["today_percent"] == before["summary"]["today_percent"] == 33


async def test_sharing_after_the_friendship_ended_inserts_nothing(client):
    [(a, a_id), (b, b_id)] = await make_users(client, 8120, 8121)
    await befriend(client, a, b)
    habit = await make_habit(client, a)
    assert (await client.delete(f"/friends/{a_id}", headers=b)).status_code == 204

    async with client.session_factory() as session:
        row = await session.get(HabitRow, habit)
        await HabitShareRepo(session).replace(row, False, {b_id})

    assert await share_rows(client) == 0


async def test_a_new_friendship_starts_with_nothing_shared(client):
    [(a, a_id), (b, b_id)] = await make_users(client, 8130, 8131)
    habit = await make_habit(client, a)
    async with client.session_factory() as session:
        session.add(HabitShareRow(habit_id=habit, user_id=b_id))
        await session.commit()

    await befriend(client, a, b)

    assert await share_rows(client) == 0
    assert (await profile(client, b, a_id))["shared_habits"] == []


async def test_a_new_friendship_by_request_starts_with_nothing_shared(client):
    [(a, a_id), (b, b_id)] = await make_users(client, 8140, 8141)
    habit = await make_habit(client, a)
    async with client.session_factory() as session:
        session.add(HabitShareRow(habit_id=habit, user_id=b_id))
        await session.commit()

    async with client.session_factory() as session:
        repo = FriendRepo(session)
        assert await repo.create_request(a_id, b_id, 10)
        request = await repo.find_request(a_id, b_id)
        assert await repo.accept_request(request.id, b_id) is not None

    assert await share_rows(client) == 0


async def test_accepting_an_existing_friendship_keeps_shares(client):
    [(a, _), (b, b_id)] = await make_users(client, 8150, 8151)
    await befriend(client, a, b)
    habit = await make_habit(client, a)
    await share(client, a, habit, friend_ids=[b_id])

    await befriend(client, a, b)

    assert await share_rows(client) == 1


async def test_get_sharing_lists_only_current_friends(client):
    [(a, _), (b, b_id)] = await make_users(client, 8160, 8161)
    habit = await make_habit(client, a)
    async with client.session_factory() as session:
        session.add(HabitShareRow(habit_id=habit, user_id=b_id))
        await session.commit()

    assert (await client.get(f"/habits/{habit}/sharing", headers=a)).json()["friend_ids"] == []
