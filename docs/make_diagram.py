"""Draws docs/architecture.png. Run: python docs/make_diagram.py (needs matplotlib)."""
from pathlib import Path

import matplotlib.pyplot as plt
from matplotlib.patches import FancyArrowPatch, FancyBboxPatch

OUT = Path(__file__).resolve().parent / "architecture.png"
LEGACY, NEW, OUTSIDE, STORE, PEOPLE = "#e8e8e8", "#dbeafe", "#fde7c8", "#e3f4e1", "#f3e8ff"


def box(ax, x, y, w, h, title, lines=(), color=NEW):
    ax.add_patch(FancyBboxPatch((x, y), w, h, boxstyle="round,pad=0.02,rounding_size=0.12", fc=color, ec="#44505f", lw=1.2))
    ax.text(x + w / 2, y + h - 0.2, title, ha="center", va="top", fontsize=9.5, weight="bold")
    for i, line in enumerate(lines):
        ax.text(x + w / 2, y + h - 0.5 - i * 0.25, line, ha="center", va="top", fontsize=7.4)


def arrow(ax, a, b, text="", color="#44505f", dy=0.12):
    ax.add_patch(FancyArrowPatch(a, b, arrowstyle="-|>", mutation_scale=12, lw=1.3, color=color))
    if text:
        ax.text((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + dy, text, ha="center", fontsize=7, color=color)


def main() -> None:
    fig, ax = plt.subplots(figsize=(16, 9.2))
    ax.set_xlim(0, 16)
    ax.set_ylim(0, 9.2)
    ax.axis("off")
    ax.text(8, 8.95, "Price change explainer extended (Scenario 2): architecture, data flow and how SAP stays in step",
            ha="center", fontsize=13, weight="bold")

    box(ax, 0.2, 6.7, 2.9, 1.9, "Suppliers", ["browser, phone or desktop", "sign in, submit price + reason,", "see status"], PEOPLE)
    box(ax, 0.2, 4.5, 2.9, 1.9, "Item manager", ["approve / reject with reason,", "export approved prices,", "enters them in SAP (ME12)"], PEOPLE)
    box(ax, 0.2, 2.3, 2.9, 1.9, "Procurement / admin", ["re-costed product + AI answer;", "accounts, re-import,", "audit trail"], PEOPLE)

    box(ax, 3.7, 1.0, 5.6, 7.6, "Nuxt 4 app (one Node.js process, src/)", [
        "app/pages: login, supplier, manager, admin, procurement",
        "server/middleware: request id + JSON log, 64 KB limit,",
        "  rate limit, start-up gate;  security headers (CSP)",
        "server/api/*: requireRole() on every route,",
        "  supplier rows filtered by the session's supplier",
        "shared/schemas.ts: zod, checked in page AND server",
        "server/services: accounts (argon2id, lockout),",
        "  submissions (idempotency, 30 % flag, approve/reject,",
        "  SAP export file), demo seed",
        "server/costing: SAP rule, re-costing, effects, grading",
        "server/legacy: read-only import job (re-runnable)",
        "server/ai: fallback first, checked AI answer,",
        "  per-user limit, daily cost cap, ai_calls log",
        "server/db: node:sqlite, migrations, audit triggers",
        "/api/health (app + database + migration level)",
    ])

    box(ax, 10.0, 6.6, 2.8, 1.75, "SQLite file (volume)", ["users, submissions (TEXT money),", "imported legacy tables,", "audit_log (append-only),", "ai_calls, outbox"], STORE)
    box(ax, 10.0, 4.2, 2.8, 2.0, "Backups", ["scripts/backup.ts (VACUUM INTO)", "scripts/restore.ts --yes", "tested in ops.test.ts"], STORE)
    box(ax, 10.0, 1.8, 2.8, 2.0, "SAP export files", ["approved_prices_<time>.csv", "SAP condition layout,", "German decimals"], STORE)
    box(ax, 13.3, 6.6, 2.5, 2.0, "OpenAI API", ["server only, key never", "in browser; minimal fields;", "supplier text = data"], OUTSIDE)
    box(ax, 13.3, 3.9, 2.5, 2.4, "Legacy SAP (unchanged)", ["SQL Server: never connected", "EXPORT writes downloads", "ME12: manual price entry"], LEGACY)
    box(ax, 13.3, 1.0, 2.5, 2.5, "Legacy files (read only)", ["exports/: SAP_EXPORT_*.csv,", "SE16_*.txt", "company_files/: price_lists,", "Old Product Bom"], LEGACY)

    for y in (7.6, 5.4, 3.2):
        arrow(ax, (3.1, y), (3.7, y), "HTTPS", dy=0.1)
    arrow(ax, (9.3, 7.4), (10.0, 7.4), "SQL")
    arrow(ax, (9.3, 5.2), (10.0, 5.2), "backup")
    arrow(ax, (9.3, 2.8), (10.0, 2.8), "export")
    arrow(ax, (12.8, 3.2), (13.3, 4.3), "", color="#7a3e9d")
    ax.text(12.0, 3.95, "item manager enters" + chr(10) + "in SAP (ME12)", ha="center", fontsize=7, color="#7a3e9d")
    ax.text(7.6, 0.55, "SAP stays in step: approved price → export file → item manager enters it in SAP → next SAP download → re-import",
            ha="center", fontsize=8, color="#7a3e9d", weight="bold")
    arrow(ax, (14.55, 3.9), (14.55, 3.5), "downloads")
    arrow(ax, (13.3, 2.2), (9.3, 2.2), "read-only import", dy=-0.22)
    arrow(ax, (9.3, 8.5), (13.3, 8.5), "prompt from the server only", dy=0.08)
    ax.plot([13.5, 15.6], [4.3, 4.3], color="#b42318", lw=1.4)
    ax.text(14.55, 4.05, "no database access", ha="center", fontsize=7.2, color="#b42318")
    for x, label, color in ((0.3, "people", PEOPLE), (2.4, "new code", NEW), (4.6, "data kept by the system", STORE),
                            (8.0, "outside service", OUTSIDE), (10.7, "legacy, unchanged / read only", LEGACY)):
        ax.add_patch(FancyBboxPatch((x, 0.05), 0.3, 0.18, boxstyle="round,pad=0.01", fc=color, ec="#44505f"))
        ax.text(x + 0.4, 0.14, label, va="center", fontsize=7.5)
    fig.savefig(OUT, dpi=150, bbox_inches="tight")
    print(f"Wrote {OUT}")


if __name__ == "__main__":
    main()
