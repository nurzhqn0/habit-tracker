# 01: Green CI

## Goal
The dependency audit steps in `.github/workflows/ci.yml` pass, so a red run means a real failure again.

## Scope
- In: version upgrades in `backend/uv.lock`, `backend/pyproject.toml`, `frontend/package-lock.json`, `frontend/package.json`, and code changes an upgrade forces.
- Out: new packages, removing or weakening the audit steps, feature work.

## Design
- Backend findings on 2026-12-03: `pyjwt`, `cryptography`, `certifi`, `multidict`. Upgrade with `uv lock --upgrade-package <name>`. `pyjwt` signs and verifies every login, so read its changelog first.
- Frontend findings on 2026-12-03: `npm audit --omit=dev` reports 71 (6 critical, 51 high), including `vite`, `ws`, `terser`. Try `npm audit fix` without `--force`. A fix that needs a major version bump goes in the PR body and waits for the user.

## Done check
Both commands exit 0:

```bash
cd backend && uv export --no-dev --no-hashes --no-annotate --no-header --format requirements-txt | grep -v "^\." > /tmp/reqs.txt && uvx pip-audit -r /tmp/reqs.txt --disable-pip --no-deps
cd frontend && npm audit --omit=dev --audit-level=high
```

## Verification
- `bash scripts/check.sh` ends with `== GATE PASSED`.
- `docker compose build` succeeds (the images resolve the new locks).
- CI on the PR is green.

## After merge
Protect `main` (approved by the user on 2026-12-03): require a pull request and the `backend`, `frontend` and `e2e` checks, no approving review, applies to admins, no force-push or deletion.

## Deploy notes
Rebuild images on the server (`DEPLOY.md` section 9).
