from app.tests.integration.conftest import bearer, login


async def make_users(client, *telegram_ids):
    tokens = [await login(client, tid) for tid in telegram_ids]
    return [(bearer(t), t["user"]["id"]) for t in tokens]


async def invite_code(client, headers) -> str:
    response = await client.get("/friends/invite", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()["invite_code"]


async def befriend(client, a_headers, b_headers):
    code = await invite_code(client, a_headers)
    response = await client.post(f"/friends/invite/{code}/accept", headers=b_headers)
    assert response.status_code == 200, response.text


async def test_invite_link_is_stable_and_built_like_room_links(client):
    [(a, _)] = await make_users(client, 7000)

    first = (await client.get("/friends/invite", headers=a)).json()
    second = (await client.get("/friends/invite", headers=a)).json()

    assert first == second
    assert first["link"].endswith(f"/habitflow?startapp=friend_{first['invite_code']}")
    assert first["link"].startswith("https://t.me/")


async def test_invite_card(client):
    [(a, a_id), (b, _)] = await make_users(client, 7010, 7011)
    code = await invite_code(client, a)

    card = (await client.get(f"/friends/invite/{code}", headers=b)).json()
    assert card == {
        "id": a_id,
        "first_name": "Alice",
        "username": "alice7010",
        "photo_url": f"/api/v1/avatars/{a_id}",
        "is_self": False,
        "already_friends": False,
    }

    own = (await client.get(f"/friends/invite/{code}", headers=a)).json()
    assert own["is_self"] is True

    assert (await client.get("/friends/invite/nope", headers=b)).status_code == 404


async def test_accept_makes_both_users_see_each_other(client):
    [(a, a_id), (b, b_id)] = await make_users(client, 7020, 7021)
    code = await invite_code(client, a)

    accepted = await client.post(f"/friends/invite/{code}/accept", headers=b)
    assert accepted.status_code == 200
    assert accepted.json()["id"] == a_id

    a_friends = (await client.get("/friends", headers=a)).json()
    b_friends = (await client.get("/friends", headers=b)).json()
    assert [f["id"] for f in a_friends] == [b_id]
    assert [f["id"] for f in b_friends] == [a_id]
    assert set(a_friends[0]) == {"id", "first_name", "username", "photo_url", "since"}

    card = (await client.get(f"/friends/invite/{code}", headers=b)).json()
    assert card["already_friends"] is True


async def test_accepting_twice_keeps_one_friendship(client):
    [(a, a_id), (b, b_id)] = await make_users(client, 7030, 7031)
    code = await invite_code(client, a)

    assert (await client.post(f"/friends/invite/{code}/accept", headers=b)).status_code == 200
    assert (await client.post(f"/friends/invite/{code}/accept", headers=b)).status_code == 200

    assert [f["id"] for f in (await client.get("/friends", headers=a)).json()] == [b_id]
    assert [f["id"] for f in (await client.get("/friends", headers=b)).json()] == [a_id]


async def test_own_code_is_422(client):
    [(a, _)] = await make_users(client, 7040)
    code = await invite_code(client, a)

    assert (await client.post(f"/friends/invite/{code}/accept", headers=a)).status_code == 422


async def test_unknown_code_accept_is_404(client):
    [(a, _)] = await make_users(client, 7045)

    assert (await client.post("/friends/invite/nope/accept", headers=a)).status_code == 404


async def test_rotate_kills_the_old_code(client):
    [(a, _), (b, _)] = await make_users(client, 7050, 7051)
    old = await invite_code(client, a)

    rotated = await client.post("/friends/invite/rotate", headers=a)
    assert rotated.status_code == 200
    new = rotated.json()["invite_code"]
    assert new != old
    assert rotated.json()["link"].endswith(f"startapp=friend_{new}")

    assert (await client.get(f"/friends/invite/{old}", headers=b)).status_code == 404
    assert (await client.post(f"/friends/invite/{old}/accept", headers=b)).status_code == 404
    assert (await client.post(f"/friends/invite/{new}/accept", headers=b)).status_code == 200


async def test_rotate_keeps_existing_friendships(client):
    [(a, _), (b, _)] = await make_users(client, 7055, 7056)
    await befriend(client, a, b)

    await client.post("/friends/invite/rotate", headers=a)

    assert len((await client.get("/friends", headers=a)).json()) == 1


async def test_friend_profile_and_non_friend_404(client):
    [(a, a_id), (b, b_id), (c, c_id)] = await make_users(client, 7060, 7061, 7062)
    await befriend(client, a, b)
    await befriend(client, a, c)

    profile = (await client.get(f"/friends/{a_id}", headers=b)).json()
    assert profile == {
        "id": a_id,
        "first_name": "Alice",
        "username": "alice7060",
        "photo_url": f"/api/v1/avatars/{a_id}",
        "friend_count": 2,
        "summary": None,
        "shared_habits": [],
    }

    assert (await client.get(f"/friends/{c_id}", headers=b)).status_code == 404
    assert (await client.get("/friends/999999", headers=b)).status_code == 404
    assert (await client.get(f"/friends/{b_id}", headers=b)).status_code == 404


async def test_delete_removes_for_both_and_is_silent(client):
    [(a, a_id), (b, b_id)] = await make_users(client, 7070, 7071)
    await befriend(client, a, b)

    assert (await client.delete(f"/friends/{b_id}", headers=a)).status_code == 204

    assert (await client.get("/friends", headers=a)).json() == []
    assert (await client.get("/friends", headers=b)).json() == []
    assert (await client.get(f"/friends/{a_id}", headers=b)).status_code == 404
    assert (await client.delete(f"/friends/{b_id}", headers=a)).status_code == 204
    assert (await client.delete("/friends/999999", headers=a)).status_code == 204


async def test_friends_newest_first(client):
    [(a, _), (b, b_id), (c, c_id)] = await make_users(client, 7080, 7081, 7082)
    await befriend(client, a, b)
    await befriend(client, a, c)

    assert [f["id"] for f in (await client.get("/friends", headers=a)).json()] == [c_id, b_id]


async def test_friends_require_auth(client):
    assert (await client.get("/friends")).status_code == 401
    assert (await client.get("/friends/invite")).status_code == 401
