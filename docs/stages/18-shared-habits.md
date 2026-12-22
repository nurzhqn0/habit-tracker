# 18: Share habits with friends

## Goal
You choose which habits each friend can see. A friend's profile shows a summary and the habits they share with you.

## Scope
- In: a share setting per habit, a friend's summary and shared habit rows on `/app/friends/[id]`.
- Out: a full stats page for a friend's habit, sharing room habits, reactions or comments.

## Design
- Migration `0008`: `habits.share_all_friends BOOLEAN NOT NULL DEFAULT false` and `habit_shares(habit_id, user_id)` unique on the pair, with `user_id` the friend allowed to see it.
- A viewer sees a habit when the owner and the viewer are friends and (`share_all_friends` or a `habit_shares` row for the viewer exists). With All friends on, friends added later see it, and so does a friend who is removed and added again.
- `GET /habits/{id}/sharing` and `PUT /habits/{id}/sharing {all_friends, friend_ids}` (owner only). `friend_ids` must all be current friends, otherwise 422. Nothing is shared by default.
- Removing a friend (`DELETE /friends/{user_id}`) deletes `habit_shares` rows in both directions. Creating a friendship also clears any `habit_shares` rows between the pair, so a re-added friend starts with nothing ticked (All friends stays). The share insert only writes rows for current friends, in one statement joined on `friendships`, and `GET /habits/{id}/sharing` lists current friends only, so a concurrent unfriend cannot leave a share behind.
- `GET /friends/{user_id}` adds:
  - `summary`: `habits` (the count shared with you), `best_streak` (the highest current streak among them), `today_percent` (the share of them done today in the owner's timezone).
  - `shared_habits`: `id`, `name`, `color`, `score`, `streak`, `last7` (the last 7 days' entry values, owner's timezone), `last7_done` (per day, done by the same rule as `today_percent`, so the client never reads the stored value), `last7_skipped` (per day, true only for a skip on a yes/no habit), in the owner's manual order.
  - Nothing shared: `summary` is null and `shared_habits` is empty, so nothing hints at private habits.
- Values come from the existing `habit_math` helpers; no engine change.
- Habit edit screen: a "Share with" section, an All friends switch (named "All friends") and a checklist of friends, each box named for its friend (hidden while the switch is on).
- Friend page: name, avatar, friend count, the summary, the shared habits as read-only rows (no toggles, no tap-through).

## Done check
Integration tests, red before the change: a habit is invisible until shared, visible to the ticked friend only, visible to all friends with the switch (including a friend added after), `friend_ids` with a non-friend is 422, removing a friend deletes shares both ways, the summary counts only habits shared with the viewer and is null with none, `last7` and `today_percent` use the owner's timezone.

## Verification
- `bash scripts/check.sh` ends with `== GATE PASSED`.
- `/verify` with two friends: A shares one of two habits with B, B's view of A shows one habit and a summary of one; A turns on All friends for the other, B sees two.

## Deploy notes
Migration `0008`, so the deploy waits for approval.
