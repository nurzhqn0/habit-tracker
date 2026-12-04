# 12: Room habit order and sort

## Goal
A room's habits keep a stable order. Owners and admins drag them into the order everyone sees, and every member can sort their own view the way the own-habits page does.

## Scope
- In: `room_habits.position` column and migration, a reorder endpoint, `ORDER BY` in `RoomRepo.room_habits`, a sort dropdown and admin drag in `components/rooms/HabitsTab.vue`, the room store and API client.
- Out: a per-member private order (rejected by the user on 2026-12-05: the room is shared content), saving the sort choice across reloads.

## Design
- Migration `0005`: add `room_habits.position INTEGER NOT NULL DEFAULT 0`, guarded with `sa.inspect` like the earlier revisions. Backfill each room's habits in creation order (`id`), 0-based. A new room habit gets `max(position) + 1` within its room.
- `RoomRepo.room_habits` orders by `position, id`.
- `PUT /rooms/{id}/habits/positions` with `{ordered_ids: [...]}`, owner or admin only (`_require_admin`). The ids must be exactly the room's full set of habits, otherwise a validation error, as `reorder_habits` does for own habits. Writes `position = index`.
- Sort for the viewer, same as the own-habits page: `manual` (the shared order), `name`, `color`, `strength` (the viewer's own score, which the overview already returns), `today` (the viewer's own entry today). Sorting may run on the client because the overview already returns everything it needs. The choice lives in the room store, in memory only.
- Drag uses `vuedraggable` with a handle, as `pages/app/index.vue` does. It is shown only when the sort is `manual` and the viewer is owner or admin. A drop reorders optimistically, then calls the endpoint, and on failure restores the previous order.

## Done check
Backend integration tests, red before the change:
- `GET /rooms/{id}/habits` returns habits in creation order, and in the new order after an admin `PUT .../positions`.
- A plain member gets 403 from `PUT .../positions`. A list that is not exactly the room's set gets 422.
- A habit created after a reorder comes last.
- The migration upgrades a database that already has room habits and leaves them in id order.

## Verification
- `bash scripts/check.sh` ends with `== GATE PASSED`.
- `/verify`: as a room admin, open a room, drag a habit, reload, the order holds. Switch the sort to name, the list reorders and the drag handle hides. As a plain member, no drag handle, the sort dropdown works.

## Deploy notes
Migration `0005`, applied on api start. `backend/alembic/` is a risky path, so the deploy waits for the user's approval in `production-approval`, and later deploys queue behind it.
