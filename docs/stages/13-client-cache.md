# 13: Client cache, no spinner on revisit

## Goal
Going back to a page you already opened shows its last data at once and refreshes it quietly, instead of a blank spinner. Today only the own-habits list does this.

## Scope
- In: `frontend/app` pages, stores, composables and the dashboard layout. Every route in the audit table below.
- Out: persisting data across reloads (memory only, user decision 2026-12-05), backend changes (stages 14 and 15), the token storage question (row 09).

## Design
- Stale-while-revalidate, in memory. One small shared mechanism keyed by request (for example a composable over a Pinia store, or `useAsyncData` with `getCachedData`; the builder picks one and uses it everywhere). On mount: if the key has data, render it with no spinner and refetch in the background, then swap. Without data: today's loading state.
- The cache is cleared on logout and whenever the signed-in user changes, so one account never sees another's data.
- The user's own edits (toggle, rename, reorder, settings) update the cached data at once. They do not wait for a refetch.
- Routes, from the audit of 2026-12-05: `/app/habits/[id]`, `/app/rooms`, `/app/rooms/[id]` and its Leaderboard and Feed tabs, `/app/rooms/[id]/members/[userId]` and its habit page, `/app/admin` with its Users and Rooms tabs, `/app/admin/users/[userId]` and its habit page, `/app/admin/rooms/[roomId]`, `/app/settings`.
- `stores/room.ts` stops clearing `habits` and `members` on `load()` when the same room is opened again.
- `/me/preferences` is loaded once and shared (today 5 places fetch it). `/me` likewise.
- Room open makes one room-habits request, not two (`store.load` and `HabitsTab` both fetch today). The member page reuses `roomStore.members`.
- Requests that do not depend on each other run in parallel (`Promise.all`): preferences with the overview, the room with its habits and members, the habit with its stats.

## Done check
A Playwright test in `frontend/e2e/`, red before the change: for admin, a room, a habit detail page and settings, open the page, navigate away, come back, and assert that the page content is visible and no loading indicator is shown on the return.

## Verification
- `bash scripts/check.sh` ends with `== GATE PASSED`.
- Count the API requests for one room open in the Playwright network log, before and after. Report both numbers.
- `/verify`: open admin, go to Habits, go back to admin. The user list is there at once.

## Deploy notes
None. Frontend only, a safe path.
