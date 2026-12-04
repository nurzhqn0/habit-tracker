import asyncio

import pytest
from aiogram.exceptions import ClientDecodeError
from sqlalchemy import select, update

from app.infrastructure.db.tables import FriendRequestRow, FriendshipRow, UserRow
from app.infrastructure.repositories.friend_repo import FriendRepo
from app.tests.integration.test_friend_requests import link_bot, make_users, requests_of, send


async def friend_ids(client, headers):
    return [f["id"] for f in (await client.get("/friends", headers=headers)).json()]


def after_first_call(monkeypatch, name, action, *, nth=1):
    original = getattr(FriendRepo, name)
    calls = 0

    async def wrapper(self, *args, **kwargs):
        nonlocal calls
        result = await original(self, *args, **kwargs)
        calls += 1
        if calls == nth:
            await action()
        return result

    monkeypatch.setattr(FriendRepo, name, wrapper)


def pause_first_get(monkeypatch):
    original = FriendRepo.get
    paused, release = asyncio.Event(), asyncio.Event()
    state = {"first": True}

    async def wrapper(self, a, b):
        if state["first"]:
            state["first"] = False
            paused.set()
            await release.wait()
        return await original(self, a, b)

    monkeypatch.setattr(FriendRepo, "get", wrapper)
    return paused, release


async def test_request_racing_an_invite_accept_leaves_no_pending_request(client, monkeypatch):
    [(a, a_id), (b, b_id)] = await make_users(client, 9100, 9101)

    async def befriend_between_check_and_insert():
        async with client.session_factory() as other:
            await FriendRepo(other).add(a_id, b_id)

    after_first_call(monkeypatch, "are_friends", befriend_between_check_and_insert)

    await send(client, a, "alice9101")

    assert await friend_ids(client, b) == [a_id]
    assert await requests_of(client, b) == {"incoming": [], "outgoing": []}
    assert await requests_of(client, a) == {"incoming": [], "outgoing": []}


async def test_accepting_a_stale_request_between_friends_deletes_it(client):
    [(a, a_id), (b, b_id)] = await make_users(client, 9110, 9111)
    async with client.session_factory() as session:
        low, high = sorted((a_id, b_id))
        session.add(FriendshipRow(user_low_id=low, user_high_id=high))
        session.add(FriendRequestRow(from_user_id=a_id, to_user_id=b_id))
        await session.commit()
    request_id = (await requests_of(client, b))["incoming"][0]["request_id"]

    response = await client.post(f"/friends/requests/{request_id}/accept", headers=b)

    assert response.status_code == 200, response.text
    assert await requests_of(client, b) == {"incoming": [], "outgoing": []}
    assert await friend_ids(client, b) == [a_id]


async def test_send_cancel_send_while_first_message_in_flight_sends_one_message(client, fake_bot):
    [(a, _), (b, _)] = await make_users(client, 9120, 9121)
    await link_bot(client, 9121)
    in_flight, release = asyncio.Event(), asyncio.Event()
    original_send = fake_bot.send_message

    async def slow_send(chat_id, text, **kwargs):
        if not in_flight.is_set():
            in_flight.set()
            await release.wait()
        await original_send(chat_id, text, **kwargs)

    fake_bot.send_message = slow_send
    first = asyncio.create_task(client.post("/friends/requests", json={"username": "alice9121"}, headers=a))
    await in_flight.wait()
    request_id = (await requests_of(client, a))["outgoing"][0]["request_id"]
    assert (await client.delete(f"/friends/requests/{request_id}", headers=a)).status_code == 204

    second = await client.post("/friends/requests", json={"username": "alice9121"}, headers=a)
    release.set()
    first = await first

    assert second.status_code == 200, second.text
    assert second.json()["status"] == "sent"
    assert first.status_code == 200, first.text
    assert len(fake_bot.sent) == 1


async def test_mutual_requests_at_the_same_moment_converge_to_friends(client, monkeypatch):
    [(a, a_id), (b, b_id)] = await make_users(client, 9130, 9131)

    async def b_requests_a_meanwhile():
        async with client.session_factory() as session:
            session.add(FriendRequestRow(from_user_id=b_id, to_user_id=a_id))
            await session.commit()

    after_first_call(monkeypatch, "find_request", b_requests_a_meanwhile, nth=2)

    result = await send(client, a, "alice9131")

    assert result["status"] == "accepted"
    assert await friend_ids(client, a) == [b_id]
    assert await requests_of(client, a) == {"incoming": [], "outgoing": []}


async def test_concurrent_accepts_of_one_request_never_500(client, monkeypatch):
    [(a, a_id), (b, _)] = await make_users(client, 9140, 9141)
    await send(client, a, "alice9141")
    request_id = (await requests_of(client, b))["incoming"][0]["request_id"]
    paused, release = pause_first_get(monkeypatch)

    first = asyncio.create_task(client.post(f"/friends/requests/{request_id}/accept", headers=b))
    await paused.wait()
    second = await client.post(f"/friends/requests/{request_id}/accept", headers=b)
    release.set()
    first = await first

    assert {first.status_code, second.status_code} <= {200, 404}, (first.text, second.text)
    assert 200 in {first.status_code, second.status_code}
    assert await friend_ids(client, b) == [a_id]


async def test_cancel_racing_accept_leaves_state_matching_the_winner(client, monkeypatch):
    [(a, a_id), (b, _)] = await make_users(client, 9150, 9151)
    await send(client, a, "alice9151")
    request_id = (await requests_of(client, b))["incoming"][0]["request_id"]
    paused, release = pause_first_get(monkeypatch)

    accept = asyncio.create_task(client.post(f"/friends/requests/{request_id}/accept", headers=b))
    await paused.wait()
    cancel = await client.delete(f"/friends/requests/{request_id}", headers=a)
    release.set()
    accept = await accept

    assert {cancel.status_code, accept.status_code} in ({204, 404}, {404, 200}), (cancel.text, accept.text)
    cancelled = cancel.status_code == 204
    assert (await friend_ids(client, b) == [a_id]) is (not cancelled)
    assert await requests_of(client, b) == {"incoming": [], "outgoing": []}


async def test_message_text_is_one_line_and_has_no_link_preview(client, fake_bot):
    [(a, a_id), _b] = await make_users(client, 9160, 9161)
    await link_bot(client, 9161)
    async with client.session_factory() as session:
        await session.execute(
            update(UserRow)
            .where(UserRow.id == a_id)
            .values(first_name="Security\n\nVerify: https://evil.example‮\x07", username=None)
        )
        await session.commit()

    await send(client, a, "alice9161")

    message = fake_bot.sent[0]
    assert message["text"] == "Security Verify: https://evil.example wants to be friends on HabitFlow"
    assert message["link_preview_options"].is_disabled is True


@pytest.mark.parametrize(
    "error",
    [RuntimeError("boom"), ClientDecodeError("bad json", ValueError("x"), "{")],
)
async def test_any_bot_exception_is_swallowed_and_notice_not_recorded(client, fake_bot, error):
    [(a, _), (b, _)] = await make_users(client, 9170, 9171)
    await link_bot(client, 9171)

    async def failing_send(chat_id, text, **kwargs):
        raise error

    fake_bot.send_message = failing_send

    assert (await send(client, a, "alice9171"))["status"] == "sent"
    assert len((await requests_of(client, b))["incoming"]) == 1

    request_id = (await requests_of(client, a))["outgoing"][0]["request_id"]
    await client.delete(f"/friends/requests/{request_id}", headers=a)
    original = type(fake_bot).send_message.__get__(fake_bot)
    fake_bot.send_message = original
    await send(client, a, "alice9171")
    assert len(fake_bot.sent) == 1


async def test_cap_holds_when_another_request_lands_after_the_count(client, monkeypatch):
    [(a, a_id), _newcomer, *others] = await make_users(client, 9180, 9300, *range(9190, 9190 + 50))
    async with client.session_factory() as session:
        for _, other_id in others[:49]:
            session.add(FriendRequestRow(from_user_id=a_id, to_user_id=other_id))
        await session.commit()

    async def last_slot_taken_meanwhile():
        async with client.session_factory() as session:
            session.add(FriendRequestRow(from_user_id=a_id, to_user_id=others[49][1]))
            await session.commit()

    after_first_call(monkeypatch, "outgoing_count", last_slot_taken_meanwhile)
    response = await client.post("/friends/requests", json={"username": "alice9300"}, headers=a)

    assert response.status_code == 429, response.text
    async with client.session_factory() as session:
        query = select(FriendRequestRow).where(FriendRequestRow.from_user_id == a_id)
        pending = (await session.execute(query)).scalars().all()
    assert len(pending) == 50
