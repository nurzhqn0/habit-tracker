from app.infrastructure.db.tables import FriendshipRow, UserRow
from app.infrastructure.repositories import friend_repo
from app.tests.integration.test_friends import invite_code, make_users


async def test_accept_returns_friend_when_another_request_inserts_the_pair_first(client, monkeypatch):
    [(a, a_id), (b, b_id)] = await make_users(client, 9100, 9101)
    code = await invite_code(client, a)

    original_get = friend_repo.FriendRepo.get
    calls = 0

    async def get_after_rival_insert(self, x, y):
        nonlocal calls
        calls += 1
        if calls > 1:
            return await original_get(self, x, y)
        async with client.session_factory() as rival:
            low, high = sorted((x, y))
            rival.add(FriendshipRow(user_low_id=low, user_high_id=high))
            await rival.commit()
        return None

    monkeypatch.setattr(friend_repo.FriendRepo, "get", get_after_rival_insert)

    response = await client.post(f"/friends/invite/{code}/accept", headers=b)

    assert response.status_code == 200, response.text
    assert response.json()["id"] == a_id
    assert [f["id"] for f in (await client.get("/friends", headers=b)).json()] == [a_id]


async def test_first_invite_fetch_keeps_a_code_another_request_already_stored(client, monkeypatch):
    [(a, a_id), (b, _)] = await make_users(client, 9110, 9111)
    stored_by_rival = "rival-code"

    def generate_after_rival_store() -> str:
        return "own-code"

    original_ensure = friend_repo.FriendRepo.ensure_code

    async def ensure_after_rival_store(self, user):
        async with client.session_factory() as rival:
            row = await rival.get(UserRow, a_id)
            row.friend_code = stored_by_rival
            await rival.commit()
        return await original_ensure(self, user)

    monkeypatch.setattr(friend_repo, "generate_friend_code", generate_after_rival_store)
    monkeypatch.setattr(friend_repo.FriendRepo, "ensure_code", ensure_after_rival_store)

    returned = await invite_code(client, a)

    assert returned == stored_by_rival
    assert (await client.get(f"/friends/invite/{returned}", headers=b)).status_code == 200
