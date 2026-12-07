# Architecture and data flow

![Architecture](docs/architecture.png)

Drawn by `docs/make_diagram.py`.

## What comes from the legacy system, and what is new

| Source | Files | Use |
| --- | --- | --- |
| Legacy SAP downloads (read only) | `SAP_EXPORT_BOM.csv`, `SAP_EXPORT_COSTED_BOM.csv`, `SAP_EXPORT_PRICE_CONDITIONS.csv`, `SE16_MARA.txt`, `SE16_LFA1.txt`, `SE16_TCURR.txt` | Items, suppliers, which supplier sells which item, prices, exchange rates, today's costed BOM |
| Company files (read only) | `price_lists/PriceList_*.xlsx`, `Old Product Bom/OldBOM_FY2025_*.xlsx` | Exact prices and the 2026 reasons (imported as historical submissions); last year's frozen cost |
| New: this system | `src/` (Nuxt 4 app), `sample_data/`, `prompts/` | Submissions, approval, re-costing, explanation |
| New: data it keeps | SQLite file (`/data/app.sqlite` in Docker, `%APPDATA%\PriceChangeExplainerExtended\app.sqlite` when installed) | Users, submissions, imported tables, audit trail, AI calls, outbox |
| New: data it writes for SAP | `approved_prices_<time>.csv` in `NUXT_SAP_EXPORT_DIR` | Approved prices in SAP's condition layout for manual entry |

The system never connects to the SAP database and never writes to the legacy folders.

## How the legacy system stays in step without writes

1. The read-only import (`server/legacy/import.ts`) loads SAP's downloads and the Excel lists. It runs at start, from
   the admin page, or from `scripts/import.ts`.
2. A supplier's approved price takes effect in the re-costing from its date.
3. The item manager exports approved, not-yet-exported prices (`server/services/submissions.ts › exportApproved`) and
   enters them in SAP (ME12, condition PB00). Each price is exported once, and the export is audited.
4. The next SAP download and re-import contain the price as SAP's own. The admin page lists any Excel/SAP difference
   (`import_issues`), so prices that were never entered are visible.

## The path of one submission

| Step | What happens | File |
| --- | --- | --- |
| 1 | The supplier signs in: argon2id check, lockout after 5 failures, a sealed `httpOnly` session cookie | `server/api/auth/login.post.ts`, `server/services/accounts.ts` |
| 2 | The page offers only the supplier's own items (from SAP conditions) | `server/api/items.get.ts`, `server/services/submissions.ts › supplierItems` |
| 3 | The form is checked in the page with the shared zod schema | `app/pages/supplier/new.vue`, `shared/schemas.ts` |
| 4 | The server checks it again: role, item ownership, idempotency key, one pending per item and date, the > 30 % flag; writes the row (money as text), an audit row and an outbox note | `server/api/submissions/index.post.ts`, `server/services/submissions.ts › createSubmission` |
| 5 | The item manager approves, or rejects with a reason; audit rows `submission_approved`/`rejected` and `price_changed`; the supplier is notified | `server/api/manager/[id]/approve.post.ts`, `reject.post.ts`, `› decide` |
| 6 | Export for SAP (step 3 of the section above) | `server/api/manager/export.post.ts` |
| 7 | Procurement compares: the SAP rule reproduces today's cost, the approved price replaces that supplier's price from its date, and the change is split into price, exchange-rate and supplier-mix effects; reasons are graded | `server/costing/rule.ts`, `compare.ts`, `reasons.ts`, `server/api/procurement/compare.get.ts` |
| 8 | Explanation: the rule-based answer is built first. The AI receives only changed items, amounts and reasons (suspicious text blanked, `<` escaped), and its reply is checked (IDs usable, quotes exact, no numbers of its own); every call goes to `ai_calls` and the audit trail | `server/ai/explain.ts`, `prompts/explain_v1.md`, `server/api/procurement/explain.post.ts` |

## Endpoints and who may call them

Every route runs through `server/middleware/01.request.ts` (request id, JSON log) and `02.limits.ts` (start-up gate,
64 KB limit, rate limit per IP). `requireRole()` re-reads the user from the database on each call, and ends a session that began before the last
password reset.

| Method and path | Who |
| --- | --- |
| `GET /api/health` | anyone (no data) |
| `POST /api/auth/login`, `POST /api/auth/logout` | anyone; login is rate-limited |
| `GET /api/auth/me`, `GET /api/outbox` | any signed-in user (own notifications) |
| `GET /api/items`, `GET/POST /api/submissions` | supplier (own rows only; the supplier comes from the session) |
| `GET /api/manager/queue`, `POST /api/manager/{id}/approve`, `POST /api/manager/{id}/reject`, `POST /api/manager/export`, `GET /api/manager/exports/{name}` | item manager |
| `GET /api/admin/users`, `POST /api/admin/users`, `PATCH /api/admin/users/{id}`, `DELETE /api/admin/users/{id}` (disabled accounts only), `GET /api/admin/vendors`, `GET /api/admin/status`, `POST /api/admin/import` | admin |
| `GET /api/procurement/products`, `GET /api/procurement/compare`, `POST /api/procurement/explain` | procurement, admin |
| `GET /api/setup/status` | anyone (only says whether first-run set-up is open, and the model name) |
| `POST /api/setup/test-key`, `/check-folder`, `/save` | installed program only: `127.0.0.1`, setup mode, and only while no admin exists (404 otherwise) |
| `GET /api/admin/settings`, `POST /api/admin/settings` | admin; the POST only in the installed program and from `127.0.0.1` (key shown masked, never returned) |

## Protection points

| Concern | Where |
| --- | --- |
| AI key | Server-only `runtimeConfig.llmApiKey` (`NUXT_LLM_API_KEY`), or `settings.json` in `%APPDATA%` when installed; never in a response, the page or the logs |
| Session secret | `NUXT_APP_SECRET` (env), or generated per installation by the launcher |
| Supplier text and the AI | Marked as data in the prompt; instruction-like reasons graded `suspicious` and sent empty; output checks in `server/ai/explain.ts › validate` |
| Supplier isolation | `requireRole(['supplier'])` and session-derived `supplierCode` in every supplier query; ownership check on submit |
| Audit trail | `audit_log` with `BEFORE UPDATE` and `BEFORE DELETE` triggers that abort (`server/db/migrations.ts`) |
| Headers | CSP, `nosniff`, `X-Frame-Options: DENY`, `frame-ancestors 'none'`, no referrer (`nuxt.config.ts › routeRules`) |
| Where settings are read | `nuxt.config.ts › runtimeConfig`, filled from `NUXT_*` environment variables; the installed launcher passes `settings.json` values as those variables |

## Two layouts

| | Docker / source | Installed program |
| --- | --- | --- |
| Start | `docker compose up --build`, or `node .output/server/index.mjs` | Start menu → `node.exe launcher.mjs` (bundled Node runtime) |
| Settings | `.env` → environment | `%APPDATA%\PriceChangeExplainerExtended\settings.json` → environment set by `installer/launcher.mjs` |
| First administrator | `NUXT_ADMIN_EMAIL`, `NUXT_ADMIN_PASSWORD` at first start | First-run set-up page (`app/pages/setup.vue`) |
| Database | Docker volume `/data/app.sqlite` | `%APPDATA%\…\app.sqlite` |
| Legacy folders | Bind-mounted read only at `/legacy/...` | Chosen in set-up, or the read-only `sample_data` beside the program |
| Address | `0.0.0.0:3000` behind a reverse proxy | `127.0.0.1` on the first free port from 3000 |
