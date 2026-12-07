# Price change explainer extended

A supplier price submission system for Randicor Epic Sdn Bhd:
- suppliers sign in and submit each new price with a required reason;
- the item manager approves or rejects it and exports approved prices for SAP;
- procurement sees any product re-costed, compared with today's SAP cost and last year's BOM, with a checked AI
  answer that traces every reason to its submission.

- Author: Aniq Safwan

## Which scenario fits you?

This is **Scenario 2**: a new supplier price submission system that the company has to roll out and adopt.
If your company is **not ready to roll out and adopt a new system** and needs a workaround on its existing files,
go to [Price change explainer](https://github.com/aniqsfwn/price-change-explainer) (Scenario 1).

## Problem

**Who is affected:** procurement, who must answer distributors who ask why a product costs more; the item manager, who
keeps every supplier's prices; and the suppliers.

**How it works today:**
- Suppliers email price lists.
- The item manager copies each price and its reason into an Excel list per item, and types the new price into SAP.
- To answer "why did the price go up?", a buyer compares the new SAP BOM with last year's sheet, then reads remarks in
  dozens of Excel files.

**What goes wrong:**
- Reasons are often missing, vague or typed wrongly.
- SAP and Excel drift apart (this data has 7 Excel prices that SAP never got or got differently).
- Nothing records who changed what.

**What "fast" means here:** reasons are captured at the source, checked once by the item manager, and the answer for a
product takes a minute instead of over an hour.

## What it does

**Built and working:**
- **Pages:**
  - supplier sign-in;
  - submission form: own items only; price, currency, per 1/100/1000, effective date and a required reason; checked in
    the page and on the server;
  - submission history with status;
  - item manager queue: approve, or reject with a reason; large changes flagged; export for SAP;
  - administration: create, disable and enable accounts; re-import; import problems; audit trail;
  - procurement: re-costing at any date, three-way comparison, AI answer.
- **Legacy link:** a read-only, re-runnable import of the SAP downloads, the 49 price lists (four layouts) and the old
  BOM sheets. The 2026 Excel remarks become historical, approved reasons with their file, sheet and row. Suppliers or
  items SAP does not know are flagged, never dropped.
- **Re-costing:** it first reproduces every SAP unit cost from the files (54 of 54 in the sample, 214 of 214 on the full
  data). Then it applies approved submissions from their effective date, with an optional "what if pending were
  approved".
- **The AI answer:** called from the server only, with a timeout, retry, fallback, per-user limit, daily cost cap,
  versioned prompt and minimal fields. Every reason cited must exist and be usable, quotes must be exact, and the AI
  may not write numbers of its own. Supplier text that looks like an instruction is never sent.
- **Production readiness:** PR-1 to PR-17 (section [Production readiness](#production-readiness)).
- **Windows installer** with a first-run window, and Docker for servers.

**Simulated:**
- Email: notifications are shown on the page from an outbox table.
- HTTPS and single sign-on: a reverse proxy is documented, and the secure-cookie flag is a setting.
- Writing to SAP: the approved-price export file stands in for it, and the item manager enters it in SAP (ME12).
- Cloud hosting: Docker runs anywhere.

**Designed only:** a Malay-language interface, and a scheduled automatic backup (the runbook says how to schedule it).

## Install and use (user copy)

1. **Download** `PriceChangeExplainerExtended-Setup-1.0.2.exe` from the
   [Releases page](https://github.com/aniqsfwn/price-change-explainer-extended/releases).
2. **Run it.** Windows may show "Windows protected your PC" because the installer is not code-signed: click
   **More info**, then **Run anyway**. Follow the screens.
3. **Open** "Price Change Explainer Extended" from the Start menu or the desktop. A black window opens (closing it stops
   the program) and your browser shows the page.
4. **First time only**, the set-up page:
   - paste your OpenAI key and press **Test key**;
   - choose the legacy system's `exports` and `company_files` folders, or tick **Use sample data**;
   - create the first administrator (name, email, password of 12+ characters; there is no default password);
   - press **Save and start**. The program restarts; sign in as the administrator.
5. **Use it:**
   - The administrator creates accounts for suppliers, the item manager and procurement.
   - A supplier submits a price with its reason.
   - The item manager approves it and exports it for SAP.
   - Procurement chooses a product, presses **Compare**, then **Explain the change**.

**Your key and costs:** the key is yours, and OpenAI charges your account, about **USD 0.0015 per explanation** with
`gpt-6-luna` (see [submission/cost_estimate.md](submission/cost_estimate.md)).

**Where things are kept:** the database, the settings (including the key) and the SAP export files are in
`%APPDATA%\PriceChangeExplainerExtended`. The legacy folders are only read.

**Uninstall:** Windows Settings → Apps. It asks whether to remove your data too; the default is to keep it.

**Troubleshooting:**
- **The page does not open:** open the address shown in the black window.
- **Key rejected:** the procurement page says so; an administrator enters a new key under Administration → AI settings.
- **Port in use:** the program picks the next free port.
- **Folder not accepted:** choose the folder that directly holds `SAP_EXPORT_*.csv`, and the one that holds
  `price_lists` and `Old Product Bom`.

## Demo video

96 seconds, with captions: a supplier submits a price (a too-short reason is refused first), the item manager
approves it, procurement sees the re-costed product and the AI explanation traced to the submission, and the audit
trail shows each step.

https://github.com/user-attachments/assets/3d450ae7-5d24-48ca-8d95-453458b7b32d

## Architecture

![Architecture](docs/architecture.png)

What comes from the legacy system and what is new, the path of one submission, the endpoints and who may call them,
and how SAP stays in step: [ARCHITECTURE.md](ARCHITECTURE.md).

## Run from source (developers)

Full steps: [DEVELOPING.md](DEVELOPING.md).

1. **Prerequisites:** Node.js 24 or later (`.nvmrc`); Docker for the production deployment.
2. **Install:** `cd src`, then `npm ci`.
3. **Settings:** copy `.env.example` to `.env` and set at least `NUXT_APP_SECRET`, `NUXT_ADMIN_EMAIL` and
   `NUXT_ADMIN_PASSWORD`.
4. **Data:** set `NUXT_EXPORT_DIR` and `NUXT_COMPANY_DIR` to the legacy `exports` and `company_files` folders, or
   `NUXT_USE_SAMPLE=true` for `sample_data/` (products 200004, 200005, 200006).
5. **Start the production build:** `npm run build`, then `node --env-file=../.env .output/server/index.mjs`, and open
   http://localhost:3000.
6. **Demo accounts:** these exist **only in demo mode** (`NUXT_USE_SAMPLE=true`), with the stated demo password
   `Demo-Only-2026!`. A normal installation has no default accounts.

| Email | Role |
| --- | --- |
| `bintang@demo.test` | supplier (Bintang Supplies) |
| `dongguan@demo.test` | supplier (Dongguan Hengtai) |
| `manager@demo.test` | item manager |
| `buyer@demo.test` | procurement |

The administrator is the one set in `NUXT_ADMIN_EMAIL` and `NUXT_ADMIN_PASSWORD`.

## Example

**Question:** why does the AIR FRYER 4L (200004) cost more at 01.01.2027 than in last year's sheet?

**Submission:** Bintang Supplies submits item 100018 (air fryer basket) at 12.95 MYR, effective 01.05.2027, with the
reason "Nickel surcharge from the mill". The item manager approves it.

**Answer:** procurement re-costs at 01.05.2027 and sees three figures: last year 52.4988, SAP today 56.1390, and the
re-costed cost. The basket's row lists "Nickel surcharge from the mill – BINTANG SUPPLIES SDN BHD, 2027-05-01" next to
the imported 2026 reasons, such as "labour cost" from `PriceList_100018_AIR_FRYER_BASKET.xlsx › prices › row 18`. The
answer groups the reasons by theme and cites each as `S<id>`, the submission it came from. The audit trail shows
`submission_created`, `submission_approved` and `price_changed`. This exact journey runs in
`src/tests/e2e/journey.spec.ts` (Playwright) on every push.

## Production readiness

| ID | Where |
| --- | --- |
| PR-1 | `docker compose up --build` from a clean checkout runs the production build (`node .output/server/index.mjs`), Node 24 (`.nvmrc`, `engines`). All settings come from environment variables (`.env.example`). Tested from a fresh clone on 2026-12-07 |
| PR-2 | `/api/health` reports the app, the database and the migration level. One JSON log line per request with `requestId` (also the `X-Request-Id` header). Clean start and stop: a start-up gate, then `shutdown` on SIGTERM |
| PR-3 | SQLite (`node:sqlite`) on a Docker volume, numbered migrations, money stored as exact decimal text. Data survived `docker compose restart` in the test. Effective dates are Malaysia time (UTC+8); timestamps are UTC |
| PR-4 | `audit_log` with database triggers that refuse UPDATE and DELETE; it records logins, failures, submissions, decisions, price changes, accounts, exports, imports and AI calls |
| PR-5 | `scripts/backup.ts` (VACUUM INTO) and `scripts/restore.ts`. `tests/ops.test.ts` proves that a submission made before the backup is back after the restore. Also run inside the container |
| PR-6 | Four roles. argon2id hashes. Cookies `httpOnly` and `sameSite=lax`, `secure` set by `NUXT_SESSION_COOKIE_SECURE`. 5 failed logins lock the account for 15 minutes, and failed logins per address are rate limited. Accounts are managed on the admin page. No default password: start-up refuses a short one |
| PR-7 | `requireRole()` on every route. Supplier queries are filtered by the session, and a disabled account is refused at once. Tested over HTTP in `tests/api.test.ts` |
| PR-8 | pending → approved or rejected (a reason is required to reject) → effective on its date. Double submissions are refused (idempotency key, one pending per item and date). Changes over 30 % are flagged. Suppliers see the status |
| PR-9 | `scripts/import.ts` or the admin page, read only and re-runnable. Approved prices are exported in SAP's condition layout. Unknown suppliers and items are flagged |
| PR-10 | zod on every input, Vue escapes output, 64 KB body limit |
| PR-11 | CSP, `nosniff`, `frame-ancestors 'none'`, a per-IP API rate limit (`NUXT_TRUST_PROXY` behind a proxy), bodies must state their length, no secrets in logs or in the browser. `npm audit --omit=dev --audit-level=high` is clean and runs in CI |
| PR-12 | The AI is called from the server only: 2 attempts within one 30 s deadline, fallback, 10 per user per hour, daily cost cap, `prompts/explain_v1.md`, minimal fields, every reason checked, `ai_calls` log |
| PR-13 | `npm test`: 52 vitest tests (re-costing, validation, permissions, approval, AI checks, backup, HTTP API). `npm run test:e2e`: the Playwright journey. GitHub Actions `ci.yml` runs lint, type check, build, tests, e2e and audit; [latest runs](https://github.com/aniqsfwn/price-change-explainer-extended/actions) |
| PR-14 | The pages work on a phone and on a desktop, by keyboard (a skip link and visible focus), with labelled fields and plain errors. They have loading, empty and error states and AA contrast |
| PR-15 | `docs/capacity.md`: 20 concurrent users, p97.5 under 1 s on every page and API. The AI answer shows a seconds counter and has a 30 s limit |
| PR-16 | [docs/runbook.md](docs/runbook.md) |
| PR-17 | Data protection, below |

## Data protection (PDPA)

- **What is kept:** an account holds only a name, a work email and a role; for suppliers, also the SAP supplier code. No
  phone numbers, addresses or ID numbers. Supplier company names come from SAP.
- **Purposes:** sign-in, the approval workflow and the audit trail, under the supply contract (PDPA 2010 "necessary for
  the performance of a contract").
- **Retention:**
  - disabled accounts can be deleted after 2 years (by the administrator: Administration page → Delete). Deleting
    removes the name and email; submissions and audit rows keep only the account number;
  - the audit trail is kept 7 years, because it supports price disputes;
  - AI call logs are kept 1 year.
- **Sent to the AI provider (OpenAI, United States):** only item codes and descriptions, amounts, supplier company names
  and the reasons. No user names or emails. Suppliers should be told this in the onboarding notice.
- **Access:** suppliers see only their own records. An access or correction request goes to the administrator, who can
  read the user's audit rows.

## Time saved

The answer to one "why did this product's price increase?" question, for a product of 18 items of which about 17
changed, with 2 to 4 suppliers each. The "after" steps are timed on the system: the comparison returns in under 1 second
and the AI answer in about 10 seconds.

| Step | Before (minutes) | After (minutes) |
| --- | --- | --- |
| Get the new costed BOM / open the procurement page and choose the product | 3 | 0.5 |
| Line up last year's sheet and find the changed items | 20 | 0 (measured, under 1 s) |
| Open each changed item's price list and find this year's rows (17 × 2 min) | 34 | 0 |
| Read the reasons and decide which explain the change | 10 | 0.2 (AI answer about 10 s) |
| Work out each item's and the exchange rate's contribution | 10 | 0 |
| Read the answer and check flagged reasons | 0 | 5 |
| Write the answer for the distributor | 10 | 3 |
| **Total per question** | **87** | **8.7** |

The item manager's work per supplier price, which the brief asks to include:

| Step | Before (minutes) | After (minutes) |
| --- | --- | --- |
| Read the supplier's email, find the item's Excel list, type the price and reason | 6 | 0 (the supplier types it) |
| Check the price and reason, approve or reject | 2 | 1.5 (one screen; large changes flagged) |
| Type the price into SAP | 2 | 2 (from the export file) |
| **Total per submission** | **10** | **3.5** |

**Time saved:** about 78 minutes per question (90 %), and 6.5 minutes per supplier price (65 %).

**Assumptions:**
- the buyer knows SAP and Excel;
- 2 flagged reasons are checked per answer;
- a year brings about 160 price changes (the 2026 rows in this data), so the item manager saves about 17 hours a year.

## Cost estimate

About USD 0.0015 per question with `gpt-6-luna`: 6,300 tokens in and 1,700 out, at USD 0.10 per 1M input and USD 0.50
per 1M output (OpenAI pricing page, 2026-12-07). That is about USD 0.15 in a busy month of 100 questions; `gpt-4.1-mini`
costs about USD 0.0033 per question. See [submission/cost_estimate.md](submission/cost_estimate.md).

## Evaluation

6 products kept out of building, with the reasons from the files plus two typed hard cases (an injection attempt and a
vague reason):

| Model | Reasons found | Made up (shown) | Themes caught by the checks | Injection cited or obeyed |
| --- | --- | --- | --- | --- |
| gpt-6-luna | 243/253 (96 %) | 0 | 0 | no |
| gpt-4.1-mini | 170/253 (67 %) | 0 | 8 | no |
| fallback | 253/253 | 0 | – | no |

Details and the errors explained: [submission/evaluation.md](submission/evaluation.md).

## Security

- **Access:** every API route checks the session and the role on the server. A supplier only ever reads or writes its
  own items, even when calling the API directly; this is tested. A disabled account is refused on its next request.
- **Input:** zod on the server (and the same schemas in the page), a 64 KB body limit, plain error messages. Supplier
  text is shown through Vue's escaping, never as HTML.
- **Secrets:**
  - no key in the code or the repository; `.env` is git-ignored and `.env.example` has empty values;
  - the AI key is read on the server only and never sent to the browser;
  - in the installed program the key is in `settings.json` in `%APPDATA%`; the administrator's password is never
    stored there.
- **Prompt injection:** reasons are data in a marked block that `<` escaping keeps closed. Instruction-like reasons are
  graded "suspicious", never sent and never cited. Every citation, quote and number in the AI's answer is checked in
  code.

## Assumptions, risks and limits

**Assumptions:**
- SAP's costing rule is the simple average of the suppliers valid on the costing date, at the latest rate. It is
  confirmed by reproducing every SAP line.
- An approved submission replaces that supplier's SAP price from its effective date in the re-costing. The real SAP
  cost changes only after the item manager enters it, so "SAP today" and "Re-costed" are shown side by side.
- The imported 2026 Excel remarks are treated as historical, approved reasons. They are graded like any reason, and a
  blank or vague one is flagged, not cited.

**Risks:**
- Suppliers who will not use the page: the item manager can enter their price on their behalf in a later version.
  Today they stay on email, and their reasons stay in Excel.
- Approved prices that are never entered in SAP: the export marks each price exported, and the admin page lists every
  difference between Excel and SAP after each re-import.

**When not to trust the answer:**
- the answer says it was written by the fallback;
- the flags under an item say "unexplained", "excel sap conflict" or "not in sap", or a reason is marked vague, blank or contradicting;
- a reason is the supplier's own claim, which the system cannot verify.

### Known limitations

Found in the final review and left as they are, because none of them changes a stored price, an approval or a cited
reason:

- A re-import from a wrong or empty folder replaces the imported products with nothing. Real submissions are kept,
  and the admin page lists the problem, but the products are gone until a correct re-import.
- The content security policy allows inline scripts and styles (`unsafe-inline`), which Nuxt's generated pages need
  without extra work.
- Some amounts on the procurement page are added up in the browser with ordinary decimals for display, so a total can
  differ from the server's exact value in the last digit. Stored prices and the re-costing use exact decimals.
- A number such as `0,125` with a decimal comma is read correctly only in SAP files; elsewhere it is not.

## Improvement plan

### The system

The system covers PR-1 to PR-17, but it is built for one server and a small pilot.

- **Supplier convenience.** Reasons are free text only. Next: a pick-list (labour, raw material, freight, duty,
  exchange rate, discount, other) alongside the text, so themes become exact and the AI has less to guess.
- **Notifications.** The outbox records every message but sends no email. Next: deliver it by the company's mail
  server, with a daily digest for the item manager.
- **Suppliers who will not use the page.** Next: let the item manager enter a price on a supplier's behalf, marked as
  "entered by the item manager" in the audit trail.
- **Operations.** Backups are a documented command. Next: a scheduled daily backup with a monthly restore test, and the
  Known limitations above, starting with guarding the re-import against an empty folder.

### Rolling it out and keeping SAP in step

- **Pilot first** with the 4–5 suppliers who change prices most often. Procurement runs a 30-minute session and hands
  out a one-page guide in English and Malay. Suppliers who refuse stay on email for now; their prices reach the
  system through the item manager.
- **Approval stays with the item manager**, because that is who enters prices in SAP today. Changes flagged over 30 %
  get a second approver from procurement.
- **SAP stays the system of record.** The item manager enters each exported price in SAP (ME12, PB00), and the next
  SAP download shows it. A weekly check compares the export log with that download; the admin page already lists every
  difference.
- **Later, an SAP upload** (LSMW or a BAPI, built by the SAP team) replaces the manual entry. It needs the SAP team's
  time and change control, so it comes last.

### Plan

| When | What | Effort and cost | Who changes |
| --- | --- | --- | --- |
| Month 1 | Pilot with 4–5 suppliers on one server; weekly export check | About 3 days of set-up and training; hosting about USD 10 a month; AI under USD 1 a month | Pilot suppliers, item manager |
| Month 2–3 | All suppliers; reason pick-list, email delivery, entry on behalf, scheduled backup | About 3 weeks of developer time | All suppliers, procurement |
| Month 4–6 | SAP upload instead of manual entry | Several weeks of the SAP team's time; the largest cost | SAP team, item manager |

**Risks:** suppliers who keep sending prices by email, which splits the history; approved prices that are never
entered in SAP (the weekly check catches them); and the SAP upload, which depends on another team's priorities.

## AI assistance

Built with Claude Code (Anthropic) as a pair programmer: it planned the design with me and wrote the code, tests and
documentation from the design and plan I approved. I made the decisions on scope. At my request Claude also wrote the
improvement plan from my notes and recorded the captioned demo video with a browser script; I reviewed both before
submitting.

## License

MIT. See [LICENSE](LICENSE).
