# MedPOS — Pharmacy POS & Management System

A complete, offline-first pharmacy point-of-sale and management desktop app for **macOS** and **Windows 11**, built from a single codebase.

- **Shell:** Electron
- **Frontend:** React 18 + Vite + Tailwind CSS (Lucide icons, hand-rolled SVG charts)
- **Backend:** Express embedded in the Electron main process, on a dynamic localhost port
- **Database:** SQLite via better-sqlite3 — one local file per installation, fully offline
- **Printing:** A4 HTML/CSS invoices via `window.print()` (Pakistani pharmacy format with DRAP warranty footer)

## Quick start

```bash
npm install
npm run dev          # Vite + Electron (desktop app)
```

Log in with **admin / admin123** — you'll be required to set a new password on first login.

Other scripts:

| Script | What it does |
| --- | --- |
| `npm run dev` | Full desktop app (Vite dev server + Electron) |
| `npm run dev:web` | Browser-only dev: API on :5178 + Vite on :5173 (no Electron) |
| `npm run dev:server` | API server alone (data in `./devdata`) |
| `npm run build:mac` | `.dmg` installer for macOS (x64 + arm64) — run on macOS |
| `npm run build:win` | `.exe` NSIS installer for Windows (x64) — run on Windows |
| `npm run build:all` | Both installers |

## Modules

Dashboard (live KPIs, charts, alerts, notification bell) · Point of Sale (FIFO batches, 4 payment methods, ledger balance blocking, F2/F3/F10/ESC shortcuts) · A4 Sale Invoice · Medicines · Stock (stock-in, low stock, expiry report, audited adjustments) · Purchases (PO → receive to stock) · Suppliers · Customers · Client Ledger (statements, credit limits, manual credit/debit) · Expenses (categories, salary shortcut, receipts) · Workers (HR records, documents, photos) · Attendance (daily marking + monthly report with salary calculation) · Sales Orders (draft → confirmed → processing → dispatched → delivered; stock deducts at dispatch) · File Manager (folders, tags, previews, drag-and-drop) · Reports (6 printable reports) · Activity Logs (automatic audit trail with before/after diff, CSV export, purge) · User Management (admin/custom roles, per-module full/read-only/none permissions, sales-rep mode) · Settings (pharmacy profile, logo, invoice prefix, thresholds)

## Data locations

| What | Where |
| --- | --- |
| Database | `app.getPath('userData')/medpos_data.db` |
| Uploaded files | `app.getPath('userData')/files/` |
| Daily backups (last 30) | `Desktop/MedPOS_Backup/medpos_backup_YYYY-MM-DD.db` |

A silent daily backup runs on every app launch; it skips if today's backup already exists.

## Conventions

- Document numbers reset daily: `INV-YYYYMMDD-XXXX`, `PO-YYYYMMDD-XXXX`, `SO-YYYYMMDD-XXXX`
- Ledger balance: positive = customer credit (CR, green); negative = customer owes (DR, red).
  **Ledger** payment blocks checkout beyond balance + credit limit; **Credit** payment posts the debit without blocking.
- All API responses: `{ success: true, data }` or `{ success: false, error }`
- Every write is logged to `activity_logs` via a shared `logActivity()` helper (admin-only viewer).

## Packaging notes

`electron-builder` generates platform icons from `assets/icon.png` automatically. Native module
(`better-sqlite3`) is rebuilt for Electron by electron-builder (`npmRebuild: true`) and unpacked
from asar. Build the `.dmg` on macOS and the `.exe` on Windows (cross-building installers is not
supported by Apple/NSIS tooling).
