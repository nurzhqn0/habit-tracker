# HabitFlow: working rules for Claude

Web rebuild of Loop Habit Tracker (uHabits), shipped as a Telegram Mini App. Public repo (`nurzhqn0/habit-tracker`, branch `main`), GPL-3.0-or-later because the engine derives from `uhabits-core`.

- `backend/`: FastAPI, async SQLAlchemy, SQLite (WAL), Alembic. Layers `app/domain` (pure engine), `app/application`, `app/infrastructure`, `app/api`.
- Bot: aiogram worker with APScheduler, `app/workers/bot/`, a separate process sharing the SQLite file.
- `frontend/`: Nuxt 4, Vue 3, Nuxt UI v4, Pinia, custom SVG charts.
- Auth: Mini App `initData`, Telegram Login (popup, redirect fallback), JWT access plus rotating refresh tokens.
- Features: habits (yes/no and measurable), statistics, rooms with roles and leaderboard, reminders, Excel and Loop CSV export, CSV import, single admin by `ADMIN_USERNAME`.

## State
Live at `habitflow.devhouse.kz`. Stage board, backlog and history: `docs/stages/README.md`. Keep that board true; it is the record of what is done and what is next.

CI also runs dependency audits that the gate does not. They can turn red with no code change: fix guide and history in `docs/dependency-audits.md`.

## Commands
```
make migrate            # alembic upgrade head
make api                # FastAPI on :8000
make web                # Nuxt on :3000
make bot                # bot worker. Ask first: BOT_TOKEN in .env may be the live bot
make dev                # api + bot in Docker, Nuxt on the host. Ask first, same reason
make dev-up             # api only in Docker, no bot
bash scripts/check.sh   # the gate: path guard, ruff, pytest, nuxt build, Playwright
make audit              # pip-audit and npm audit, as in CI
cd backend && uv run pytest -q
cd backend && uv run python scripts/seed.py   # demo data
```
End-to-end driving and screenshots: the `verify` skill in `.claude/skills/verify/`. Frontend component work: read `.agents/skills/nuxt-ui/` first.

Design work: `/design-flow` walks brief, structure, tokens, tasks and build, `/design-review` checks the result. Output goes to `.design/<slug>/`, starting from `.design/habitflow/DESIGN_BRIEF.md`. The theme, Nuxt UI, the system fonts (CSP) and this file win over what those skills suggest. For screens that exist, skip the structure and token steps. Take review screenshots with the `verify` skill, not a Playwright MCP.

After building or changing anything a person can see, run the `screen-check` skill. It measures the screen and reads four lenses drawn from the Laws of UX: `law-choices`, `law-layout`, `law-touch` and `law-motivation`. It fixes what it proves and checks the fix again. Its findings never block a merge.

UI and UX bug reports go through the `design-panel` skill: one capture, then read-only reviewers from `.claude/agents/design-*.md` plus a Gemini seat. The `impeccable`, `bencium-*`, `accessibility-*` and `web-design-guidelines` skills are its reference material, and the same precedence holds. The `vercel-*` skills are for React and do not apply here.

Secrets live in `.env`, `frontend/.env` and the server's `.env`. All are git-ignored. Never print or commit them.

## When to ask
The user authorized agents (2026-12-03) to commit, push, open PRs, review, and merge to `main` without asking. Ask first only where a revert does not undo the harm:
- Anything that touches production: any VPS step, the live database, the live bot, BotFather settings, DNS, certificates.
- Anything that sends a message to real users, including `/broadcast` and running a local bot with the production token.
- Deleting data or backups, or a migration that drops or rewrites stored data.
- A change to engine scoring, streak or entry semantics. It breaks parity with uHabits and changes users' numbers.
- Spending money.
- GitHub repository settings: branch protection, environments, Actions secrets, visibility. Approving a waiting deployment is the user's alone.
- Any change to `.github/workflows/deploy.yml` or `scripts/deploy*.sh`. Other merges need no question although they now deploy: a risky change waits in `production-approval` for the user's approval, which agents never give.

Workflow steps 2 and 8 add two more stop points. Everywhere else, pick the reading the spec supports, write it and the reading you rejected in the PR body, and proceed. The user corrects in review.

## Scope of a change
- State assumptions. Build what the goal and its done check need, nothing speculative.
- Add no package, env var, endpoint, or flag that the spec or request does not name.
- If a simpler approach meets the goal, say so in the PR body and build the simpler one.
- If the request conflicts with a rule here, stop and ask.
- Match the surrounding style. Don't reformat or "improve" code next to your change.
- Every changed line traces to the goal. Bugs, dead code, or stale docs you notice elsewhere go in the PR body as follow-ups, and on the stage board if worth doing.
- Remove what your own change orphaned (imports, helpers, tests, fixtures). Pre-existing dead code stays.
- deslop and no-comments act only on lines this diff wrote.

## Workflow: one change, one PR
Model roles come from `~/.claude/rules/pstack-models.md`. Where `AGENTS.md` or `README.md` disagrees, this file wins.

1. **Pick.** Work the user asked for, else the lowest-numbered `ready` stage. Branch from an up-to-date `main`: `s<NN>-<slug>` for a stage, `fix/<slug>` or `feat/<slug>` otherwise.
2. **Spec.** Stage work has a spec in `docs/stages/` (see `TEMPLATE.md`). No falsifiable done check: **spec-interview** first. An `idea` row is not permission to build. Features and fixes with a cheap test path: **tdd**, failing test first. A refactor keeps the same tests green before and after.
3. **Build.** Main session delegates to `nrzhn-stack:poteto-agent` (role line `feature, refactoring` or `bug-fix`). The brief names the goal and the check that proves it done. Subagents don't commit. For a change a person can see, the main session then runs `screen-check`.
4. **Clean.** `/nrzhn-stack:deslop`, then **no-comments**.
5. **Gate.** On the cleaned tree, `bash scripts/check.sh` ends with `== GATE PASSED`. A run with `CHECK_ALLOW_SKIP=1` never counts. Then the main session runs the spec's Verification itself, and `/verify` for any change a user can see (not for docs or tests only). A fix after review reruns steps 4 and 5.
6. **Commit.** `type(scope): message`, matching `git log`. Stage explicit paths, never `git add -A` or `-f`. Run `sh scripts/check_paths.sh` after staging and again after committing, before any push. Never add Claude as a co-author.
7. **PR.** `git push -u origin <branch>`, then `gh pr create --base main`. The title is the squash commit subject. Body follows `.github/pull_request_template.md`. The PR updates the stage board row.
8. **Review.** **interrogate** (read-only reviewers) on the PR diff. Contested design: **arena**. Judge each finding on its merits. At most 2 fix rounds, then stop and ask the user.
9. **Merge.** Review has no open real findings, the gate is green on the final commit, and CI is green: `gh pr merge --squash --delete-branch`, then pull `main`. If an audit step is red on `main`, fix that first, in its own PR.
10. **Report.** What merged, the gate output, assumptions, follow-ups, anything skipped, and the deploy commands if the change needs them.

Never: push to `main` directly, force-push, skip hooks, merge on a failing check, weaken, skip or delete a check or test to make it pass, run `git clean -x` or anything else that deletes ignored files (`.env`, local databases).

## Rules
- **Engine**: `app/domain/` is pure, no IO and no framework imports. It is a line-by-line port of `uhabits-core`. Tests in `backend/app/tests/unit/domain/` hold parity at 1e-6; never edit an expected value to make them pass.
- **Derived data**: scores, streaks and auto entries are computed, never stored.
- **Entry values**: `UNKNOWN=-1, NO=0, YES_AUTO=1, YES_MANUAL=2, SKIP=3`. Numeric values are stored times 1000.
- **Dates**: "today" comes from the user's timezone preference, never the server's date. Weeks run Monday to Sunday.
- **Schema**: a change is a new file in `backend/alembic/versions/`. Never edit an applied one. `0001` creates tables from current metadata, so later revisions check with `sa.inspect` before adding or dropping. Production migrates on api start.
- **Authorization**: the backend enforces it. Frontend gating (admin nav, room roles) is cosmetic. `ADMIN_USERNAME` empty means admin is disabled. Exception: the bot's `/broadcast` has a hardcoded username in `workers/bot/handlers.py`.
- **Bot from the API**: read it as `getattr(request.app.state, "bot", None)`. Test fixtures skip the lifespan.
- **Production guard**: `app/main.py` refuses a weak `JWT_SECRET` or `TEST_MODE` in production. Keep it.
- **Tests**: no network calls. Integration tests use in-memory SQLite and the Telegram fakes in `app/tests/integration/conftest.py`. A UI change that moves what `frontend/e2e/smoke.spec.ts` drives updates the test in the same PR.
- **Telegram framing**: the app runs inside Telegram's iframe and in-app browser. A CSP or header change updates `nginx/*.example` and is listed under deploy steps.
- **Public repo**: no secrets, certificates, databases, backups, server addresses or key file names. `scripts/check_paths.sh` guards the paths.

## Deploy
The user's VPS, Docker Compose. Runbook `DEPLOY.md`.
- Merging to `main` **deploys**. Once CI passes, `.github/workflows/deploy.yml` has the server back up the database, build, start and health-check that commit. A failure rolls back, except when the change includes a migration.
- A change `scripts/deploy_risk.sh` calls risky waits in `production-approval`. Only the user approves it. A waiting deploy holds back later ones.
- The server runs its own installed copy of `scripts/deploy.sh`. A change to it does nothing until the user reinstalls it (`DEPLOY.md` step 9a).
- The user runs every VPS step. Give the commands, don't run them on the server. Manual update: `DEPLOY.md` step 9.
- `nginx/nginx.conf` and `nginx/certs/` are server-local. A template change must be copied over by hand.
- The compose nginx also serves other projects on `habit-tracker_default`. `docker compose down` takes them offline too. Never rename the `nginx`, `api`, `frontend`, `bot` services without checking, and no other project on that network may use those names (it hijacks traffic).
- New env vars go in `.env.example`, both compose files, and the deploy steps in your report. `GIT_SHA` is the exception: set per build, so a value in `.env` would be stale.
