# 16: Profile tab and friends by invite link

## Goal
A Profile tab shows you, your friends and an invite link. Anyone who opens your link can add you as a friend with one tap.

## Scope
- In: Profile tab and page, friendships, a personal invite link, friend list, removing a friend, a friend's basic profile page, moving Admin into Settings on mobile.
- Out: @username search and requests (stage 17), shared habits and the summary (stage 18), inviting friends into rooms, block list.

## Design
- Migration `0006`: `users.friend_code` (nullable, unique, made on first use with `secrets.token_urlsafe`), and `friendships(id, user_low_id, user_high_id, created_at)` with `user_low_id < user_high_id` and a unique pair, so each friendship is one row.
- Endpoints, all signed in:
  - `GET /friends`: your friends (`id`, `first_name`, `username`, `photo_url`, `since`), newest first.
  - `GET /friends/invite`: your link `https://t.me/{bot}/habitflow?startapp=friend_{code}`, built the way room invite links are. `POST /friends/invite/rotate`: a new code; the old link stops working.
  - `GET /friends/invite/{code}`: the card for a link (`id`, `first_name`, `username`, `photo_url`, `is_self`, `already_friends`). Unknown code: 404.
  - `POST /friends/invite/{code}/accept`: makes the two users friends at once, since sharing the link was the owner's consent. Own code: 422. Already friends: no change, 200 (idempotent).
  - `GET /friends/{user_id}`: a friend's profile (`id`, `first_name`, `username`, `photo_url`, `friend_count`). Not a friend: 404, so the endpoint does not reveal who exists.
  - `DELETE /friends/{user_id}`: removes the friendship, silently. Stage 18 extends it to delete shares.
- Mini App: `plugins/telegram.client.ts` routes `start_param` `friend_<code>` to `/app/friends/join/[code]`, which shows the card with an **Add friend** button, or "you are already friends" or "this is your link".
- Tabs in `layouts/dashboard.vue`: Habits, Rooms, Profile, Settings. On mobile, Admin leaves the bottom bar and becomes an "Admin panel" row in Settings for the admin. The desktop sidebar keeps Admin.
- Profile page `/app/profile`: avatar, `first_name`, `@username`, friend count, an **Invite friend** button (opens Telegram's share sheet with the link; outside Telegram, copies it), a rotate action, and the friend list. Tapping a friend opens `/app/friends/[id]`. Removing is in that page's menu, with a confirm.
- Uses the stage 13 cache for the friend list and profile.

## Done check
Integration tests, red before the change: invite card, accept makes both users see each other in `GET /friends`, accepting twice keeps one friendship, own code is 422, rotate kills the old code, `GET /friends/{id}` is 404 for a non-friend, delete removes it for both. The e2e smoke reaches the Profile tab.

## Verification
- `bash scripts/check.sh` ends with `== GATE PASSED`.
- `/verify` with two test users: user A copies the link, user B opens `/app/friends/join/<code>`, taps Add friend, both Profile pages list the other. Mobile width: 4 tabs; Settings shows Admin panel for the admin.

## Deploy notes
Migration `0006`, applied on api start, so the deploy waits for approval.
