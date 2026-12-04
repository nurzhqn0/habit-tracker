# 04: TLS certificate auto-renewal

## Goal
Every certificate on the shared nginx renews itself with no downtime and no manual copy, so a deploy's health check never meets an expired certificate.

## Scope
- In: `nginx/nginx-tls.conf.example` (challenge location), `DEPLOY.md` step 6.
- Out: the server-local `nginx/nginx.conf`, certbot settings and hooks on the server (the user ran them, see Deploy notes), the `cutback` certificate, which is not under certbot.

## Design
- Authenticator `webroot`, folder `nginx/certs/acme`, served by a `location /.well-known/acme-challenge/` in each port-80 block. A server-level `return 301` runs before any location, so the redirect moves into `location /`.
- One deploy hook, `/etc/letsencrypt/renewal-hooks/deploy/nginx-certs.sh`: copies each renewed lineage to the file names its `ssl_certificate` lines read, runs `nginx -t`, then `nginx -s reload`. A lineage it does not know is ignored.
- Findings on 2026-12-04: `habitflow` and `muallim` used `standalone`, which fails while nginx holds port 80. `qazcite` used `manual` with a saved dns-01 preference. No hooks existed, so nginx would have kept serving old copies.
- The earlier 2027-01-06 deadline was the expiry of the certificate copied from the old server. Certbot had already issued newer ones (expiry 2027-01-31 or later).

## Done check
On the server, `sudo certbot renew --dry-run` ends with `all simulated renewals succeeded` for every lineage, and running the hook with `RENEWED_LINEAGE` set reloads nginx.

## Verification
Done by the user on 2026-12-04: the dry run succeeded for `habitflow.devhouse.kz`, `muallim.nurzhqn.com` and `qazcite.nurzhqn.com`. The hook printed `HOOK_OK` and nginx served the `qazcite` certificate expiring 2027-02-27.

## Deploy notes
Done by hand on the server. The template change does not reach the server by itself. Open: `cutback.nurzhqn.com` has files in `nginx/certs/` but no certbot lineage; what renews it is unknown.
