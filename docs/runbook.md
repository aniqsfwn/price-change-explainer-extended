# Runbook: Price change explainer extended

For the person who installs and runs the system. Requirement IDs (PR-n) refer to the production-readiness table in the
README.

## 1. What runs where

One Node.js process (Nuxt production build, `node .output/server/index.mjs`) serves the pages and the API on port 3000.
It keeps its data in one SQLite file (default `/data/app.sqlite` in Docker). It reads the legacy SAP export folder
and the company Excel folder **read only**, and writes approved-price files for SAP to `NUXT_SAP_EXPORT_DIR`.
It never connects to the SAP database.

Supported: Node.js 24 or later (Docker image `node:24-slim`), Docker 24+, 1 vCPU and 1 GB RAM for about 20 users.

## 2. Install (Docker, recommended)

```bash
git clone https://github.com/aniqsfwn/price-change-explainer-extended.git
cd price-change-explainer-extended
cp .env.example .env        # then edit .env, see section 3 (it also points Docker Compose to src/docker-compose.yml)
docker compose up -d --build
```

Open http://<server>:3000 and sign in with `NUXT_ADMIN_EMAIL` / `NUXT_ADMIN_PASSWORD`. The first start creates that
administrator, runs the migrations and imports the legacy folders. `docker compose logs -f app` shows one JSON line per
event; `"event":"ready"` means it is serving.

Behind HTTPS: put a reverse proxy (nginx, Caddy, IIS ARR) in front, forward to port 3000, and set
`NUXT_SESSION_COOKIE_SECURE=true` so cookies are only sent over HTTPS. Example Caddy line:
`prices.example.com { reverse_proxy 127.0.0.1:3000 }`.

## 3. Configuration (all from environment variables)

| Variable | Required | Meaning |
| --- | --- | --- |
| `NUXT_APP_SECRET` | yes | Seals the session cookies. 32+ random characters (`openssl rand -hex 32`) |
| `NUXT_ADMIN_EMAIL`, `NUXT_ADMIN_PASSWORD` | first start | First administrator; password 12+ characters; start-up refuses a shorter one. Ignored once an admin exists |
| `NUXT_EXPORT_DIR`, `NUXT_COMPANY_DIR` | yes (production) | Host paths of the legacy folders; mounted read only at `/legacy/...` by `docker-compose.yml` |
| `NUXT_USE_SAMPLE` | no | `true` = demo mode: bundled `sample_data` and demo accounts. Never in production |
| `NUXT_SESSION_COOKIE_SECURE` | behind HTTPS | `true` sets the cookie `secure` flag |
| `NUXT_LLM_API_KEY`, `NUXT_LLM_MODEL`, `NUXT_LLM_BASE_URL` | no | AI service; without a key the rule-based answer is used |
| `NUXT_DAILY_COST_CAP_USD` | no | Stop AI calls for the day at this spend (default 2.00) |
| `NUXT_LARGE_CHANGE_PCT` | no | Flag submissions that change the price by more than this percent (default 30) |
| `NUXT_API_RATE_PER_MINUTE` | no | API requests per minute per IP address (default 300) |
| `NUXT_TRUST_PROXY` | behind a proxy | `true` = limits use the `X-Forwarded-For` address set by your reverse proxy; leave `false` without one |
| `NUXT_DB_PATH`, `NUXT_SAP_EXPORT_DIR` | no | Set by the Docker image to `/data/...` |
| `APP_PORT` | no | Host port in `docker-compose.yml` (default 3000) |

Change a value in `.env`, then `docker compose up -d` (recreates the container; data stays in the `appdata` volume).

## 4. Start, stop, restart, upgrade

```bash
docker compose up -d          # start
docker compose stop           # stop (SIGTERM; the app closes the database and logs "shutdown")
docker compose restart        # restart
git pull && docker compose up -d --build   # upgrade; migrations run automatically at start
```

Health check: `curl http://localhost:3000/api/health` returns `{"status":"ok","database":{"status":"ok","migration":N}, ...}`.
While starting it returns 503 `{"status":"starting"}`; Docker's healthcheck uses it.

## 5. Users

- **Create:** Administration page → "Create an account" (supplier accounts must pick their SAP supplier). Give the first
  password to the person directly; there is no email. Passwords are 12+ characters and stored as argon2id hashes.
- **Disable / enable:** Administration page; a disabled account is refused on its next request, even with an open session.
  A disabled account's sign-in gets the same "Wrong email or password" answer, so the page never confirms an email exists.
- **Delete (PDPA):** disable the account first, then Administration page → Delete. The name and email are removed for
  good; its submissions and audit rows stay, under the account number. The audit trail records the deletion.
- **Reset a password:** Administration page → "Reset a password" (or `create-admin.ts` below, which works for any
  existing account). Every open session of that account ends at once, so the old password stops working everywhere.
- **Locked out (5 wrong passwords):** the account unlocks after 15 minutes, or an administrator disables and enables it.
- **All administrators locked out or password lost:**
  `docker compose exec -e ADMIN_PASSWORD='<new 12+ chars>' app node scripts/create-admin.ts admin@company.example`
  (creates the admin, or resets the password and re-enables the account). The password is read from the environment,
  never from the command line history.

## 6. Legacy data import (PR-9)

The import runs automatically at first start. To refresh after SAP or the Excel files change: Administration page →
"Re-import the SAP and Excel files", or `docker compose exec app node scripts/import.ts /legacy/exports /legacy/company_files`.
It is read only on the folders and safe to repeat: real submissions are never touched; imported data and the reasons
taken from the price lists are replaced. Problems (unknown suppliers, Excel/SAP disagreements, unreadable files) are
listed on the Administration page, never dropped silently.

## 7. Keeping SAP in step

The system never writes to SAP. The item manager presses "Export approved prices for SAP" on the approval page. This
writes `approved_prices_<time>.csv` (SAP condition layout: vendor, material, net price with German decimals, currency, per,
valid from, submission id, reason) to `NUXT_SAP_EXPORT_DIR` and offers it for download. The item manager enters these
prices in SAP (ME12 / condition PB00). Each submission is exported once; the export is in the audit trail. After SAP has
the prices, the next SAP download and re-import show them as SAP's own.

## 8. Backup and restore (PR-5)

Backup (safe while running; uses SQLite `VACUUM INTO`):

```bash
docker compose exec app node scripts/backup.ts /data/app.sqlite /backups
```

The file appears in `./backups/app-<time>.sqlite` on the host. Schedule it daily (cron / Task Scheduler) and copy the
folder off the server. Keep 30 days.

Restore:

```bash
docker compose stop
docker compose run --rm app node scripts/restore.ts /backups/app-<time>.sqlite /data/app.sqlite --yes
docker compose start
```

The restore checks the backup's integrity first and keeps the previous database as `app.sqlite.before-restore`.
Tested: `tests/ops.test.ts` makes a submission, backs up, adds another, restores, and checks the first is back and
the second gone; the same backup was also run inside the container on 2026-12-07.

## 9. Rotating secrets

- **Session secret:** set a new `NUXT_APP_SECRET`, `docker compose up -d`. Everyone must sign in again.
- **AI key:** create a new key with the provider, set `NUXT_LLM_API_KEY`, `docker compose up -d`, then revoke the old key.
  In the installed Windows program: Administration → AI settings → Test and save (the program restarts with it).
- **Admin password:** another administrator resets it on the Administration page, or use `create-admin.ts` (section 5);
  the account's open sessions end at once.

## 10. Reading the logs (PR-2)

Each request is one JSON line: `time, level, requestId, method, path, status, ms, userId`. Start-up and import events
have an `event` field. The `X-Request-Id` response header matches `requestId`, so a user can quote it. Logs carry no
passwords, keys or supplier contact details.

```bash
docker compose logs --since 1h app | grep '"level":"error"'
docker compose logs app | grep '<request id>'
```

## 11. When something is down

| Symptom | Meaning | What to do |
| --- | --- | --- |
| Procurement page says "written by the rule-based fallback" | AI not configured, slow (30 s), over the daily cap or the user's hourly limit | Nothing urgent: the comparison and all reasons are still correct. Check the key and `NUXT_DAILY_COST_CAP_USD`; `ai_calls` in the database shows each call |
| "The AI key was rejected" | Key revoked or out of credit | Section 9, AI key |
| `/api/health` 503 `"starting"` for over a minute | Import or migrations still running, or start-up failed | `docker compose logs app`; look for `startup_failed` |
| `/api/health` 503 `"database":"unavailable"` | Database file missing, locked or disk full | Check the `appdata` volume and disk space; restore the last backup if the file is damaged (section 8) |
| Users get 429 | Rate limit | Wait a minute. Behind a reverse proxy set `NUXT_TRUST_PROXY=true` so each user is counted by their own address; raise `NUXT_API_RATE_PER_MINUTE` if many users share one office address |
| Start-up refuses: `NUXT_ADMIN_PASSWORD must have at least 12 characters` | Weak first password | Set a longer one in `.env` |
