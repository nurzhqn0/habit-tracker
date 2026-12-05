# 20: Full stats page for a friend's shared habit

## Goal
Tapping a habit a friend shares with you opens the same analytics you see for your own habit, read-only.

## Scope
- In: a read-only habit stats page at `/app/friends/[id]/habits/[habitId]`, tap-through from the friend page's shared habit rows, two read endpoints.
- Out: entry notes (the owner's journal stays private), editing or checking in, room habits, reactions or comments.

## Design
- New router `backend/app/api/routers/friend_habits.py`, prefix `/friends/{user_id}/habits/{habit_id}`:
  - `GET ""` returns the owner's habit as `HabitOut`, with `reminder_hour` and `reminder_min` null.
  - `GET "/stats/all"` returns the same bundle as `/habits/{id}/stats/all` with the same query parameters, computed for the owner (owner's timezone and first weekday), with `notes` an empty list.
- Both answer 404 unless the caller and `user_id` are friends and the habit belongs to `user_id` and is visible to the caller by the stage 18 rule (`share_all_friends`, or a `habit_shares` row for the caller). The check loads the owner's `HabitRow` first, so the stats use case never reaches its room-habit fallback.
- Frontend:
  - `pages/app/friends/[id].vue` moves to `pages/app/friends/[id]/index.vue`, so Nuxt can nest the new page beside it.
  - Shared habit rows on the friend page link to the new page.
  - The new page uses `useHabitStats("/friends/{id}/habits/{habitId}")`, has a back button to the friend page, and on a failed load shows a toast and returns there.
  - The read-only stats body (badges, overview, score, history, bars, best days, frequency, target, best streaks, notes, description) is today copied in the room member and admin habit pages. It moves into `components/habit/HabitStatsReadonly.vue`, and all three pages use it. Notes render only when the list is non-empty, so the friend page shows none.

## Done check
Integration tests in `backend/app/tests/integration/test_friend_habit_stats.py`, red before the change:
- A friend with the habit shared gets 200 from both endpoints. The bundle's `overview.streak` and `history.today` follow the owner's timezone, and `notes` is empty though the owner has notes.
- With the habit not shared, after the friendship is removed, or for a stranger: 404 from both.
- A habit id that belongs to someone else, or a room habit id, gets 404 even when the owner shares other habits.
- `reminder_hour` is null in the habit response.

A Playwright test with mocked API: tapping a shared habit row on the friend page opens the friend habit page, which shows the overview and no notes card.

## Verification
- `bash scripts/check.sh` ends with `== GATE PASSED`.
- `/verify` with two friends: A shares a habit with B, B taps it on A's page and sees the score, history and streak cards, with no edit or check-in controls. The room member habit page still renders.

## Deploy notes
None.
