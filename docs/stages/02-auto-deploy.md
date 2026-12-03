# 02: Auto-deploy on merge

## Goal
A merge to `main` reaches production without manual server steps. Risky changes wait for one approval click in GitHub.

## Accepted risk
Agents use the user's `gh` login, so the approval click stops accidents, not an agent that approves its own deploy. The user chose on 2026-12-03 not to create a separate agent account. Approving stays forbidden to agents by `CLAUDE.md`.

## Scope
- In: `.github/workflows/deploy.yml`, `scripts/deploy.sh` (the source the user installs on the server), `scripts/deploy_risk.sh` and its test, `CLAUDE.md` (Deploy and When to ask), `DEPLOY.md`.
- Out: image registry, staging server, blue-green, changes to other apps on the server.

## Design
- Trigger: `workflow_run` of `CI`, only when it succeeded, its event is `push`, and `head_repository` is this repository (a fork branch named `main` must not deploy). Deploy exactly `head_sha`. One deploy at a time: concurrency is set on the whole workflow, so risk is classified only after the previous deploy finished.
- Server interface: a deploy-only key locked with `restrict,command="..."`. The command is a root-owned script installed outside the repo, so a merge cannot change what runs on the host. The forced command passes the app directory and public URL as its two arguments. The script reads `$SSH_ORIGINAL_COMMAND` and accepts only `deploy <sha>`, where the sha is 40 hex characters and an ancestor of `origin/main`. Nothing else. A sha older than the checkout is a no-op: never downgrade.
- Risk: the job reads the running commit over HTTPS from `/health`, so it needs no SSH secret. `scripts/deploy_risk.sh <deployed-sha> <new-sha>` prints `risky` or `safe`. Run the copy from the deployed commit, so a change cannot judge itself. Compare with what is running, not the previous commit, so a waiting risky change cannot ride out with a later safe one. Unknown base is `risky`.
- Risky paths: `backend/alembic/`, `backend/alembic.ini`, `backend/app/domain/`, `backend/app/infrastructure/`, `backend/app/api/routers/auth.py`, `backend/app/api/deps.py`, `backend/app/application/use_cases/auth.py`, `backend/app/config.py`, `backend/app/main.py`, `backend/app/workers/bot/`, `frontend/nuxt.config.ts`, dependency manifests and locks, `nginx/`, `docker-compose.yml`, Dockerfiles, `.dockerignore` files, `Makefile`, `scripts/`, `.github/workflows/`.
- GitHub environments: `production` (no reviewer) and `production-approval` (user is reviewer), both limited to the `main` deployment branch. Server host, user, key and known hosts are environment secrets. The server path lives only in `authorized_keys`. None of them is written in the repo.
- Deploy: `git fetch`, back up the database (a one-off container reads the volume, so a broken server can still be fixed by deploying), remember the current commit, move `main` to `<sha>`, build, `docker compose up -d --wait`, then `nginx -s reload` (nginx caches upstream addresses).
- Health: `/health` returns the running commit and it equals `<sha>`, `/` returns 200 after redirects, the bot container is running. Repeat several times.
- Failure without a migration: move `main` back to the remembered commit (no detached HEAD) and rebuild. Failure with a migration: do **not** roll code back (old alembic cannot start on the newer database); fail loudly and the user decides. Whenever the script gives up after starting containers, it starts nginx, which a failed `up` leaves stopped.
- Never `docker compose down`: the nginx container serves other apps.

## Done check
A test for `deploy_risk.sh` (safe diff, risky diff, risky commit followed by safe commit, unknown base) fails before the script exists and passes after. It runs in `scripts/check.sh`.

## Verification
- `bash scripts/check.sh` passes.
- A docs-only merge deploys with no click and `/health` reports that commit.
- A change under a risky path waits for approval.
- A forced health-check failure leaves the previous commit running (user agrees on a time first).

## Deploy notes
The PR does not merge until the user confirms these steps are done: create the key pair, add the public key on the server, create both environments, add the secrets. The agent gives exact commands.
