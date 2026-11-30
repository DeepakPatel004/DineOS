# DineOS — Multi-Outlet Restaurant POS, KDS, Inventory & Billing

Full-stack restaurant POS, Kitchen Display System (KDS), recipe-based inventory ledger, and billing system built for **Urban Fork** across **Chandigarh (`CHD`)** and **Mohali (`MOH`)** outlets.

## Tech Stack

- **Backend:** Node.js (ES Modules), Express.js, `pg` (parameterized PostgreSQL queries), Zod, JWT (`jsonwebtoken`), `bcrypt`, `decimal.js`, Vitest + Supertest
- **Database:** PostgreSQL 13+ (tested on Neon PostgreSQL 18) with SQL migrations (`001`–`008`), triggers, partial unique indexes, and reconciliation views
- **Frontend:** React + Vite, TypeScript, Tailwind CSS, TanStack Query, Lucide Icons, PWA (`vite-plugin-pwa`)

## Project Structure

```text
server/
  migrations/                  # Ordered PostgreSQL SQL migrations (001_... to 008_...)
  seed/                        # Idempotent seed & reset script (seed/seed.js)
  src/
    app.js                     # Express application factory & middleware
    server.js                  # HTTP server bootstrap & graceful shutdown
    config/env.js              # Zod-validated environment configuration
    common/
      auth/                    # JWT signing/verification + role & outlet-isolation middleware
      db/                      # pg Pool, Neon SSL support, transactions, migration runner
      errors/                  # AppError & centralized PostgreSQL guard error mapping
      http/                    # Consistent JSON response wrapper
      idempotency/             # Row-locked idempotency helper (SEND_TO_KITCHEN, PAYMENT)
      middleware/              # Request logger, Zod validator, login rate limiter
      money/                   # decimal.js ROUND_HALF_UP arithmetic
      storage/                 # Dish image URL/upload storage abstraction
    modules/
      health/                  # GET /api/health
      auth/                    # Login, logout, me, server-side lock PIN verify/update
      outlets/                 # Outlet-scoped details & user listings
      users/                   # Brand Admin user management & audit logs
      menu/                    # Global categories/items, images, per-outlet availability
      tables/                  # Floors, derived occupancy, bounds & overlap-checked layout
      orders/                  # Dine-in/takeaway orders, snapshots, incremental KOT & cancel
      kitchen/                 # KDS board, Start Preparing stock deduction, Mark Ready
      inventory/               # Ingredients, outlet stock, signed ledger, recipes, low-stock
  tests/                       # Vitest + Supertest integration & concurrency suite
frontend/                      # Landscape-tablet POS, KDS & Brand Admin React app
```

## Setup & Running Locally

### 1. Backend Setup
```bash
cd server
npm install
cp .env.example .env
```
Configure `server/.env`:
- `DATABASE_URL` — PostgreSQL connection string (Neon or local PostgreSQL 13+)
- `TEST_DATABASE_URL` — separate database for automated tests (tests truncate tables)
- `JWT_SECRET` — random secret of at least 16 characters (32+ recommended)
- `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` — optional Razorpay test-mode keys (`rzp_test_...`)
- `DEMO_MODE` — keep `false` outside local demos

Apply migrations & seed demo data:
```bash
npm run migrate
npm run seed
# Or rebuild & reseed a non-production database in one command:
npm run db:reset
```

Start the backend:
```bash
npm run dev
# Health check: GET http://localhost:4000/api/health
```

Run backend automated tests (against `TEST_DATABASE_URL`):
```bash
npm test
```

### 2. Frontend Setup
```bash
cd frontend
npm install
npm run dev
# Or typecheck & production build:
npm run lint
npm run build
```

## Seeded Demo Accounts

All seeded demo users use password **`DineOS@2026`** (stored as bcrypt hashes in `app_user`):

| Role | Email | Assigned Outlets | Lock PIN |
| --- | --- | --- | --- |
| `BRAND_ADMIN` | `admin@urbanfork.in` | Chandigarh & Mohali | — |
| `OUTLET_STAFF` | `staff.chd@urbanfork.in` | Chandigarh (`CHD`) | `1111` |
| `KITCHEN_STAFF` | `kitchen.chd@urbanfork.in` | Chandigarh (`CHD`) | `2222` |
| `OUTLET_STAFF` | `staff.moh@urbanfork.in` | Mohali (`MOH`) | `3333` |
| `KITCHEN_STAFF` | `kitchen.moh@urbanfork.in` | Mohali (`MOH`) | `4444` |

## Implemented Backend Progress

- **Phase 0:** Express + Neon `pg` pool, Zod validation, SQL migration runner, `GET /api/health`
- **Phase 1:** Migrations `001`–`007` (schema, views, state-machine/immutability/concurrency triggers, reconciliation views) + idempotent seed
- **Phase 2:** Migration `008`, JWT auth, live DB role & `user_outlet` validation, server-side PIN verification, `404` cross-outlet isolation, audit logs
- **Phase 3:** Global menu, dish image storage abstraction, per-outlet availability, floor zones, derived table occupancy, floor-bounds & overlap-safe table layout
- **Phase 4:** Race-safe dine-in table acquisition, takeaway orders, price/tax snapshots, incremental KOTs with `Idempotency-Key` & recipe snapshots, submitted cancellations
- **Phase 5:** KDS board (zero prices exposed), atomic `NEW -> PREPARING` recipe-snapshot stock deduction & insufficient-stock rollback, `CANCEL_REVERSAL` on `PREPARING` cancel, `PREPARING -> READY`
- **Phase 6:** Ingredients, outlet stock balances (`v_outlet_stock`), signed append-only ledger (`inventory_movement`), low-stock alerts, item recipes, ledger reconciliation
- **Upcoming:** Phase 7 (Billing, Discounts, Simulated Payments + Razorpay Test Adapter), Phase 8 (Dashboard), Phase 9 (Frontend Live API Integration & Mock Removal)

## Documented Assumptions & Clarifications (Part I)

- Sample `5%` tax rate on seeded menu items is a demo configuration only.
- Dashboard and sequential counter year boundaries use `Asia/Kolkata` (IST).
- Cross-outlet access returns `404` rather than `403` so resource existence never leaks.
- An item must be explicitly switched on per outlet in `outlet_item_availability` (missing row = unavailable in `v_outlet_menu`).
- Stock is deducted atomically once when a KOT transitions `NEW -> PREPARING` using the submission-time `kot_recipe_snapshot`; cancelling while `PREPARING` posts a positive `CANCEL_REVERSAL` movement.
- Rate limiting is applied strictly to authentication endpoints (`/api/auth/login`, `/api/auth/verify-pin`) so shared outlet Wi-Fi IPs do not throttle active POS/KDS tablets.
- Free-tier Neon PostgreSQL databases scale to zero after idle periods; initial requests after inactivity may experience a short cold-start delay (`connectionTimeoutMillis` is set to `30s`).
- **AI Coding Tools:** Built iteratively with AI engineering assistance for architecture, SQL migrations/triggers, modular Express services, React/SVG floor layout dragging, and Vitest/Supertest verification; all generated code was reviewed and tested directly against PostgreSQL.
