# 02: Auto-deploy on merge

## Goal
A merge to `main` reaches production without manual server steps. Risky changes wait for one approval click in GitHub.

## Scope
- In: `.github/workflows/deploy.yml`, `scripts/deploy.sh`, `scripts/deploy_risk.sh` and its test, the Deploy section of `CLAUDE.md` and `DEPLOY.md`.
- Out: image registry, staging server, blue-green, changes to other apps on the server.

## Design
- Trigger: the `CI` workflow succeeds on `main`. One deploy at a time (`concurrency`, no cancel).
- Risk: `scripts/deploy_risk.sh <deployed-sha> <new-sha>` prints `risky` or `safe`. It compares with the commit now running on the server, not the previous commit, so a waiting risky change cannot ride out with a later safe one. An unknown deployed commit is `risky`.
- Risky paths: `backend/alembic/`, `backend/app/infrastructure/security/`, `backend/app/infrastructure/telegram/`, `backend/app/api/routers/auth.py`, `backend/app/api/deps.py`, `backend/app/application/use_cases/auth.py`, `backend/app/config.py`, `backend/app/workers/bot/`, `nginx/`, `docker-compose.yml`, both `Dockerfile`s, `scripts/deploy*.sh`, `.github/workflows/`.
- GitHub environments: `production` (no reviewer) and `production-approval` (user is required reviewer). The job picks one from the risk result. Secrets: `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS`.
- Server: `/var/www/habit-tracker`, user `ubuntu`. A new deploy-only key, locked in `authorized_keys` with `restrict,command="..."` to the deploy script.
- `scripts/deploy.sh <sha>`: `make backup`, remember the current commit, fast-forward to `<sha>`, `docker compose build`, `docker compose up -d`, then poll `https://habitflow.devhouse.kz/health` several times (every body must be `{"status":"ok"}`).
- Failure: check out the remembered commit, rebuild, up, and fail the run. If the change had a migration, do not touch the database; fail loudly and the user decides about restoring the backup.
- Never `docker compose down`: the nginx container serves other apps.

## Known limit
The approval rule lives in a workflow file that agents can edit. `.github/workflows/` is itself risky, but a workflow edit takes effect in the run it triggers. `CLAUDE.md` must make any change to the deploy workflow or scripts an ask-first item.

## Done check
A test for `deploy_risk.sh` (safe diff, risky diff, risky commit followed by safe commit, unknown base) fails before the script exists and passes after. It runs in `scripts/check.sh`.

## Verification
- `bash scripts/check.sh` passes.
- A docs-only merge deploys with no click and the server is on that commit.
- A change under a risky path waits for approval.
- A forced health-check failure leaves the previous commit running (user agrees on a time first).

## Deploy notes
User steps before the PR merges: create the key pair, add the public key on the server, create both environments, add the secrets. The agent gives exact commands.
