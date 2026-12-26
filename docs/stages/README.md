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
| 06 | Logged-out `/app` still shows the toolbar and `New habit` button | done | |
| 07 | `routers/avatars.py` reads `app.state.bot` directly; use `getattr` as `rooms.py` does | idea | |
| 08 | Prettier: about 40 frontend files are unformatted, no format check in the gate | idea | |
| 09 | Security notes from 2026-07-06: CSV formula injection, per-process replay guard, CSP `unsafe-inline`; access and refresh tokens in localStorage and JS-readable cookies | idea | |
| 10 | `/broadcast` is gated on a hardcoded username, not `ADMIN_USERNAME` | idea | |
| 11 | `routers/rooms.py` defaults `to_date` to the server date, not the user's today | done | |
| 12 | Room habit order: admins drag a shared order, members sort their view | done | [12-room-habit-order.md](12-room-habit-order.md) |
| 13 | Client cache: no spinner when returning to a page | done | [13-client-cache.md](13-client-cache.md) |
| 14 | Batch room queries (leaderboard, room and member overview N+1) | done | [14-room-query-batching.md](14-room-query-batching.md) |
| 15 | One stats request for a habit page | done | [15-habit-stats-bundle.md](15-habit-stats-bundle.md) |
| 16 | Profile tab and friends by invite link | done | [16-friends-profile.md](16-friends-profile.md) |
| 17 | Friend requests by @username | done | [17-friend-requests.md](17-friend-requests.md) |
| 18 | Share habits with friends | done | [18-shared-habits.md](18-shared-habits.md) |
| 19 | Invite a friend into a room from the friend list | idea | |
| 20 | Full stats page for a friend's shared habit | done | [20-friend-habit-stats.md](20-friend-habit-stats.md) |
| 21 | Friend block list | idea | |
| 22 | `GET /avatars/{user_id}` needs no login: anyone can fetch any user's photo by id | idea | |
| 23 | `room_notifications` preference is stored but nothing reads it | idea | |
| 24 | `/habits/{id}/stats` falls back to a room habit with the same id without checking room membership | done | |
| 25 | Frontend "today" uses the device clock, not the timezone preference (room grid, room "today" sort) | idea | |
| 26 | Room "by name" sort (`localeCompare`) orders Cyrillic and Kazakh letters differently from the own-habits sort (`lower()`) | idea | |
| 27 | Hydration mismatch warning on every page, login included | idea | |
| 28 | Backend: `ruff format --check` fails on about 40 files, no format check in the gate | idea | |
| 29 | Stats bundle computes streaks and the measurable grouped sum twice per request | idea | |
| 30 | Habit page Delete is clickable before the habit loads; join links opened while logged out lose their code | idea | |
| 31 | `record_entry_activity` writes a room activity event for a linked habit without checking the user is still a room member | idea | |
| 32 | Room admin member view (`/rooms/{r}/members/{m}/habits/{id}` and its `/stats/all`) returns the member's private personal habit when its id equals a room habit id in that room: `get_owned` runs before the room lookup | done | |
| 33 | Choose what to share from a friend's page | done | [33-share-from-friend-page.md](33-share-from-friend-page.md) |
| 34 | A user without a Telegram photo shows a broken image after a server-rendered load: `GET /avatars/{id}` 404s before hydration, so UAvatar misses the error event | done | |
| 35 | A skipped day (value 3) on a measurable habit shows as 0.003 in the grid | idea | |
| 36 | Faint text left out of the contrast check in `screens.spec.ts`: empty or below-target number cells and history day cells (about 2.5:1), and the yellow confirm buttons (rotate link, transfer ownership) that the spec does not open | done | |
| 37 | A token refresh from an open tab that answers after a logout signs the person back in, switches the browser to the previous person, or wipes a new sign-in; one that answers after its page was left is lost, which signs the person out later | done | |
| 38 | Logout revokes only the token it is sent, so an older one of the same sign-in still works for 60 seconds, or 30 days after two tabs refresh at once. Finding 4 there | idea | |
| 39 | A lost refresh answer signs the user out when the retry comes more than 60 seconds later. Finding 5 there | idea | |
| 40 | An expired access token plus a failed refresh (network, 429, 5xx) shows the signed-out page although the tokens are kept: `apiFetch` rethrows the first 401 and `restore` treats it as final. Finding 6 there | idea | |
| 41 | The three logout races of stage 37 remain for a page that the server is rendering: refresh only in the browser. No screen calls `logout()` today, but two of the races do not need it: a Mini App sign-in over an existing session can bring the previous person back, and a page load with a dead token can wipe a new sign-in. Findings 1 to 3 in `.claude/skills/verify-session` | idea | |
| 42 | Phone habit grid shows two and a half days at 375px, names take 224 of 343px. At 390px it shows exactly three, so nothing hints that "Week" has four more. The owner chooses: more days or longer names. Could 1 in `.design/habitflow/DESIGN_REVIEW.md` | idea | |
| 43 | Touch targets below 44px: most buttons are 32px, room row menus and weekday toggles 24px, and the toast's Close button is 20px, below the 24px of WCAG AA. Could 2 there | idea | |
| 44 | Pinch zoom is off (`maximum-scale=1` in `nuxt.config.ts`, a deploy that waits for approval). Could 3 there | idea | |
| 45 | Frequency chart starts on Sunday whatever the first-day setting says. Could 4 there | idea | |
| 46 | Toasts cover the bottom bar on phones, and the habit figures leave one alone on a third row. Could 5 and 6 there | idea | |
| 47 | Readability left over from the screen audit: solid buttons fall to 3.5 to 4.2:1 while hovered in light mode (Nuxt UI's default), brown and dark grey checkmarks are faint in dark mode, and the audit does not open the delete, room settings and link dialogs, menus or toasts | idea | |
| 48 | Delete room moved from a red icon in the room header into the Room settings dialog | done | [48-delete-room-in-settings.md](48-delete-room-in-settings.md) |
| 49 | The cross of a day with no entry is 1.39:1 in light mode and differs from "not done" (2.5:1) only in faintness. The owner chooses: darker crosses as in uHabits, or the "-" that number cells use. Same review | idea | |
| 50 | A switch that is off is 1.21:1 against its card in light mode and 1.76:1 in dark, under the 3:1 of WCAG 1.4.11. Nuxt UI's default. Same review | idea | |
| 51 | Habit cards: a second look for the Habits page, with a first-time chooser | done | [51-habit-cards.md](51-habit-cards.md) |
| 52 | The habit page handles quick, failed and lost edits as the Habits page does | done | [52-exact-taps.md](52-exact-taps.md) |
| 53 | `cache-races.spec.ts` "previous session" waits a fixed 500 ms and can fail on a loaded machine | idea | |
| 54 | A tap shows the state the server will save, with Skip days and Question marks on, on the Habits page, in rooms and on the habit page | done | [52-exact-taps.md](52-exact-taps.md) |
| 55 | Create habit saves what the person did not mean: a target typed as `1,5` becomes 15 and `1.3` becomes 1.5, an emptied target and a reminder with every day off are accepted. Create stays grey without saying that the target is missing, and a tap outside the dialog drops what was typed. Found by `screen-check` | idea | |
| 56 | When their data fails to load, Rooms says "No rooms yet" and Profile says "0 friends" and "No friends yet", with no error and no retry. Profile also says "0 friends" while loading. Settings stays blank. The Habits page does this right. Found by `screen-check` | idea | |
| 57 | Deleting a habit shows nothing while the server works, and nothing at all when it fails: `onDelete` in `pages/app/habits/[id].vue` has no `catch`. Found by `screen-check` | idea | |
| 58 | The account stays on UTC until the person opens Settings, the only page that copies the time zone of the device. After local midnight the habit page then shows yesterday as today and its history cannot mark the new day, while the Habits page already can. Reminders, scores and streaks use the same time zone | idea | |
| 59 | A habit linked to a room: mark it on the Habits page and open the room before the save is answered, and the room keeps showing the old day until it is loaded again. Rooms also handle quick, failed and late edits less well than the Habits page | idea | |

Order set by the user on 2026-12-03: 01, 02, then safety and ops, new features, bugs and polish, code quality.

Stages 12 to 18 were defined with the user on 2026-12-05, who asked for all of them to be built in that order.

## Shipped before stages existed

| When (2026) | What |
| --- | --- |
| July 6 | Rebuild of uHabits as a web app: engine port, FastAPI, Nuxt, bot, rooms, e2e smoke |
| July 7 to 8 | Excel reports, redirect login, room settings, archive feature removed |
| July 9 | Telegram Mini App, admin dashboard, Docker dev stack |
| August 28 | Automatic in-room habit tracking, Monday to Sunday weeks, `/broadcast` |
| October 8 | Telegram Web iframe auth fallback, local `telegram-web-app.js` |
