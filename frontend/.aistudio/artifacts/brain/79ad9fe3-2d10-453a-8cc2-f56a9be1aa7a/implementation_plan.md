# DineOS — Multi-Outlet Role-Aligned Frontend Architecture Plan

Redesign DineOS around clean multi-outlet management, dynamic per-outlet floors and table card grids, independent outlet stock control, and outlet-scoped category/item discounts while enforcing strict operational separation across Brand Admin, Outlet Staff, and Kitchen Staff.

## User Review & Critical Decisions

> [!IMPORTANT]
> All four product decisions below were confirmed during clarification and will govern the implementation:

- **Floor & Table View Style**: Clean **table card grid** with a **Grid / List toggle** (replacing the complex SVG map so dynamically added rooms, floors, and table counts scale effortlessly on tablets).
- **Dynamic Outlet Management**: Brand Admin can **add and edit restaurant outlets** beyond Chandigarh and Mohali (with street/sector address noise removed so outlets read cleanly as Chandigarh, Mohali, etc.), each provisioned with its own floors, tables, stock balances, and availability.
- **Scoped Category & Item Discounts**: Brand Admin can set percentage discounts on **any category** or **any individual dish**, scoped to **all outlets** or a **specific outlet**. Updated effective prices display immediately on POS dish cards for future additions, while **previously submitted KOTs and order lines stay permanently unaffected** via line-level price snapshots.
- **Brand Admin Tablet Navigation**: **Compact sidebar** (`Overview`, `Menu`, `Inventory`, `Floor`) with clean sub-tabs inside Overview (`Revenue`, `Outlets`, `Staff`, `Tax & History`) to keep tablet workspace height and width uncluttered.

---

## 1. Overview & Core Concept

- **What It Does**: Provides three strictly isolated tablet workspaces under one cohesive design system for Urban Fork's restaurant operations—central brand/outlet management for **Brand Admin**, fast dine-in/takeaway POS and split billing for **Outlet Staff**, and price-free live ticket preparation for **Kitchen Staff**.
- **Target Audience & Context**:
  - **Brand Admin**: Manages outlets, custom dining floors/rooms, table counts/capacities, master menu, shared dish imagery, outlet-scoped discounts, independent outlet inventory & recipes, staff assignments, and payment-reconciled revenue.
  - **Outlet Staff**: Operates exclusively within their assigned restaurant outlet to seat tables, create takeaway orders, browse the menu with real-time discounted pricing, submit incremental KOTs, handle pre-ready cancellations, record full/partial/split payments, and close orders.
  - **Kitchen Staff**: Operates exclusively within their assigned restaurant's kitchen queue (`NEW` → `PREPARING` → `READY`) with 5-second auto-refresh, item preparation notes, and shift history.
- **Key Value**: Eliminates cross-role leakage, removes hardcoded venue assumptions (Patio, Bar, Sector 26, Phase 7), and gives every restaurant outlet independent floor plans, table arrangements, inventory ledgers, and promotional pricing.

---

## 2. User Experience & Visual Design

### Key User Flows

1. **Brand Admin — Outlet & Dynamic Floor Setup**
   - Opens **Overview → Outlets** to view Chandigarh, Mohali, or add a new outlet (name, city, code, active status). Every outlet starts with a single **Main Dining** floor.
   - Opens **Floor** (Layout & Capacity mode), selects any restaurant outlet right from the top bar or inline outlet switcher, and sees ONLY architectural layout data (zero live occupancy, guest counts, timers, or bill amounts).
   - Clicks **+ Add Floor / Room** to create a custom-named room for that specific outlet (e.g., *First Floor*, *VIP Room*, *Roof Deck*), rename existing floors, or remove empty custom floors.
   - Uses the **Number of Tables** `-` / `+` stepper or **+ Add Table** to change table count for that floor, and taps any table card to edit its **table number**, **seating capacity (2–10)**, and **table type**.

2. **Brand Admin — Scoped Menu Discounts & Outlet Availability**
   - Opens **Menu** to manage categories, dishes, shared dish photos, GST rates, and per-outlet availability toggles (dynamically covering all outlets).
   - Sets a discount on **any category** or **any individual dish** and chooses its scope: **All Outlets** or a **specific outlet** (e.g., Chandigarh only).
   - Sees live regular price (struck through) alongside the new effective price. Any already-submitted KOTs or existing order lines keep their original snapshotted price untouched.

3. **Brand Admin — Independent Per-Outlet Inventory & Recipes**
   - Opens **Inventory** and selects the target restaurant outlet directly in the Inventory header bar (synced with active outlet).
   - Views and adjusts stock balances strictly for that outlet (restock additions, reasoned manual adjustments with non-negative guard, low-stock highlights, and outlet-specific movement history), plus manages central dish recipes (snapshotted immutably when KOTs are submitted).

4. **Outlet Staff — Fast Tablet Table Grid & POS Workflow**
   - Signs in (locked strictly to their assigned outlet) and lands on **Floor & Tables**, showing the outlet's configured floors/rooms (starting with *Main Dining* plus any Admin-added rooms) as a crisp **table card grid** with a **Grid / List toggle**.
   - Taps an **Available** card → confirms guest count → starts Draft order → jumps to **Orders POS** to add dishes (showing effective discounted prices if active for this outlet), attach kitchen notes, and tap sticky **Send to Kitchen** (sending only unsubmitted quantities as incremental KOTs).
   - Cancels eligible items (`NEW` or `PREPARING`, never `READY` or frozen bills) with quantity + mandatory reason (auto-reversing stock if already cooking).
   - Opens **Billing & Split Payment** (optional order-level discount frozen after first payment, multi-method UPI/Cash/Card payments, closes order and releases table only when all active KOTs are `READY` and balance is `₹0.00`).

5. **Kitchen Staff — Minimal Price-Free KDS**
   - Signs in (locked strictly to their assigned outlet) and sees only **Kitchen Display** (`Live Queue`: `NEW`, `PREPARING`, `READY` + `History`), zero prices, 5-second auto-refresh, atomic stock deduction on **Start Preparing** (staying `NEW` with clear shortage error if stock is insufficient), and **Mark Ready**.

### Visual Identity & Theme

- **Aesthetic Direction**: Clean, high-craft hospitality operations software—pure white primary workspace, restrained cool-grey structural contrast, zero generic SaaS clutter, zero developer/backend jargon.
- **Color Palette & Semantic Tokens**:
  - Canvas & Surfaces: Pure white (`#FFFFFF`) primary workspace, cool light grey (`#F5F6F8`) structural strips, crisp hairline borders (`#E5E7EB`).
  - Typography: Charcoal ink (`#202124`) primary text, slate grey (`#737780`) secondary metadata.
  - Accent & Semantic States (always paired with explicit labels & icons, never color-only):
    - Primary Action: Burnt coral (`#E85D35`)
    - Available / Ready / Healthy Stock: Restrained green (`#1E8E5A`)
    - Occupied / Active Service: Soft coral (`#E85D35`)
    - Billing Pending / Low Stock Warning: Restrained amber (`#C97A10`)
- **Typography & Tabular Discipline**: `Plus Jakarta Sans` for headings and table numbers, `DM Sans` for compact readable body controls, `JetBrains Mono` with `tabular-nums` for all prices, seat counts, timestamps, and stock quantities.
- **Tablet & Rotation Ergonomics**: Built for landscape tablets (`1024×768+`) and seamlessly responsive in portrait (`768×1024`) with ≥44px–48px touch targets, single-elevation flat borders (no nested card sandwiches), slide-over drawers on portrait, and zero horizontal clipping.

### Interactive Feedback & States

- Every operational screen supports loading, empty, error with retry, disabled states, and non-blocking action toasts settling in ≤200ms.
- Strict session isolation: no in-session role switching; users must sign out back to the Staff Sign In screen to log into another role or account.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1: Table Card Grid with List Toggle over SVG Floor Map**
  - *Chosen Approach*: Render clean, structured table cards in a responsive grid (with an optional compact List toggle) for both Outlet Staff (live status cards) and Brand Admin (neutral layout & capacity cards).
  - *Why*: When Admin adds custom floors/rooms or changes table counts from 4 to 18 on any restaurant, a responsive grid adapts immediately with zero coordinate collisions, superior touch legibility on rotated tablets, and fast scanning during dinner rush.
  - *Alternatives Considered*: Keeping fixed-coordinate SVG room plans with hardcoded fixtures (Patio, Bar, Street Facade)—rejected because dynamic rooms and variable table counts break static SVG coordinates.

- **Decision 2: Strict Separation of Live Service Data from Admin Layout View**
  - *Chosen Approach*: Admin's Floor workspace displays only restaurant/floor configuration (outlet selector, room tabs + Add/Rename/Delete floor, Number of Tables stepper, total seats, and neutral table cards). All live service indicators (Available/Occupied/Billing Pending colors, guest counts, timers, running totals, takeaway/order buttons) are completely omitted for Admin.
  - *Why*: Aligns each workspace cleanly with real restaurant roles—Admin configures space and capacity; Outlet Staff runs live dining service.

- **Decision 3: Outlet-Scoped Category & Item Discounts with Line-Level Price Snapshots**
  - *Chosen Approach*: Store scoped discount rules (percentage + outlet scope: `ALL` or specific `outletId`) at both Category and Menu Item levels (item-level rule takes precedence over category-level rule for the matching outlet). When Outlet Staff adds an item to an order, the store computes and freezes the effective discounted unit price on that order line (`unitPriceSnapshot`, `basePriceSnapshot`, `appliedDiscountPercent`).
  - *Why*: Guarantees new orders immediately reflect Admin's latest promotional price for that restaurant while ensuring previously sent KOTs and existing customer bills are never retroactively altered.

- **Decision 4: Per-Outlet Inventory Isolation & Explicit Outlet Context**
  - *Chosen Approach*: Place an explicit restaurant selector directly in both **Inventory** and **Floor Layout** headers (synced with Admin's selected outlet) and initialize independent stock balances whenever a new outlet or ingredient is created.
  - *Why*: Makes it immediately obvious which restaurant's stock or floor layout Admin is editing and guarantees zero accidental cross-outlet stock mixing.

---

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

### Architecture & Component Hierarchy

```text
┌────────────────────────────────────────────────────────────────────────────┐
│                              DineOS Shell                                  │
│  ┌──────────────┐  ┌────────────────────────────────────────────────────┐  │
│  │ Compact Rail │  │ Topbar (Brand · Active Outlet · Shift · Profile)   │  │
│  │ (Role-Scoped)│  ├────────────────────────────────────────────────────┤  │
│  │              │  │                                                    │  │
│  │  ADMIN       │  │  • Overview Workspace                              │  │
│  │  • Overview  │  │    [Revenue | Outlets | Staff | Tax & History]     │  │
│  │  • Menu      │  │  • Menu Workspace                                  │  │
│  │  • Inventory │  │    [Categories + Scoped Discounts | Dishes + Img]  │  │
│  │  • Floor     │  │  • Inventory Workspace (Per-Outlet Switcher)       │  │
│  │              │  │    [Outlet Stock | Dish Recipes | Movement Log]    │  │
│  │  OUTLET      │  │  • Floor Layout Workspace (Admin Blueprint Mode)   │  │
│  │  • Floor     │  │    [Outlet Switch | Dynamic Rooms | Card Grid]     │  │
│  │  • Orders    │  │                                                    │  │
│  │              │  │  • Outlet Floor Workspace (Live Service Grid)      │  │
│  │  KITCHEN     │  │    [Rooms | Status Bar | Live Cards | Takeaway]    │  │
│  │  • Kitchen   │  │  • Orders POS Workspace                            │  │
│  │              │  │    [Open Orders | Discounted Menu | Cart & Bill]   │  │
│  │              │  │                                                    │  │
│  │              │  │  • Kitchen KDS Workspace (Price-Free, 5s Poll)     │  │
│  │              │  │    [Live Queue: NEW | PREPARING | READY | History] │  │
│  └──────────────┘  └────────────────────────────────────────────────────┘  │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     │ TanStack Query + API / Operations Store
┌────────────────────────────────────▼───────────────────────────────────────┐
│                   Central Multi-Outlet State & Domain Rules                │
│  • Outlets (Chandigarh, Mohali, + Admin-created outlets; active/inactive)  │
│  • Floors/Rooms per Outlet (Starts with Main Dining; add/rename/remove)    │
│  • Tables per Floor (Unique table numbers per outlet, capacity, shape)     │
│  • Master Menu + Shared Dish Images + Outlet Availability                  │
│  • Scoped Discounts (Category & Item level · All Outlets or Specific)      │
│  • Per-Outlet Ingredient Stock + Append-Only Movement Log + Recipes        │
│  • Orders + Immutable KOT Price/Recipe Snapshots + Split Payments          │
└────────────────────────────────────────────────────────────────────────────┘
```

### Data Model & State Rules

- **Outlets**: Clean names (`Chandigarh`, `Mohali`, plus Admin-created outlets) with code, city, active flag, and shift window—zero hardcoded street/sector clutter. Adding an outlet provisions a default `Main Dining` floor with starter tables, copies menu availability defaults, and initializes zero/opening stock records per ingredient.
- **Dynamic Floors / Rooms**: Each outlet starts with **Main Dining** only (Patio and Bar removed). Admin can create custom rooms (e.g., *First Floor*, *Private Room*, *Terrace*) with custom names, rename them, or delete empty rooms (blocking deletion if it is the outlet's last floor or contains active orders).
- **Discount Resolution & Immutability**:
  - Each `MenuCategory` and `MenuItem` holds an outlet-scoped discount rule (`percent`, `scope: 'ALL' | outletId`).
  - Helper `getEffectiveItemPricing(itemId, outletId)` resolves the live regular price, active discount percentage (item discount overrides category discount if set for that outlet), and rounded effective price.
  - When `addItemToOrder` runs, a new order line snapshots `basePrice`, `appliedDiscountPercent`, effective `unitPrice`, and `gstRate`. If an existing line already has submitted KOT units and the price/discount has since changed, adding more of that dish creates a fresh draft order line at the new effective price so previously submitted KOTs remain 100% untouched.
- **Per-Outlet Inventory**: Every ingredient maintains an `outletBalances[outletId]` map and every movement entry is tagged with `outletId`. Adding a new ingredient initializes balances across all existing outlets; adding a new outlet initializes balances across all ingredients.
- **Audit / Activity History**: Overview's **Tax & History** sub-tab surfaces tax configuration alongside chronological operational history (menu/discount updates, stock adjustments, outlet/floor changes, and order closures) scoped by outlet.

### Interactive Component & State Mapping

- **Admin Outlet Manager (Overview → Outlets)**: Create/edit outlet modal (Name, City, Code, Active toggle), outlet summary cards showing floor count, total seats, assigned staff count, and quick jump to edit that outlet's Floor Layout or Stock.
- **Admin Floor Layout Screen**: Inline Outlet selector → Floor/Room tab strip with `+ Add Floor`, inline rename/delete room control → `Number of Tables` `-`/`+` stepper & `Total Capacity` counter → Grid / List toggle → Neutral table cards → Slide-over/docked Table Layout Editor (Table Number, Seating Capacity 2–10, Table Type, Save / Remove).
- **Admin Menu Screen**: Category list with Enable/Disable toggle & per-category discount scope (`All Outlets` or specific outlet + `% off`) → Dish table showing shared photo, Regular vs Effective price per selected preview outlet, dynamic per-outlet availability toggles for every outlet, and Edit Dish modal with item-level scoped discount (`All Outlets` or specific outlet + `% off`), price, GST, and image upload/preview.
- **Admin Inventory Screen**: Prominent inline **Outlet Selector** bar synced with the active outlet → Tabs for `Stock` (Add Ingredient modal, Restock, Manual Adjust with reason, Low-stock filter), `Recipes` (dish selector + ingredient quantity editor), and `History` (per-outlet movement ledger filtered by type/search).
- **Outlet Staff Floor & POS**: Floor card grid (showing live Available / Occupied / Billing Pending cards with icons + labels, guest counts, timers, running amounts) + List toggle + New Takeaway → Orders POS showing regular strikethrough price + effective discounted price for that outlet, incremental KOT submission, pre-ready partial/full cancellation with reason, order-level billing discount, split payments, and validated order closure.
- **Kitchen Staff KDS**: Price-free 3-column live ticket board (`NEW`, `PREPARING`, `READY`) + `History`, 5-second refresh, atomic stock check & deduction on `Start Preparing`, and `Mark Ready`.
