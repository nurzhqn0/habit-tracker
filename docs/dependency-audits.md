# Dependency audits

CI fails when `pip-audit` finds anything or `npm audit` finds `high` or `critical`. Advisories appear over time, so `main` can turn red with no code change. `make audit` runs both checks locally.

## Fixing a red audit
Fix the versions. Do not remove or weaken the CI step. Try in this order:

1. Backend: `cd backend && uv lock --upgrade-package <name>` for each listed package. Read the whole report; a `tail` once hid two packages.
2. Frontend: `npm audit fix` (twice is normal), never `--force`.
3. If peer conflicts leave packages behind (the `@tiptap/*` set did), delete `node_modules` and `package-lock.json` and run `npm install`.
4. If a direct dependency is still vulnerable, raise its range in `package.json`.
5. If only a transitive package is left and its parent has no fixed release, add an `overrides` entry and note it below.

Then: `bash scripts/check.sh`, `docker compose build`, and start the images once.

## Open items
- `overrides.tar = ^8.1.0` in `frontend/package.json`. `@mapbox/node-pre-gyp` (under Nuxt's build tooling) asks for `tar ^7`, and every 7.x is vulnerable. Remove the override once `npm ls tar` shows a fixed version without it.
- `minimatch` moderate advisories (GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4) remain through `archiver > readdir-glob`. Below the CI threshold.

## Log
| Date | Before | After | Notes |
| --- | --- | --- | --- |
| 2026-12-03 | `pip-audit` 6 packages; `npm audit` 71 (6 critical, 51 high) | `pip-audit` 0; `npm audit` 9 moderate | `pyjwt` 2.13 to 2.15 and `cryptography` 49 to 51 (login path, tests pass), `aiohttp`, `anyio`, `certifi`, `multidict`; frontend lock regenerated, `nuxt` ^4.7.1. Images built (Docker uv 0.7 reads the new lock) and booted |
