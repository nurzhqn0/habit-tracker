# 14: Batch room queries

## Goal
The leaderboard, room habits and member overview answer in a fixed number of queries, not one or two per member and linked habit, so big rooms stay fast.

## Scope
- In: `backend/app/application/use_cases/rooms.py` (leaderboard, `get_room_habits_overview`, `member_overview`), the repository methods they need.
- Out: response shapes (unchanged), engine math, the habit stats endpoints (stage 15).

## Design
- Load in bulk: all linked personal habits for the room's links in one query, all their entries in one query grouped by habit, all members' preferences in one query. Then compute in memory as today.
- New repository methods take lists of ids and return dicts keyed by id. A linked habit that no longer exists or no longer belongs to the user is skipped, as `NotFoundError` does today.
- Each member's "today" still comes from that member's own timezone.

## Done check
An integration test, red before the change, that counts SQL statements (a SQLAlchemy `before_cursor_execute` listener) for the leaderboard and the room habits overview in a room with 5 members and 3 linked habits each, and asserts the count does not grow when members are added (compare 5 against 10 members). Existing room tests stay green with the same responses.

## Verification
- `bash scripts/check.sh` ends with `== GATE PASSED`.
- Report the statement counts before and after.

## Deploy notes
None. `use_cases/` is not a risky path. A change under `backend/app/infrastructure/` is, so new repository methods there make the deploy wait for approval.
