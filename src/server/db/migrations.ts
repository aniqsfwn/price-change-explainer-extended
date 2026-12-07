// Numbered schema migrations. Never edit a released one; add the next number instead.
export const MIGRATIONS: { id: number, name: string, sql: string }[] = [
  {
    id: 1,
    name: 'init',
    sql: `
CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('supplier', 'item_manager', 'procurement', 'admin')),
  supplier_code TEXT,
  password_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  actor_id INTEGER,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT,
  old_value TEXT,
  new_value TEXT,
  reason TEXT,
  request_id TEXT
);
CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_log BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_log BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;

CREATE TABLE import_runs (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  export_dir TEXT, company_dir TEXT, counts TEXT, costing_date TEXT, old_costing_date TEXT
);
CREATE TABLE import_issues (
  id INTEGER PRIMARY KEY, run_id INTEGER, kind TEXT NOT NULL, message TEXT NOT NULL,
  material TEXT, product TEXT, file TEXT, sheet TEXT, row INTEGER
);
CREATE TABLE materials (code TEXT PRIMARY KEY, description TEXT NOT NULL, kind TEXT, uom TEXT);
CREATE TABLE vendors (code TEXT PRIMARY KEY, name TEXT NOT NULL, country TEXT, city TEXT, currency TEXT);
CREATE TABLE rates (currency TEXT NOT NULL, valid_from TEXT NOT NULL, myr TEXT NOT NULL, PRIMARY KEY (currency, valid_from));
CREATE TABLE bom_lines (product TEXT NOT NULL, product_name TEXT, item TEXT, material TEXT NOT NULL, qty TEXT NOT NULL, uom TEXT);
CREATE TABLE costed_lines (
  product TEXT NOT NULL, product_name TEXT, material TEXT NOT NULL, description TEXT,
  qty TEXT NOT NULL, unit_cost TEXT NOT NULL, value TEXT NOT NULL, costing_date TEXT NOT NULL
);
CREATE TABLE conditions (
  vendor TEXT NOT NULL, material TEXT NOT NULL, price TEXT NOT NULL, currency TEXT NOT NULL,
  per TEXT NOT NULL, valid_from TEXT NOT NULL, valid_to TEXT NOT NULL
);
CREATE INDEX conditions_material ON conditions (material, vendor);
CREATE TABLE price_rows (
  id INTEGER PRIMARY KEY, material TEXT NOT NULL, vendor TEXT, supplier_raw TEXT NOT NULL, effective TEXT NOT NULL,
  price TEXT, currency TEXT, per TEXT, remark TEXT, pending INTEGER NOT NULL DEFAULT 0,
  file TEXT, sheet TEXT, row INTEGER
);
CREATE INDEX price_rows_material ON price_rows (material, vendor, effective);
CREATE TABLE old_bom_items (
  product TEXT NOT NULL, product_name TEXT, material TEXT NOT NULL, description TEXT, qty TEXT NOT NULL,
  unit_cost TEXT, value TEXT NOT NULL, costing_date TEXT, file TEXT, row INTEGER
);
CREATE TABLE old_bom_suppliers (
  product TEXT NOT NULL, material TEXT NOT NULL, supplier_raw TEXT, vendor TEXT, currency TEXT,
  price TEXT, per TEXT, rate TEXT
);
CREATE TABLE old_bom_totals (product TEXT PRIMARY KEY, material_cost TEXT NOT NULL, costing_date TEXT, file TEXT);

CREATE TABLE submissions (
  id INTEGER PRIMARY KEY,
  supplier_code TEXT NOT NULL,
  material TEXT NOT NULL,
  price TEXT NOT NULL,
  currency TEXT NOT NULL,
  per TEXT NOT NULL,
  effective_date TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
  flagged_large INTEGER NOT NULL DEFAULT 0,
  change_pct TEXT,
  previous_price TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  submitted_by INTEGER,
  submitted_at TEXT NOT NULL,
  decided_by INTEGER,
  decided_at TEXT,
  decision_reason TEXT,
  exported_at TEXT,
  imported INTEGER NOT NULL DEFAULT 0,
  source_file TEXT, source_sheet TEXT, source_row INTEGER
);
CREATE UNIQUE INDEX one_pending_per_day ON submissions (supplier_code, material, effective_date) WHERE status = 'pending';
CREATE INDEX submissions_supplier ON submissions (supplier_code, submitted_at);

CREATE TABLE ai_calls (
  id INTEGER PRIMARY KEY, at TEXT NOT NULL, user_id INTEGER, product TEXT, model TEXT, prompt_version TEXT,
  input_tokens INTEGER, output_tokens INTEGER, seconds REAL, cost_usd TEXT, valid INTEGER, written_by TEXT,
  problems TEXT, input TEXT, output TEXT
);
CREATE TABLE outbox (
  id INTEGER PRIMARY KEY, at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  to_user INTEGER, subject TEXT NOT NULL, body TEXT NOT NULL
);
`,
  },
  {
    id: 2,
    name: 'password_changed_at',
    sql: `ALTER TABLE users ADD COLUMN password_changed_at TEXT;`,
  },
]
