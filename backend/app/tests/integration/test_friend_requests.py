from datetime import timedelta

from sqlalchemy import select, update

from app.infrastructure.db.tables import FriendRequestNoticeRow, UserRow
from app.tests.integration.conftest import bearer, login


async def make_users(client, *telegram_ids):
    tokens = [await login(client, tid) for tid in telegram_ids]
    return [(bearer(t), t["user"]["id"]) for t in tokens]


async def link_bot(client, telegram_id):
    async with client.session_factory() as session:
        await session.execute(
            update(UserRow).where(UserRow.telegram_id == telegram_id).values(bot_linked=True)
        )
        await session.commit()


async def send(client, headers, username):
    response = await client.post("/friends/requests", json={"username": username}, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


async def requests_of(client, headers):
    response = await client.get("/friends/requests", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


async def first_request_id(client, headers, side):
    return (await requests_of(client, headers))[side][0]["request_id"]


async def test_sent_then_incoming_and_outgoing(client):
    [(a, a_id), (b, b_id)] = await make_users(client, 8000, 8001)

    result = await send(client, a, "alice8001")
    assert result == {"status": "sent", "username": "alice8001"}

    outgoing = (await requests_of(client, a))["outgoing"]
    incoming = (await requests_of(client, b))["incoming"]
    assert [r["username"] for r in outgoing] == ["alice8001"]
    assert [r["username"] for r in incoming] == ["alice8000"]
    assert incoming[0]["id"] == a_id
    assert outgoing[0]["id"] == b_id
    assert incoming[0]["photo_url"] == f"/api/v1/avatars/{a_id}"
    assert {"request_id", "first_name", "created_at"} <= incoming[0].keys()
    assert (await requests_of(client, a))["incoming"] == []
    assert (await requests_of(client, b))["outgoing"] == []


async def test_username_is_case_insensitive_and_accepts_at_sign(client):
    [(a, _), (b, _)] = await make_users(client, 8010, 8011)

    result = await send(client, a, "@ALICE8011")

    assert result["status"] == "sent"
    assert len((await requests_of(client, b))["incoming"]) == 1


async def test_exact_match_only(client):
    [(a, _), _b] = await make_users(client, 8020, 8021)

    assert (await send(client, a, "alice802"))["status"] == "not_registered"
    assert (await send(client, a, "ali"))["status"] == "not_registered"
    assert (await send(client, a, "nobody"))["status"] == "not_registered"
    assert (await requests_of(client, a))["outgoing"] == []


async def test_self(client):
    [(a, _)] = await make_users(client, 8030)

    assert (await send(client, a, "alice8030"))["status"] == "self"
    assert (await requests_of(client, a))["outgoing"] == []


async def test_already_sent(client):
    [(a, _), _b] = await make_users(client, 8040, 8041)
    await send(client, a, "alice8041")

    assert (await send(client, a, "alice8041"))["status"] == "already_sent"
    assert len((await requests_of(client, a))["outgoing"]) == 1


async def test_already_friends(client):
    [(a, _), (b, _)] = await make_users(client, 8050, 8051)
    await send(client, a, "alice8051")
    request_id = await first_request_id(client, b, "incoming")
    await client.post(f"/friends/requests/{request_id}/accept", headers=b)

    assert (await send(client, a, "alice8051"))["status"] == "already_friends"
    assert (await send(client, b, "alice8050"))["status"] == "already_friends"


async def test_request_in_other_direction_auto_accepts(client):
    [(a, a_id), (b, b_id)] = await make_users(client, 8060, 8061)
    await send(client, a, "alice8061")

    result = await send(client, b, "alice8060")

    assert result["status"] == "accepted"
    assert [f["id"] for f in (await client.get("/friends", headers=a)).json()] == [b_id]
    assert [f["id"] for f in (await client.get("/friends", headers=b)).json()] == [a_id]
    for headers in (a, b):
        assert await requests_of(client, headers) == {"incoming": [], "outgoing": []}


async def test_accept_makes_friends_and_deletes_request(client):
    [(a, a_id), (b, b_id)] = await make_users(client, 8070, 8071)
    await send(client, a, "alice8071")
    request_id = await first_request_id(client, b, "incoming")

    accepted = await client.post(f"/friends/requests/{request_id}/accept", headers=b)

    assert accepted.status_code == 200
    assert accepted.json()["id"] == a_id
    assert [f["id"] for f in (await client.get("/friends", headers=a)).json()] == [b_id]
    assert [f["id"] for f in (await client.get("/friends", headers=b)).json()] == [a_id]
    assert await requests_of(client, b) == {"incoming": [], "outgoing": []}
    assert (await client.post(f"/friends/requests/{request_id}/accept", headers=b)).status_code == 404


async def test_decline_deletes_request_without_friendship(client):
    [(a, _), (b, _)] = await make_users(client, 8080, 8081)
    await send(client, a, "alice8081")
    request_id = await first_request_id(client, b, "incoming")

    declined = await client.post(f"/friends/requests/{request_id}/decline", headers=b)

    assert declined.status_code == 204
    assert await requests_of(client, a) == {"incoming": [], "outgoing": []}
    assert (await client.get("/friends", headers=a)).json() == []
    assert (await client.post(f"/friends/requests/{request_id}/decline", headers=b)).status_code == 404


async def test_cancel_by_sender(client):
    [(a, _), (b, _)] = await make_users(client, 8090, 8091)
    await send(client, a, "alice8091")
    request_id = await first_request_id(client, a, "outgoing")

    cancelled = await client.delete(f"/friends/requests/{request_id}", headers=a)

    assert cancelled.status_code == 204
    assert (await requests_of(client, b))["incoming"] == []
    assert (await client.delete(f"/friends/requests/{request_id}", headers=a)).status_code == 404


async def test_only_the_right_party_can_act(client):
    [(a, _), (b, _), (c, _)] = await make_users(client, 8100, 8101, 8102)
    await send(client, a, "alice8101")
    request_id = await first_request_id(client, a, "outgoing")

    for headers in (a, c):
        assert (await client.post(f"/friends/requests/{request_id}/accept", headers=headers)).status_code == 404
        assert (await client.post(f"/friends/requests/{request_id}/decline", headers=headers)).status_code == 404
    for headers in (b, c):
        assert (await client.delete(f"/friends/requests/{request_id}", headers=headers)).status_code == 404

    assert len((await requests_of(client, b))["incoming"]) == 1
    assert (await client.post("/friends/requests/99999/accept", headers=b)).status_code == 404


async def test_fifty_first_pending_request_is_429(client):
    [(a, _), *_others] = await make_users(client, *range(8200, 8252))
    for n in range(50):
        assert (await send(client, a, f"alice{8201 + n}"))["status"] == "sent"

    response = await client.post("/friends/requests", json={"username": "alice8251"}, headers=a)

    assert response.status_code == 429
    assert len((await requests_of(client, a))["outgoing"]) == 50


async def test_limit_does_not_block_statuses_that_create_nothing(client):
    [(a, _), *_others] = await make_users(client, *range(8300, 8352))
    for n in range(50):
        await send(client, a, f"alice{8301 + n}")

    assert (await send(client, a, "alice8301"))["status"] == "already_sent"
    assert (await send(client, a, "ghost"))["status"] == "not_registered"


async def test_bot_message_once_for_repeat_requests_within_a_day(client, fake_bot):
    [(a, _), _b] = await make_users(client, 8400, 8401)
    await link_bot(client, 8401)

    await send(client, a, "alice8401")
    request_id = await first_request_id(client, a, "outgoing")
    await client.delete(f"/friends/requests/{request_id}", headers=a)
    assert (await send(client, a, "alice8401"))["status"] == "sent"

    assert len(fake_bot.sent) == 1
    message = fake_bot.sent[0]
    assert message["chat_id"] == 8401
    assert message["text"] == "Alice (@alice8400) wants to be friends on HabitFlow"
    button = message["reply_markup"].inline_keyboard[0][0]
    assert button.text == "Open"
    assert button.url.endswith("/habitflow?startapp=friends")


async def test_notice_survives_decline_so_sender_cannot_re_ping(client, fake_bot):
    [(a, _), (b, _)] = await make_users(client, 8410, 8411)
    await link_bot(client, 8411)
    await send(client, a, "alice8411")
    request_id = await first_request_id(client, b, "incoming")
    await client.post(f"/friends/requests/{request_id}/decline", headers=b)

    await send(client, a, "alice8411")

    assert len(fake_bot.sent) == 1
    async with client.session_factory() as session:
        assert len((await session.execute(select(FriendRequestNoticeRow))).scalars().all()) == 1


async def test_bot_message_sent_again_after_a_day(client, fake_bot):
    [(a, _), _b] = await make_users(client, 8420, 8421)
    await link_bot(client, 8421)
    await send(client, a, "alice8421")
    async with client.session_factory() as session:
        notice = (await session.execute(select(FriendRequestNoticeRow))).scalar_one()
        notice.last_sent_at -= timedelta(hours=25)
        await session.commit()
    request_id = await first_request_id(client, a, "outgoing")
    await client.delete(f"/friends/requests/{request_id}", headers=a)

    await send(client, a, "alice8421")

    assert len(fake_bot.sent) == 2


async def test_no_bot_message_without_bot_linked(client, fake_bot):
    [(a, _), _b] = await make_users(client, 8430, 8431)

    assert (await send(client, a, "alice8431"))["status"] == "sent"

    assert fake_bot.sent == []


async def test_send_failure_does_not_fail_request_or_record_notice(client, fake_bot):
    [(a, _), (b, _)] = await make_users(client, 8440, 8441)
    await link_bot(client, 8441)
    fake_bot.fail = True

    assert (await send(client, a, "alice8441"))["status"] == "sent"
    assert len((await requests_of(client, b))["incoming"]) == 1

    fake_bot.fail = False
    request_id = await first_request_id(client, a, "outgoing")
    await client.delete(f"/friends/requests/{request_id}", headers=a)
    await send(client, a, "alice8441")
    assert len(fake_bot.sent) == 1


async def test_works_when_the_app_has_no_bot(client):
    [(a, _), _b] = await make_users(client, 8450, 8451)
    await link_bot(client, 8451)

    assert (await send(client, a, "alice8451"))["status"] == "sent"


async def test_befriending_by_invite_link_clears_pending_requests(client):
    [(a, _), (b, _)] = await make_users(client, 8460, 8461)
    await send(client, a, "alice8461")
    code = (await client.get("/friends/invite", headers=a)).json()["invite_code"]

    await client.post(f"/friends/invite/{code}/accept", headers=b)

    assert await requests_of(client, b) == {"incoming": [], "outgoing": []}


async def test_requests_require_auth(client):
    assert (await client.get("/friends/requests")).status_code in (401, 403)
