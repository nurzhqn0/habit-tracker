# Stages

One stage, one PR. A stage is a file `NN-<slug>.md` made from `TEMPLATE.md`, with a done check a command can falsify. Numbers are never reused.

Status values: `idea` (no spec yet), `ready` (spec complete, an agent may build it), `building`, `done`, `dropped`. The PR that builds a stage updates its row.

## Board

| Stage | Title | Status | Spec |
| --- | --- | --- | --- |
| 01 | Green CI: clear `pip-audit` and `npm audit` findings | done | [01-green-ci-audit.md](01-green-ci-audit.md) |
| 02 | Auto-deploy on merge, with approval for risky changes | done | [02-auto-deploy.md](02-auto-deploy.md) |
| 03 | Off-server database backups (today only on-server snapshots) | idea | |
| 04 | TLS certificate auto-renewal for every project on the shared nginx | done | [04-cert-renewal.md](04-cert-renewal.md) |
| 05 | Reconcile `DEPLOY.md` with the real server layout and domain | idea | |
| 06 | Logged-out `/app` still shows the toolbar and `New habit` button | idea | |
| 07 | `routers/avatars.py` reads `app.state.bot` directly; use `getattr` as `rooms.py` does | idea | |
| 08 | Prettier: about 40 frontend files are unformatted, no format check in the gate | idea | |
| 09 | Security notes from 2026-07-06: CSV formula injection, per-process replay guard, CSP `unsafe-inline` | idea | |
| 10 | `/broadcast` is gated on a hardcoded username, not `ADMIN_USERNAME` | idea | |
| 11 | `routers/rooms.py` defaults `to_date` to the server date, not the user's today | idea | |

Order set by the user on 2026-12-03: 01, 02, then safety and ops, new features, bugs and polish, code quality.

## Shipped before stages existed

| When (2026) | What |
| --- | --- |
| July 6 | Rebuild of uHabits as a web app: engine port, FastAPI, Nuxt, bot, rooms, e2e smoke |
| July 7 to 8 | Excel reports, redirect login, room settings, archive feature removed |
| July 9 | Telegram Mini App, admin dashboard, Docker dev stack |
| August 28 | Automatic in-room habit tracking, Monday to Sunday weeks, `/broadcast` |
| October 8 | Telegram Web iframe auth fallback, local `telegram-web-app.js` |
