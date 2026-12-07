# Developing

Users install from the Releases page, and operators follow [docs/runbook.md](docs/runbook.md). This page is for
developers.

## Get the code

```powershell
git clone https://github.com/aniqsfwn/price-change-explainer-extended.git
```

To suggest a change, fork the repository, clone your fork, work on a branch and open a pull request.

## Run from source (Windows PowerShell)

Requires Node.js 24 or later (`.nvmrc`) and, for the production deployment, Docker.

1. Copy the settings template and fill in your own values. Never share or commit `.env`:

   ```powershell
   Copy-Item .env.example .env
   ```

   Set `NUXT_APP_SECRET` (32+ random characters), `NUXT_ADMIN_EMAIL`, `NUXT_ADMIN_PASSWORD`, and either
   `NUXT_USE_SAMPLE=true` or `NUXT_EXPORT_DIR` and `NUXT_COMPANY_DIR`.

2. Install, build and start the production build:

   ```powershell
   cd src
   ```

   ```powershell
   npm ci
   ```

   ```powershell
   npm run build
   ```

   ```powershell
   node --env-file=../.env .output/server/index.mjs
   ```

   Open http://localhost:3000. For development with hot reload, run `npm run dev` instead (never for production).

3. Production with Docker, from the repository root:

   ```powershell
   docker compose up --build
   ```

## Tests

From `src/`:

```powershell
npm test
```

```powershell
npm run test:e2e
```

- `npm test` runs vitest:
  - re-costing, validation, permissions, approval, AI checks and backup/restore;
  - the HTTP API against the production build. Build first; otherwise those tests are skipped.
- `npm run test:e2e` runs the Playwright journey. Install the browser once with `npx playwright install chromium`.
- No test calls the AI service: a stand-in model is used.
- CI (`.github/workflows/ci.yml`) runs lint, type check, build, `npm test`, the e2e test and `npm audit` on every push.

## Scripts

From `src/`:

| Command | What |
| --- | --- |
| `node scripts/import.ts <exports> <company_files>` | Re-run the read-only legacy import |
| `node scripts/make-sample.ts <exports> <company_files> ../sample_data` | Cut the sample (products 200004–200006) |
| `node scripts/backup.ts [db] [folder]`, `node scripts/restore.ts <backup> [db] --yes` | Backup and restore |
| `node scripts/create-admin.ts <email>` with `ADMIN_PASSWORD` set | Create or reset an administrator |
| `node scripts/capacity.ts <url>` | 20-user measurement into `docs/capacity.md` |
| `node --env-file=../.env scripts/eval.ts` | Two-model evaluation (uses your key; about USD 0.03) |

## Build the installer

On Windows with Inno Setup 6 or 7 installed, from the repository root:

```powershell
powershell -ExecutionPolicy Bypass -File installer\build.ps1
```

- It bundles the local `node.exe`, `.output`, `prompts`, `sample_data` and `installer/launcher.mjs` into
  `build\PriceChangeExplainerExtended-Setup-1.0.0.exe`.
- It refuses to finish if a `.env`, `settings.json` or database file got into the bundle.
- `.github/workflows/release.yml` builds the same installer on a Windows runner when a `v*` tag is pushed, and attaches it to the GitHub Release.
- Test it on a clean Windows machine with no Node.js.

## Working rules

- Work on a branch and merge by pull request; commit small. Write migrations as new numbered entries in
  `server/db/migrations.ts`, and never edit a released one.
- Never commit `.env`, keys, databases, `build/` or the company's files. Before pushing, both of these must print
  nothing:

  ```powershell
  git ls-files | Select-String -Pattern '(^|/)\.env$'
  ```

  ```powershell
  git grep -n -I -E "sk-[A-Za-z0-9_-]{20,}"
  ```

- Scripts run with Node's built-in type stripping, so do not use TypeScript-only syntax that needs transpiling (enums,
  constructor parameter properties).

## Where things live

| To change | Edit |
| --- | --- |
| Pages | `src/app/pages/`, `src/app/assets/main.css` |
| Validation rules (page and server) | `src/shared/schemas.ts` |
| Who may call what | `requireRole(...)` in each `src/server/api/**` file; `src/server/utils/app.ts` |
| Workflow (flag threshold, export layout) | `src/server/services/submissions.ts` |
| Accounts, lockout | `src/server/services/accounts.ts` |
| Legacy file reading | `src/server/legacy/` |
| Costing rule, effects, reason grading | `src/server/costing/` |
| AI prompt and checks | `src/prompts/explain_v1.md` (add `explain_v2.md` and bump `PROMPT_VERSION`), `src/server/ai/explain.ts` |
| Database schema | `src/server/db/migrations.ts` |
| Limits and headers | `src/server/middleware/`, `src/nuxt.config.ts` |
| Installer | `installer/` |
