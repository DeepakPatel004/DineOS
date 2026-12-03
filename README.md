# DineOS — Multi-Outlet Restaurant POS, KDS, Inventory & Billing

Full-stack, tablet-first restaurant POS, floor & table management, Kitchen Display System (KDS), recipe-driven stock ledger, and billing system built for **Urban Fork** across **Chandigarh (`CHD`)** and **Mohali (`MOH`)**.

---

## Tech Stack

- **Frontend (`frontend/`):** React 19, TypeScript, Vite (`--port=3000`, PWA via `vite-plugin-pwa`), Tailwind CSS v4, TanStack Query, Motion (`motion/react`), Lucide Icons
- **Backend (`server/`):** Node.js (`>=20`, ES Modules), Express 4, `pg` (parameterized SQL queries & row-locked transactions), Zod, JWT (`jsonwebtoken`), `bcrypt`, `decimal.js`
- **Database (`server/migrations/`):** PostgreSQL 15+ (`001`–`015` ordered SQL migrations, state-machine triggers, partial unique indexes, reconciliation views)
- **Testing (`server/tests/`):** Vitest + Supertest (`10` test suites, `59` integration & concurrency tests)

---

## Quick Start (Local Development)

### Prerequisites
- **Node.js** `>= 20` and `npm`
- **PostgreSQL 13+** (or Docker Desktop for the bundled Postgres 15 container)

### 1. Start PostgreSQL
From the repository root:
```bash
docker compose up -d
```
This starts `dineos-postgres` on `localhost:5432` (`user: postgres`, `password: postgres`, `db: dineos`).

> If running integration tests (`npm test`), ensure your test database (`dineos_test`, configured via `TEST_DATABASE_URL`) also exists in PostgreSQL before running tests — tests reset/reseed `TEST_DATABASE_URL`.

### 2. Configure, Migrate & Start Backend (`http://localhost:4000`)
```bash
cd server
npm install
cp .env.example .env
```

Review `server/.env`:
- `DATABASE_URL` — PostgreSQL connection string (`postgresql://postgres:postgres@localhost:5432/dineos`)
- `TEST_DATABASE_URL` — separate database used exclusively by Vitest (`postgresql://postgres:postgres@localhost:5432/dineos_test`)
- `JWT_SECRET` — random secret of at least 16 characters (32+ recommended)
- `CORS_ORIGIN` — `http://localhost:3000` (frontend dev origin)
- `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET` — optional Razorpay test-mode keys (`rzp_test_...`)
- `CLOUDINARY_URL` — optional Cloudinary dish image upload config (`cloudinary://api_key:api_secret@cloud_name`)

Apply migrations, seed demo data, and start the backend API:
```bash
npm run migrate
npm run seed
npm run dev
```
Verify backend health at `http://localhost:4000/api/health`.

> Note: `npm run start` runs `node src/server.js` without auto-restart; use `npm run dev` (`node --watch src/server.js`) during active development.

### 3. Configure & Start Frontend (`http://localhost:3000`)
Open a second terminal from the repository root:
```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```
The app runs at **`http://localhost:3000`** (`vite --port=3000 --host=0.0.0.0`). When `VITE_API_BASE_URL` is left empty in `frontend/.env`, Vite automatically proxies `/api/*` requests to `http://localhost:4000` (`frontend/vite.config.ts`).

---

## Seeded Demo Accounts & Quick Role Switching

Default demo credentials created by `npm run seed` (`server/seed/seed.js`):

| Role | Email | Password | Outlet Scope | Screen Lock PIN |
| --- | --- | --- | --- | --- |
| `SUPER_ADMIN` | `superadmin@urbanfork.in` | `SuperAdmin@2026` | Chandigarh & Mohali + Role Switcher | — |
| `BRAND_ADMIN` | `admin@urbanfork.in` | `DineOS@2026` | Brand-wide (Chandigarh & Mohali) | — |
| `OUTLET_STAFF` | `staff.chd@urbanfork.in` | `DineOS@2026` | Chandigarh (`CHD`) only | `1111` |
| `KITCHEN_STAFF` | `kitchen.chd@urbanfork.in` | `DineOS@2026` | Chandigarh (`CHD`) only | `2222` |
| `OUTLET_STAFF` | `staff.moh@urbanfork.in` | `DineOS@2026` | Mohali (`MOH`) only | `3333` |
| `KITCHEN_STAFF` | `kitchen.moh@urbanfork.in` | `DineOS@2026` | Mohali (`MOH`) only | `4444` |

> Tip: Sign in as `superadmin@urbanfork.in` to use the built-in **Switch Role** drawer across POS, Kitchen, and Brand Admin accounts directly in the browser, or open multiple browser windows to test multi-staff concurrency simultaneously.

---

## Key Capabilities & Operational Guarantees

- **Interactive Floor & Layout Management:**
  - Drag-and-drop floor plan (`FloorScreen` / `TableLayout`) with bounds & 20px chair-clearance overlap checks, per-shape seating multiples (`round`, `square`, `booth`, `rectangle`), floor-scoped table numbers (`UNIQUE (outlet_id, floor_name, table_number)` via migration `015`), dine-in table locking (`409 TABLE_OCCUPIED`), and takeaway orders.
- **POS Ordering & Billing Lifecycle:**
  - Incremental KOT creation (`Idempotency-Key` protected), unsubmitted draft edits & full draft clear, unready KOT item cancellations with reason, empty takeaway deletion, item/category percentage discounts scoped brand-wide or per outlet, Admin-only bill discounts, split `CASH` / `UPI` / Razorpay payments, and bill freeze protection once payment begins (`409 BILL_FROZEN`).
  - **KOT & Price/Recipe Immutability:** `order_line` snapshots price, GST rate, and dish name while `kot_recipe_snapshot` freezes ingredient quantities at KOT submission time; post-KOT menu, price, discount, or recipe changes never alter previously submitted KOTs. Adding more portions after sending a KOT or after a menu update creates a new line at the current live price.
- **Kitchen Display System (KDS) & Kitchen Pantry:**
  - Strict zero-pricing kitchen view (`NEW`, `PREPARING`, `READY` rails + `History` window filters) where `READY` tickets remain visible until the order bill is paid and closed (`o.status = 'CLOSED'`).
  - Live **Pantry** drawer showing ingredient on-hand stock, `NEW` KOT reservations, and remaining portion capacity per active dish.
- **Recipe-Driven Inventory & Concurrency Control:**
  - All `33` seeded ingredients and `23` default dish recipes sync across **Admin Menu**, **Admin Stock -> Recipes**, **Kitchen Pantry**, and **POS Menu**.
  - `Send to Kitchen` (`enforceStockCheck: true`) and draft item additions serialize via deterministic PostgreSQL `FOR UPDATE` locks on `outlet_inventory_balance` against `balance - promised_in_new_kots`, preventing multi-account overselling.
  - Stock is deducted atomically once when a KOT transitions `NEW -> PREPARING`, reversed via `CANCEL_REVERSAL` if a `PREPARING` item is cancelled before `READY`, and threshold alerts can be configured per outlet or globally.
- **Multi-Account Isolation & Live Session Sync:**
  - Cross-outlet access returns `404`; admin deactivation/outlet reassignment invalidates auth cache immediately and logs out open idle/active client sessions cleanly while preserving existing orders & KOTs for outlet peers to complete.

---

## Project Structure

```text
server/
  migrations/                  # Ordered PostgreSQL SQL migrations (001–015)
  seed/                        # Idempotent seed & reset script (seed.js)
  src/
    app.js                     # Express application factory & API router mounting
    server.js                  # HTTP server bootstrap & graceful shutdown
    config/env.js              # Zod-validated environment configuration
    common/                    # Auth middleware, pg pool/migrations, AppError, idempotency, money, Cloudinary storage
    modules/
      health/                  # GET /api/health
      auth/                    # Login, logout, /me, role impersonation switcher, lock PIN verify/update
      outlets/                 # Outlet CRUD & outlet-scoped metadata
      users/                   # Staff CRUD, outlet assignments, safe deactivation, audit logs
      menu/                    # Categories, items, discounts, Cloudinary uploads, outlet availability & stock check
      tables/                  # Floors, table layout geometry, derived occupancy & live bill totals
      orders/                  # Dine-in/takeaway orders, draft mutations, incremental KOT, stock concurrency guard
      kitchen/                 # Price-free KDS queue, Pantry snapshot, atomic PREPARING deduction & READY updates
      billing/                 # Tax invoice calculation, order discounts, split Cash/UPI/Razorpay & closure guard
      inventory/               # Ingredients, per-outlet thresholds, ledger + balanceAfter, recipes, reconciliation
      dashboard/               # Brand revenue, top items, payment splits & staff performance metrics
  tests/                       # Vitest + Supertest integration & multi-account concurrency test suite

frontend/
  src/
    App.tsx                    # Session restoration, live session sync, role routing & toast notifications
    layouts/                   # Tablet-friendly AppShell, TopHeader & responsive Sidebar
    features/
      auth/                    # Login screen & Super Admin role switcher
      floor/                   # Interactive SVG floor canvas, Admin layout editor & table order drawer
      orders/                  # 3-pane tablet POS menu, cart, KOT cancellation, split billing & Razorpay checkout
      kitchen/                 # Touch KDS board, sound alerts, urgency indicators & Pantry drawer
      menu/                    # Brand catalog manager, scoped discounts & inline dish Recipe editor
      inventory/               # Multi-outlet stock matrix, queued KOT breakdown, ledger & recipe editor
      dashboard/               # Revenue KPIs, Outlet management, Staff Performance, Staff CRUD & Audit History
```

---

## Scripts Reference

### Backend (`cd server`)
| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Express API on port `4000` with file watch |
| `npm start` | Start Express API (`node src/server.js`) |
| `npm run migrate` | Run pending SQL migrations in `server/migrations/` |
| `npm run migrate:status` | Inspect applied vs pending SQL migrations |
| `npm run seed` | Run idempotent database seed (`server/seed/seed.js`) |
| `npm run db:reset` | Drop/recreate schema, migrate, and reseed (`non-production`) |
| `npm test` | Run full Vitest + Supertest suite against `TEST_DATABASE_URL` |

### Frontend (`cd frontend`)
| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Vite dev server on `http://localhost:3000` |
| `npm run lint` | Run TypeScript typecheck (`tsc --noEmit`) |
| `npm run build` | Build production bundle (`frontend/dist`) with PWA service worker |
| `npm run preview` | Preview built frontend locally |
