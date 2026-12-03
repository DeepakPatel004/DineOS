import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEMO_USER_PASSWORD } from '../seed/seed.js';
import { createApp } from '../src/app.js';
import { createTestPool, getTestDbEnv, prepareTestDatabase } from './helpers/testDb.js';

const env = getTestDbEnv();
const hasTestDb = Boolean(env.databaseUrl);

describe.skipIf(!hasTestDb)('Phase 8 — Brand Admin Dashboard Metrics, Top Items & Reconciliation', () => {
  let pool;
  let app;
  let chdOutletId;
  let mohOutletId;
  let adminToken;
  let chdStaffToken;
  let mohStaffToken;
  let chdKitchenToken;
  let mohKitchenToken;
  let chdT01Id;
  let chdT02Id;
  let mohT01Id;
  let margheritaId;
  let coffeeId;

  beforeAll(async () => {
    pool = createTestPool();
    const summary = await prepareTestDatabase(pool);
    chdOutletId = summary.outlets.CHD;
    mohOutletId = summary.outlets.MOH;
    app = createApp({ env, dbPool: pool });

    const [adminRes, chdStaffRes, mohStaffRes, chdKitchenRes, mohKitchenRes] = await Promise.all([
      request(app).post('/api/auth/login').send({ email: 'admin@urbanfork.in', password: DEMO_USER_PASSWORD }),
      request(app).post('/api/auth/login').send({ email: 'staff.chd@urbanfork.in', password: DEMO_USER_PASSWORD }),
      request(app).post('/api/auth/login').send({ email: 'staff.moh@urbanfork.in', password: DEMO_USER_PASSWORD }),
      request(app).post('/api/auth/login').send({ email: 'kitchen.chd@urbanfork.in', password: DEMO_USER_PASSWORD }),
      request(app).post('/api/auth/login').send({ email: 'kitchen.moh@urbanfork.in', password: DEMO_USER_PASSWORD }),
    ]);

    adminToken = adminRes.body.data.token;
    chdStaffToken = chdStaffRes.body.data.token;
    mohStaffToken = mohStaffRes.body.data.token;
    chdKitchenToken = chdKitchenRes.body.data.token;
    mohKitchenToken = mohKitchenRes.body.data.token;

    const { rows: tables } = await pool.query(
      "SELECT id, outlet_id, table_number FROM dining_table WHERE table_number IN ('T01', 'T02')"
    );
    for (const t of tables) {
      if (t.outlet_id === chdOutletId && t.table_number === 'T01') chdT01Id = t.id;
      if (t.outlet_id === chdOutletId && t.table_number === 'T02') chdT02Id = t.id;
      if (t.outlet_id === mohOutletId && t.table_number === 'T01') mohT01Id = t.id;
    }

    const { rows: items } = await pool.query(
      "SELECT id, name FROM menu_item WHERE name IN ('Margherita Pizza', 'Iced Cold Coffee')"
    );
    for (const item of items) {
      if (item.name === 'Margherita Pizza') margheritaId = item.id;
      if (item.name === 'Iced Cold Coffee') coffeeId = item.id;
    }
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

  it('restricts dashboard routes strictly to BRAND_ADMIN and returns 404 for unknown outletId', async () => {
    const [staffRes, kitchenRes, missingOutletRes] = await Promise.all([
      request(app).get('/api/dashboard/metrics').set('Authorization', `Bearer ${chdStaffToken}`),
      request(app).get('/api/dashboard/metrics').set('Authorization', `Bearer ${chdKitchenToken}`),
      request(app)
        .get('/api/dashboard/metrics?outletId=00000000-0000-0000-0000-000000000000')
        .set('Authorization', `Bearer ${adminToken}`),
    ]);

    expect(staffRes.status).toBe(403);
    expect(kitchenRes.status).toBe(403);
    expect(missingOutletRes.status).toBe(404);
  });

  it('reconciles collected revenue, payment splits, live open counts, top items, and date ranges across outlets', async () => {
    // 1. CHD Closed Order (2x Margherita 299 = 598 + 5% = 627.90) split CASH 300 + UPI 327.90
    const chdClosedCreate = await request(app)
      .post(`/api/outlets/${chdOutletId}/orders`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({
        orderType: 'DINE_IN',
        tableId: chdT01Id,
        guestCount: 2,
        items: [{ menuItemId: margheritaId, quantity: 2 }],
      });
    const chdClosedOrderId = chdClosedCreate.body.data.id;

    const chdKotRes = await request(app)
      .post(`/api/orders/${chdClosedOrderId}/send-to-kitchen`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .set('Idempotency-Key', 'p8-chd-closed-kot');
    const chdKotId = chdKotRes.body.data.kot.id;

    await request(app)
      .patch(`/api/kitchen/tickets/${chdKotId}/status`)
      .set('Authorization', `Bearer ${chdKitchenToken}`)
      .send({ status: 'PREPARING' });
    await request(app)
      .patch(`/api/kitchen/tickets/${chdKotId}/status`)
      .set('Authorization', `Bearer ${chdKitchenToken}`)
      .send({ status: 'READY' });

    await request(app)
      .post(`/api/orders/${chdClosedOrderId}/payments`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({ method: 'CASH', amount: 300 });
    await request(app)
      .post(`/api/orders/${chdClosedOrderId}/payments`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({ method: 'UPI', amount: 327.9 });
    await request(app)
      .post(`/api/orders/${chdClosedOrderId}/close`)
      .set('Authorization', `Bearer ${chdStaffToken}`);

    // 2. MOH Closed Order (1x Iced Cold Coffee 150 + 5% = 157.50) paid via CARD 157.50
    const mohClosedCreate = await request(app)
      .post(`/api/outlets/${mohOutletId}/orders`)
      .set('Authorization', `Bearer ${mohStaffToken}`)
      .send({
        orderType: 'DINE_IN',
        tableId: mohT01Id,
        guestCount: 1,
        items: [{ menuItemId: coffeeId, quantity: 1 }],
      });
    const mohClosedOrderId = mohClosedCreate.body.data.id;

    const mohKotRes = await request(app)
      .post(`/api/orders/${mohClosedOrderId}/send-to-kitchen`)
      .set('Authorization', `Bearer ${mohStaffToken}`)
      .set('Idempotency-Key', 'p8-moh-closed-kot');
    const mohKotId = mohKotRes.body.data.kot.id;

    await request(app)
      .patch(`/api/kitchen/tickets/${mohKotId}/status`)
      .set('Authorization', `Bearer ${mohKitchenToken}`)
      .send({ status: 'PREPARING' });
    await request(app)
      .patch(`/api/kitchen/tickets/${mohKotId}/status`)
      .set('Authorization', `Bearer ${mohKitchenToken}`)
      .send({ status: 'READY' });

    await request(app)
      .post(`/api/orders/${mohClosedOrderId}/payments`)
      .set('Authorization', `Bearer ${mohStaffToken}`)
      .send({ method: 'CARD', amount: 157.5 });
    await request(app)
      .post(`/api/orders/${mohClosedOrderId}/close`)
      .set('Authorization', `Bearer ${mohStaffToken}`);

    // 3. CHD Open Active Order (must NOT inflate collectedRevenue, MUST increment openOrdersCount & pendingKotsCount)
    const chdOpenCreate = await request(app)
      .post(`/api/outlets/${chdOutletId}/orders`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({
        orderType: 'DINE_IN',
        tableId: chdT02Id,
        guestCount: 2,
        items: [{ menuItemId: margheritaId, quantity: 1 }],
      });
    await request(app)
      .post(`/api/orders/${chdOpenCreate.body.data.id}/send-to-kitchen`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .set('Idempotency-Key', 'p8-chd-open-kot');

    // Fetch metrics (ALL outlets, TODAY)
    const allRes = await request(app)
      .get('/api/dashboard/metrics?outletId=ALL&range=TODAY')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(allRes.status).toBe(200);

    const allData = allRes.body.data;
    expect(allData.collectedRevenue).toBe(785.4);
    expect(allData.paymentBreakdown).toEqual({
      CASH: 300,
      UPI: 327.9,
      CARD: 157.5,
    });
    expect(allData.closedOrderCount).toBe(2);
    expect(allData.averageOrderValue).toBe(392.7);
    expect(allData.taxCollected).toBe(37.4);
    expect(allData.openOrdersCount).toBe(1);
    expect(allData.pendingKotsCount).toBe(1);
    expect(allData.lowStockCount).toBeGreaterThanOrEqual(1); // Seeded Lemon Juice in CHD is low stock
    expect(allData.outletBreakdown).toHaveLength(2);

    // Filter strictly to CHD
    const chdRes = await request(app)
      .get(`/api/dashboard/metrics?outletId=${chdOutletId}&range=TODAY`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(chdRes.status).toBe(200);
    expect(chdRes.body.data.collectedRevenue).toBe(627.9);
    expect(chdRes.body.data.closedOrderCount).toBe(1);
    expect(chdRes.body.data.openOrdersCount).toBe(1);
    expect(chdRes.body.data.pendingKotsCount).toBe(1);

    // Filter YESTERDAY -> zero revenue/closed orders, still reports live openOrdersCount
    const yestRes = await request(app)
      .get('/api/dashboard/metrics?outletId=ALL&range=YESTERDAY')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(yestRes.status).toBe(200);
    expect(yestRes.body.data.collectedRevenue).toBe(0);
    expect(yestRes.body.data.closedOrderCount).toBe(0);

    // Top selling items
    const topRes = await request(app)
      .get('/api/dashboard/top-items?outletId=ALL&range=TODAY&limit=5')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(topRes.status).toBe(200);
    expect(topRes.body.data.items).toHaveLength(2);
    expect(topRes.body.data.items[0].itemName).toBe('Margherita Pizza');
    expect(topRes.body.data.items[0].quantitySold).toBe(2);
    expect(topRes.body.data.items[1].itemName).toBe('Iced Cold Coffee');
    expect(topRes.body.data.items[1].quantitySold).toBe(1);

    // Reconciliation views must report 0 mismatches
    const reconRes = await request(app)
      .get('/api/dashboard/reconciliation')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(reconRes.status).toBe(200);
    expect(reconRes.body.data).toEqual({
      healthy: true,
      mismatches: {
        inventory: 0,
        orderLines: 0,
        bills: 0,
      },
    });

    // Staff productivity & kitchen SLA analytics endpoint
    const staffPerfRes = await request(app)
      .get('/api/dashboard/staff-performance?outletId=ALL&range=TODAY')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(staffPerfRes.status).toBe(200);
    const staffRows = staffPerfRes.body.data.staff;
    expect(Array.isArray(staffRows)).toBe(true);
    const chdWaiter = staffRows.find((s) => s.email === 'staff.chd@urbanfork.in');
    expect(chdWaiter).toBeDefined();
    expect(chdWaiter.ordersClosed).toBe(1);
    expect(chdWaiter.revenueHandled).toBe(627.9);
    const chdChef = staffRows.find((s) => s.email === 'kitchen.chd@urbanfork.in');
    expect(chdChef).toBeDefined();
    expect(chdChef.kotsCompleted).toBe(1);
    expect(chdChef.itemsPrepared).toBe(2);
    const mohChef = staffRows.find((s) => s.email === 'kitchen.moh@urbanfork.in');
    expect(mohChef).toBeDefined();
    expect(mohChef.kotsCompleted).toBe(1);
    expect(mohChef.itemsPrepared).toBe(1);
  }, 300_000);
});
