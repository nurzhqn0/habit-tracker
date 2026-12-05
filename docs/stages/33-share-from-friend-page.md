# 33: Choose what to share from a friend's page

## Goal
On a friend's page you pick which of your habits that friend can see, one switch per habit, saved as you flip it.

## Scope
- In: a "You share with {name}" card on `/app/friends/[id]`, endpoints to list and toggle per-friend shares.
- Out: changing the All friends switch from this card (it stays on the habit edit screen), sharing room habits, any change to the visibility rule from stage 18.

## Design
- No migration. Uses `habit_shares` and `habits.share_all_friends` from stage 18.
- `GET /friends/{user_id}/shares` returns every habit the caller owns, in manual order (`position`, `id`): `[{habit_id, name, color, shared, all_friends}]`. `shared` is true when a `habit_shares` row for that friend exists. `all_friends` is the habit's `share_all_friends`.
- `PUT /friends/{user_id}/shares/{habit_id}` shares the habit with that friend. `DELETE /friends/{user_id}/shares/{habit_id}` stops sharing it. Both return 204 and are idempotent: a repeat changes nothing and still returns 204. The insert writes the row only while the pair are friends, in one statement joined on `friendships`, as `HabitShareRepo.replace` does, and ignores a duplicate.
- All three answer 404 when the two users are not friends, and `PUT`/`DELETE` answer 404 for a habit the caller does not own.
- Friend page card, under the friend's shared habits: header "You share with {first_name}", one row per own habit with its color dot, name, and a switch labelled with the habit name. Flipping it calls `PUT` or `DELETE` at once. On failure the switch flips back and a toast says "Could not update sharing". A habit with All friends on shows its switch on and disabled, captioned "All friends". With no habits the card says "You have no habits yet".
- The habit edit screen loads `/habits/{id}/sharing` fresh each time it opens, so it needs no cache change.

## Done check
Integration tests in `backend/app/tests/integration/test_friend_shares.py`, red before the change:
- `GET /friends/{b}/shares` lists A's habits in manual order with `shared` false, and `all_friends` reflecting the habit.
- After A's `PUT /friends/{b}/shares/{h}`, B's `GET /friends/{a}` shows habit `h`, and A's list shows `shared` true. A second `PUT` returns 204 and leaves one row.
- After `DELETE`, B no longer sees `h`. A second `DELETE` returns 204.
- A non-friend gets 404 from all three. `PUT` on another user's habit gets 404.

A Playwright test with mocked API: flipping a switch on the friend page sends `PUT` to `/friends/{id}/shares/{habit_id}`. A failed request flips it back.

## Verification
- `bash scripts/check.sh` ends with `== GATE PASSED`.
- `/verify` with two friends A and B: A opens B's page, turns on one habit, B's view of A shows that habit. A turns it off, B's view shows none.

## Deploy notes
None.
