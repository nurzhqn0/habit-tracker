from sqlalchemy import delete, func, select

from app.infrastructure.db.tables import HabitRow, HabitShareRow
from app.infrastructure.repositories.habit_repo import HabitRepo
from app.infrastructure.repositories.share_repo import HabitShareRepo
from app.tests.integration.test_friends import befriend, make_users
from app.tests.integration.test_shared_habits import make_habit, profile, share, shared_names


async def friend_shares(client, headers, friend_id) -> list[dict]:
    response = await client.get(f"/friends/{friend_id}/shares", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


async def rows_for(client, habit_id) -> int:
    async with client.session_factory() as session:
        query = select(func.count()).select_from(HabitShareRow).where(HabitShareRow.habit_id == habit_id)
        return (await session.execute(query)).scalar_one()


async def test_list_returns_own_habits_in_manual_order_unshared(client):
    [(a, _), (b, b_id)] = await make_users(client, 8500, 8501)
    await befriend(client, a, b)
    first = await make_habit(client, a, "First")
    second = await make_habit(client, a, "Second", color=5)
    third = await make_habit(client, a, "Third")
    await share(client, a, second, all_friends=True)
    await make_habit(client, b, "Not mine")

    listed = await friend_shares(client, a, b_id)

    assert [item["habit_id"] for item in listed] == [first, second, third]
    assert [item["name"] for item in listed] == ["First", "Second", "Third"]
    assert listed[1]["color"] == 5
    assert [item["shared"] for item in listed] == [False, False, False]
    assert [item["all_friends"] for item in listed] == [False, True, False]


async def test_put_shares_with_that_friend_only_and_is_idempotent(client):
    [(a, a_id), (b, b_id), (c, _)] = await make_users(client, 8510, 8511, 8512)
    await befriend(client, a, b)
    await befriend(client, a, c)
    habit = await make_habit(client, a)

    assert (await client.put(f"/friends/{b_id}/shares/{habit}", headers=a)).status_code == 204
    assert (await client.put(f"/friends/{b_id}/shares/{habit}", headers=a)).status_code == 204

    assert shared_names(await profile(client, b, a_id)) == ["Meditate"]
    assert (await profile(client, c, a_id))["shared_habits"] == []
    assert [item["shared"] for item in await friend_shares(client, a, b_id)] == [True]
    assert await rows_for(client, habit) == 1


async def test_delete_stops_sharing_and_is_idempotent(client):
    [(a, a_id), (b, b_id)] = await make_users(client, 8520, 8521)
    await befriend(client, a, b)
    habit = await make_habit(client, a)
    await client.put(f"/friends/{b_id}/shares/{habit}", headers=a)

    assert (await client.delete(f"/friends/{b_id}/shares/{habit}", headers=a)).status_code == 204
    assert (await client.delete(f"/friends/{b_id}/shares/{habit}", headers=a)).status_code == 204

    assert (await profile(client, b, a_id))["shared_habits"] == []
    assert [item["shared"] for item in await friend_shares(client, a, b_id)] == [False]
    assert await rows_for(client, habit) == 0


async def test_toggling_one_friend_leaves_the_others_shares(client):
    [(a, a_id), (b, b_id), (c, c_id)] = await make_users(client, 8530, 8531, 8532)
    await befriend(client, a, b)
    await befriend(client, a, c)
    habit = await make_habit(client, a)
    await client.put(f"/friends/{b_id}/shares/{habit}", headers=a)
    await client.put(f"/friends/{c_id}/shares/{habit}", headers=a)

    await client.delete(f"/friends/{b_id}/shares/{habit}", headers=a)

    assert (await profile(client, b, a_id))["shared_habits"] == []
    assert shared_names(await profile(client, c, a_id)) == ["Meditate"]


async def test_a_non_friend_gets_404_from_all_three(client):
    [(a, _), (b, b_id)] = await make_users(client, 8540, 8541)
    habit = await make_habit(client, a)

    assert (await client.get(f"/friends/{b_id}/shares", headers=a)).status_code == 404
    assert (await client.put(f"/friends/{b_id}/shares/{habit}", headers=a)).status_code == 404
    assert (await client.delete(f"/friends/{b_id}/shares/{habit}", headers=a)).status_code == 404
    assert await rows_for(client, habit) == 0
    assert (await client.get("/friends/999999/shares", headers=b)).status_code == 404


async def test_put_and_delete_on_another_users_habit_get_404(client):
    [(a, a_id), (b, b_id)] = await make_users(client, 8550, 8551)
    await befriend(client, a, b)
    theirs = await make_habit(client, b, "Theirs")

    assert (await client.put(f"/friends/{b_id}/shares/{theirs}", headers=a)).status_code == 404
    assert (await client.delete(f"/friends/{b_id}/shares/{theirs}", headers=a)).status_code == 404
    assert (await client.put(f"/friends/{b_id}/shares/999999", headers=a)).status_code == 404
    assert await rows_for(client, theirs) == 0
    assert (await profile(client, a, b_id))["shared_habits"] == []
    assert a_id != b_id


async def test_add_inserts_nothing_when_the_habit_is_deleted_after_it_was_loaded(client):
    [(a, a_id), (b, b_id)] = await make_users(client, 8560, 8561)
    await befriend(client, a, b)
    habit_id = await make_habit(client, a, "Doomed")

    async with client.session_factory() as session:
        habit = await HabitRepo(session).get_owned(habit_id, a_id)
        async with client.session_factory() as rival:
            await rival.execute(delete(HabitRow).where(HabitRow.id == habit_id))
            await rival.commit()

        await HabitShareRepo(session).add(habit, b_id)

    assert await rows_for(client, habit_id) == 0
