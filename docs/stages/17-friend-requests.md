# 17: Friend requests by @username

## Goal
You can send a friend request to someone already on HabitFlow by their exact @username. They get a bot message and a badge, and accept or decline.

## Scope
- In: requests, search by exact username, accept, decline, cancel, the bot message, the Profile badge, spam limits.
- Out: prefix or fuzzy search (rejected: it lets anyone browse users), block list.

## Design
- Migration `0007`: `friend_requests(id, from_user_id, to_user_id, created_at)` unique on the pair, and `friend_request_notices(from_user_id, to_user_id, last_sent_at)` unique on the pair. Notices survive a decline, so a declined sender cannot re-ping at once.
- `POST /friends/requests {username}`: case-insensitive exact match through `UserRepo.find_by_username`. Returns a status, like the room invite does: `sent`, `not_registered`, `self`, `already_friends`, `already_sent`, `accepted` (the other user had already asked you, so you become friends now). More than 50 pending outgoing: 429.
- `GET /friends/requests`: `incoming` and `outgoing`, each with the other user's `id`, `first_name`, `username`, `photo_url`, `created_at`.
- `POST /friends/requests/{id}/accept` (recipient only): friendship made, request deleted. `POST /friends/requests/{id}/decline` (recipient only): request deleted, sender not told. `DELETE /friends/requests/{id}` (sender only): cancels. Anyone else: 404.
- Bot message: when a request is created and the recipient has `bot_linked`, send "{first_name} (@username) wants to be friends on HabitFlow" with an **Open** button to `startapp=friends`, unless a notice for that pair was sent in the last 24 hours. Use `getattr(request.app.state, "bot", None)`; a send failure does not fail the request.
- `start_param` `friends` opens `/app/profile`.
- Profile page: a search field (enter an @username, see the result status as a toast), an Incoming section with Accept and Decline, an Outgoing section with Cancel.
- Badge: the Profile tab shows the incoming count when it is above 0, in the bottom bar and the sidebar. It loads with the app and refreshes when Profile opens.

## Done check
Integration tests, red before the change: each status of `POST /friends/requests`, exact match only (`ali` does not find `alice`), accept and decline and cancel with their 404s, the 51st pending request is 429, a request in the other direction auto-accepts, the bot fake records one message for two requests within 24 hours (request, cancel, request) and none for a user without `bot_linked`.

## Verification
- `bash scripts/check.sh` ends with `== GATE PASSED`.
- `/verify` with two test users: A requests B by username, B sees the badge and the incoming request, accepts, both list each other.

## Deploy notes
Migration `0007`, so the deploy waits for approval. Messages go only to the user someone asked, after that person's own action; it is not a broadcast.
