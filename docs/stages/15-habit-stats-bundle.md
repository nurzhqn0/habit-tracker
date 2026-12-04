# 15: One stats request for a habit page

## Goal
A habit page opens with one stats request instead of nine, and a toggle refreshes only that habit's numbers, so the page feels instant.

## Scope
- In: `backend/app/api/routers/stats.py`, its use case and schemas, the three habit detail pages (own, room member, admin), their stores or composables.
- Out: engine math (`app/domain/`), chart components beyond their data source.

## Design
- `GET /habits/{id}/stats/all` (and the same under the room-member and admin routes that serve those pages today) returns one object with the fields the nine endpoints return now: overview, scores, history, bar, weekdays, frequency, streaks, target, notes. It loads the habit, its entries and the owner's preferences once and computes everything from that one `_context`.
- Query parameters the separate endpoints take today (bucket sizes, ranges) become parameters of the bundle with the same defaults.
- The nine endpoints are removed once no page calls them (migrate callers, then delete).
- After a toggle or value edit, the page refetches the bundle once (one request, not ten), and updates the entry in place at once.

## Done check
An integration test, red before the change: the bundle's fields equal what the nine old endpoints return for the same seeded habit. Then the old endpoints are deleted and their tests move onto the bundle. A Playwright check counts one stats request on opening a habit page.

## Verification
- `bash scripts/check.sh` ends with `== GATE PASSED`.
- Requests on opening one habit page, before and after.
- `/verify`: open a habit, every chart shows; toggle a day, the score and streak update.

## Deploy notes
None. The frontend and backend ship together in one deploy, so no old client calls a removed endpoint for long. A Mini App left open during the deploy shows an error on its next habit page until reloaded.
