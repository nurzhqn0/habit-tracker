# Deploying HabitFlow on a VPS

Complete walkthrough from a blank Ubuntu server to a live HTTPS deployment with
Telegram login and bot reminders. Assumes Ubuntu 22.04/24.04, a domain you control,
and a Telegram account.

**What you end up with:**

```
https://habitflow.example.com
        │
   [nginx :443] ─ TLS, security headers, gzip
        ├── /            → frontend (Nuxt, node)
        ├── /api, /health → api (FastAPI, uvicorn)
        └── (bot worker — no HTTP, talks to Telegram directly)
   [sqlite volume] shared by api + bot (WAL mode)
```

---

## 1. Create the Telegram bot

1. Open [@BotFather](https://t.me/BotFather) → `/newbot`.
2. Pick a display name and a username (must end in `bot`, e.g. `habitflow_prod_bot`).
3. Save the **bot token** (`123456789:AA...`) — this is `BOT_TOKEN`.
4. The username **without `@`** is `BOT_USERNAME`.
5. In the BotFather mini app: **Bot Settings → Web Login** — note the **Client ID**
   (this is `TG_CLIENT_ID`). You'll register your site URL there in step 7, once
   HTTPS is live.

## 2. Prepare the server

**Sizing**: 2 GB RAM minimum to build the images on the server itself (the Nuxt build
peaks well above 1 GB). On a 1–2 GB VPS, add swap first — the frontend build will
otherwise die with `JavaScript heap out of memory` (exit code 134):

```bash
fallocate -l 2G /swapfile
chmod 600 /swapfile
mkswap /swapfile
swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab   # persist across reboots
```

SSH in as root (or a sudo user):

```bash
apt update && apt upgrade -y

# Create a deploy user
adduser --disabled-password --gecos "" deploy
usermod -aG sudo deploy

# Basic firewall: SSH + HTTP + HTTPS only
apt install -y ufw
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable
```

Install Docker (official repo, includes compose plugin):

```bash
curl -fsSL https://get.docker.com | sh
usermod -aG docker deploy
```

Log out and back in as `deploy` so the docker group applies:

```bash
su - deploy
docker ps        # should work without sudo
```

## 3. Point DNS at the server

At your DNS provider, create an **A record**:

```
habitflow.example.com  →  <server IPv4>
```

(Optionally an AAAA record for IPv6.) Wait until `dig +short habitflow.example.com`
returns the server IP before requesting certificates.

## 4. Clone and configure

```bash
git clone https://github.com/nurzhqn0/habit-tracker.git
cd habit-tracker

cp .env.example .env
nano .env
```

Set these values in `.env`:

```dotenv
ENVIRONMENT=production
JWT_SECRET=<paste output of: openssl rand -hex 32>
BOT_TOKEN=123456789:AA...            # from BotFather
BOT_USERNAME=habitflow_prod_bot      # without @
FRONTEND_ORIGIN=https://habitflow.example.com   # https, NO trailing slash (used for CORS + invite links)
TEST_MODE=false
```

> The frontend container also gets `NUXT_API_INTERNAL_BASE=http://api:8000/api/v1`
> (set in docker-compose.yml) so SSR can reach the API over the docker network —
> without it a hard refresh on `/app` logs the user out.

> The API refuses to start in production with a missing/short `JWT_SECRET` or with
> `TEST_MODE=1` — if the api container crash-loops, check `docker compose logs api`.

## 5. First start (HTTP only)

`nginx/nginx.conf` is machine-local (gitignored) so your TLS edits survive `git pull`.
Create it from the HTTP example first:

```bash
cp nginx/nginx.conf.example nginx/nginx.conf
docker compose up -d --build
docker compose ps          # nginx, api, frontend "Up"; api "healthy"; bot "Up"
curl -s localhost/health   # {"status":"ok","commit":""}
```

The site is now reachable at `http://habitflow.example.com`. Telegram login will not
work yet — the widget requires the registered HTTPS domain.

## 6. Enable TLS

Get certificates with certbot in standalone mode (nginx must be stopped for a moment,
or use the webroot/DNS method if you prefer):

```bash
sudo apt install -y certbot
docker compose stop nginx
sudo certbot certonly --standalone -d habitflow.example.com
docker compose start nginx
```

Copy the certificates where the nginx container reads them, and switch to the TLS
config:

```bash
sudo cp /etc/letsencrypt/live/habitflow.example.com/fullchain.pem nginx/certs/
sudo cp /etc/letsencrypt/live/habitflow.example.com/privkey.pem  nginx/certs/
sudo chown deploy: nginx/certs/*.pem

cp nginx/nginx-tls.conf.example nginx/nginx.conf
sed -i 's/habitflow.example.com/<your-domain>/g' nginx/nginx.conf

docker compose restart nginx
```

Verify: `https://habitflow.example.com` loads, `http://` redirects to `https://`.

**Auto-renewal.** `certbot.timer` renews each certificate about 30 days before it
expires, but only if the saved authenticator can run while nginx holds port 80.
`standalone` cannot, so switch to `webroot`. The TLS example already serves
`/.well-known/acme-challenge/` from `nginx/certs/acme`, which the container mounts
with `nginx/certs`:

```bash
sudo mkdir -p nginx/certs/acme
sudo certbot reconfigure --cert-name habitflow.example.com \
  --authenticator webroot --webroot-path "$PWD/nginx/certs/acme"
```

Then add a deploy hook so nginx picks up each renewed certificate. One hook can serve
several projects: add a `case` line per certificate, with the file-name prefix its
`ssl_certificate` lines use.

```bash
sudo tee /etc/letsencrypt/renewal-hooks/deploy/nginx-certs.sh > /dev/null <<'EOF'
#!/bin/sh
set -eu
APP=/home/deploy/habit-tracker
case $(basename "$RENEWED_LINEAGE") in
  habitflow.example.com) prefix= ;;
  *) exit 0 ;;
esac
install -m 0644 "$RENEWED_LINEAGE/fullchain.pem" "$APP/nginx/certs/${prefix}fullchain.pem"
install -m 0600 "$RENEWED_LINEAGE/privkey.pem" "$APP/nginx/certs/${prefix}privkey.pem"
cd "$APP"
docker compose exec -T nginx nginx -t
docker compose exec -T nginx nginx -s reload
EOF
sudo chmod 755 /etc/letsencrypt/renewal-hooks/deploy/nginx-certs.sh
```

Prove it: `sudo certbot renew --dry-run` must end with `all simulated renewals
succeeded`. Run it alone: a certificate still set to `manual` waits forever for input.

## 7. Register the site with the bot

In the [@BotFather](https://t.me/BotFather) mini app: **Bot Settings → Web Login →
Allowed URLs** — add your site origin **and** the login callback URL:

```
https://habitflow.example.com
https://habitflow.example.com/auth/callback
```

Make sure `.env` has the matching `TG_CLIENT_ID` and `TG_CLIENT_SECRET` (both shown
on the same Web Login page), then recreate the affected services if you just added them:

```bash
docker compose up -d --force-recreate api frontend
```

Now the **Sign in with Telegram** button works on the landing page (popup-based
OIDC flow; the backend verifies the returned id_token against Telegram's JWKS).
Browsers that block popups — e.g. links opened inside Telegram's in-app browser —
automatically fall back to a full-page redirect (authorization code + PKCE) flow,
which needs the callback URL and `TG_CLIENT_SECRET` above.
After logging in, open **Settings → Connect bot** and press **Start** in the chat —
reminders and room notifications are delivered from then on.

### 7a. (Optional) Telegram Mini App

The same frontend also runs as a Mini App — opened inside Telegram, it signs the
user in automatically from the `initData` Telegram injects (verified on the backend
with `BOT_TOKEN`), adopts Telegram's light/dark theme, and shows the native back
button + haptics.

1. In [@BotFather](https://t.me/BotFather): `/newapp` → pick your bot → set the
   **Web App URL** to `https://habitflow.example.com/app`. (A menu-button app via
   **Bot Settings → Menu Button** works too.)
2. The live `nginx/nginx.conf` must let Telegram frame the site. The tracked
   examples already do this — `nginx.conf` is gitignored, so mirror the change on
   the server: **remove** `add_header X-Frame-Options DENY` and add
   `frame-ancestors 'self' https://web.telegram.org https://telegram.org` to the
   `Content-Security-Policy` header, then `docker compose restart nginx`.

No new env vars — the Mini App SDK loads from `telegram.org` (already allowed by
CSP) and logs in via `POST /auth/telegram/miniapp` on the same origin.

## 8. Backups

Manual snapshot (WAL-safe, uses the sqlite3 backup API inside the container):

```bash
make backup                # → backups/habitflow-YYYYmmdd-HHMMSS.db
```

Nightly cron at 03:30 with 14-day retention:

```bash
crontab -e
# add:
30 3 * * * cd /home/deploy/habit-tracker && make backup && find backups -name '*.db' -mtime +14 -delete
```

Copy backups off the server (rsync/rclone to object storage) for real durability.

**Restore**: stop the stack, replace the DB inside the volume, start again:

```bash
docker compose down
docker compose run --rm --no-deps -v ./backups:/restore api \
  sh -c "cp /restore/habitflow-<STAMP>.db /srv/app/data/habitflow.db"
docker compose up -d
```

## 9. Updating the app

With auto-deploy set up (9a) a merge does this for you. By hand:

```bash
cd ~/habit-tracker
make backup                          # snapshot before anything else
git pull
export GIT_SHA=$(git rev-parse HEAD) # reported by /health
docker compose up -d --build         # rebuild changed images; alembic migrates on api start
docker compose ps                    # confirm healthy
```

Rollback = `git reset --keep <previous-sha>`, then the `export` and `docker compose`
lines above (plus DB restore if a migration changed the schema). Stay on `main`:
auto-deploy refuses a detached checkout.

## 9a. Auto-deploy on merge

When CI passes on `main`, `.github/workflows/deploy.yml` asks the server over SSH to
run `deploy <sha>`. The server backs up the database into `backups/`, moves `main`,
builds, starts the api and then everything else, reloads nginx and checks health.
nginx stays up while the new api starts, though the API itself does not answer. nginx
is stopped while the other containers are replaced, so everything behind it is briefly
unreachable then.

| Result | What happens |
|---|---|
| Change is safe (`scripts/deploy_risk.sh`) | Deploys with no click (environment `production`) |
| Change is risky, or the running commit is unknown | Waits for your approval (`production-approval`) |
| Another deploy is still running on the server | Fails, nothing is changed. Rerun it later |
| Build fails | `main` goes back, running containers are not touched |
| Not healthy, no migration in the change | Previous commit is rebuilt and started |
| Not healthy, change has a migration | **No rollback.** `main` stays, you decide |

A deploy waiting for approval holds back every later one: approve or reject it. The
CI log shows only the script's own messages. For the cause, run `docker compose ps`
and `docker compose logs` on the server.

### One-time setup

`<user>` is the server account that owns the checkout and can run `docker` without
sudo, `<host>` the server's SSH address (port 22), `<app-dir>` the absolute path of
the checkout (no spaces). Do not write the real values into this repository.

**1. Check the server.** On the server, as `<user>`:

```bash
cd <app-dir>
git branch --show-current        # main
git status --short               # no modified tracked files
docker compose ps                # works without sudo
command -v flock                 # prints a path; a deploy fails without it
curl -sS --resolve habitflow.devhouse.kz:443:127.0.0.1 https://habitflow.devhouse.kz/health
```

The last command is how a deploy checks health. It must print `{"status":"ok",...}`
with no certificate error, or every deploy will fail and roll back.

**2. Create the key.** On your machine, in the repo checkout that has
`scripts/deploy.sh`. Keep the same shell open until step 8.

```bash
keydir=$(mktemp -d)              # outside the repo
ssh-keygen -t ed25519 -N '' -C habitflow-deploy -f "$keydir/key"
```

**3. Install the script**, root-owned, so a merge cannot change what runs on the
host. Repeat this step by hand whenever `scripts/deploy.sh` changes.

```bash
scp scripts/deploy.sh <user>@<host>:habitflow-deploy
ssh -t <user>@<host> 'sudo install -o root -g root -m 0755 habitflow-deploy /usr/local/bin/habitflow-deploy && rm habitflow-deploy'
```

**4. Authorize the key for that one command:**

```bash
printf 'restrict,command="/usr/local/bin/habitflow-deploy <app-dir> https://habitflow.devhouse.kz" %s\n' "$(cat "$keydir/key.pub")" \
  | ssh <user>@<host> 'cat >> ~/.ssh/authorized_keys'
```

**5. Capture the host key and verify it.** The two fingerprints must match.

```bash
ssh-keyscan -t ed25519 <host> > "$keydir/known_hosts"
ssh-keygen -lf "$keydir/known_hosts"
# on the server, through a session you already trust:
ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
```

Then confirm the key can do nothing else. This must print `deploy: refused: ...`:

```bash
ssh -i "$keydir/key" -o IdentitiesOnly=yes -o UserKnownHostsFile="$keydir/known_hosts" \
  -o StrictHostKeyChecking=yes <user>@<host> id
```

**6. Create the two environments**, both limited to branch `main`, with you as the
required reviewer of `production-approval`:

```bash
repo=nurzhqn0/habit-tracker
me=$(gh api user --jq .id)       # run while gh is logged in as you
branches='"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}'

echo "{$branches}" \
  | gh api -X PUT "repos/$repo/environments/production" --input -
echo "{\"reviewers\":[{\"type\":\"User\",\"id\":$me}],$branches}" \
  | gh api -X PUT "repos/$repo/environments/production-approval" --input -

for env in production production-approval; do
  gh api -X POST "repos/$repo/environments/$env/deployment-branch-policies" -f name=main -f type=branch
done
```

**7. Set the four secrets in both environments:**

```bash
for env in production production-approval; do
  gh secret set DEPLOY_HOST --env "$env" --repo "$repo" --body '<host>'
  gh secret set DEPLOY_USER --env "$env" --repo "$repo" --body '<user>'
  gh secret set DEPLOY_SSH_KEY --env "$env" --repo "$repo" < "$keydir/key"
  gh secret set DEPLOY_KNOWN_HOSTS --env "$env" --repo "$repo" < "$keydir/known_hosts"
done
```

**8. Delete the local private key:**

```bash
rm -rf "$keydir"
```

To switch auto-deploy off, remove the `habitflow-deploy` line from
`~/.ssh/authorized_keys` on the server.

## 10. Operations cheat sheet

```bash
docker compose logs -f api           # API logs
docker compose logs -f bot           # bot worker (reminders, notifications)
docker compose ps                    # health overview
docker compose restart api           # bounce one service
docker system prune -f               # reclaim old image layers after updates
```

## Troubleshooting

| Symptom | Check |
|---|---|
| Frontend build dies with exit 134 / "heap out of memory" | Not enough RAM — add swap (step 2) and rerun `docker compose up -d --build` |
| api container restarts forever | `docker compose logs api` — usually the JWT_SECRET/TEST_MODE production guard or a bad `DATABASE_URL` |
| Telegram button missing, "Dev login" shown instead | `BOT_USERNAME` empty in `.env` → rebuild frontend: `docker compose up -d --build frontend` |
| Telegram login returns "Login failed" | Domain not set via `/setdomain`, or `BOT_TOKEN` mismatch between the bot that signed the widget payload and the API verifying it |
| Bot never messages users | User must press **Start** in the bot chat first (Settings → Connect bot); check `docker compose logs bot` |
| Reminders at the wrong time | User timezone in Settings; reminders fire in the user's timezone, server timezone is irrelevant |
| 401 loops in the UI | Clock skew on the server (JWT `exp`) — `timedatectl` should show NTP synchronized |
| Rate limit hits legitimate users | Confirm nginx is the only path to the API (uvicorn trusts `X-Forwarded-For`; don't expose port 8000 publicly) |

## Security notes

- Only ports 22/80/443 are open; the API and frontend are reachable exclusively
  through nginx.
- Production guard enforces a ≥32-char `JWT_SECRET`, disables `/docs`, and rejects
  `TEST_MODE`.
- Refresh tokens are stored hashed and rotate on every use; Telegram login payloads
  are HMAC-verified, expire after 24h, and are single-use.
- Auth endpoints are rate-limited per client IP (10/min login, 30/min refresh).
- Keep the server patched: `sudo apt update && sudo apt upgrade` on a schedule, and
  consider `unattended-upgrades`.
