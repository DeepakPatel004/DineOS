import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEMO_USER_PASSWORD } from '../seed/seed.js';
import { createApp } from '../src/app.js';
import { createTestPool, getTestDbEnv, prepareTestDatabase } from './helpers/testDb.js';

const env = getTestDbEnv();
const hasTestDb = Boolean(env.databaseUrl);

describe.skipIf(!hasTestDb)('Phase 5 — Kitchen Display System (KOT), Stock Deduction & Reversal', () => {
  let pool;
  let app;
  let chdOutletId;
  let mohOutletId;
  let chdStaffToken;
  let chdKitchenToken;
  let mohStaffToken;
  let mohKitchenToken;
  let margheritaId;
  let cheeseId;
  let chdT01Id;
  let chdT02Id;
  let chdT03Id;
  let chdT04Id;
  let mohT01Id;

  beforeAll(async () => {
    pool = createTestPool();
    const summary = await prepareTestDatabase(pool);
    chdOutletId = summary.outlets.CHD;
    mohOutletId = summary.outlets.MOH;
    app = createApp({ env, dbPool: pool });

    const [chdStaffRes, chdKitchenRes, mohStaffRes, mohKitchenRes] = await Promise.all([
      request(app).post('/api/auth/login').send({ email: 'staff.chd@urbanfork.in', password: DEMO_USER_PASSWORD }),
      request(app).post('/api/auth/login').send({ email: 'kitchen.chd@urbanfork.in', password: DEMO_USER_PASSWORD }),
      request(app).post('/api/auth/login').send({ email: 'staff.moh@urbanfork.in', password: DEMO_USER_PASSWORD }),
      request(app).post('/api/auth/login').send({ email: 'kitchen.moh@urbanfork.in', password: DEMO_USER_PASSWORD }),
    ]);

    chdStaffToken = chdStaffRes.body.data.token;
    chdKitchenToken = chdKitchenRes.body.data.token;
    mohStaffToken = mohStaffRes.body.data.token;
    mohKitchenToken = mohKitchenRes.body.data.token;

    const { rows: [pizza] } = await pool.query("SELECT id FROM menu_item WHERE name = 'Margherita Pizza'");
    margheritaId = pizza.id;

    const { rows: [cheese] } = await pool.query("SELECT id FROM ingredient WHERE name = 'Mozzarella Cheese'");
    cheeseId = cheese.id;

    const { rows: tables } = await pool.query(
      "SELECT id, outlet_id, table_number FROM dining_table WHERE table_number IN ('T01', 'T02', 'T03', 'T04')"
    );
    for (const t of tables) {
      if (t.outlet_id === chdOutletId && t.table_number === 'T01') chdT01Id = t.id;
      if (t.outlet_id === chdOutletId && t.table_number === 'T02') chdT02Id = t.id;
      if (t.outlet_id === chdOutletId && t.table_number === 'T03') chdT03Id = t.id;
      if (t.outlet_id === chdOutletId && t.table_number === 'T04') chdT04Id = t.id;
      if (t.outlet_id === mohOutletId && t.table_number === 'T01') mohT01Id = t.id;
    }
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

  async function createAndSendOrder({ outletId, tableId, staffToken, qty, key }) {
    const orderRes = await request(app)
      .post(`/api/outlets/${outletId}/orders`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        orderType: 'DINE_IN',
        tableId,
        guestCount: 2,
        items: [{ menuItemId: margheritaId, quantity: qty }],
      });
    expect(orderRes.status).toBe(201);
    const orderId = orderRes.body.data.id;
    const lineId = orderRes.body.data.lines[0].id;

    const sendRes = await request(app)
      .post(`/api/orders/${orderId}/send-to-kitchen`)
      .set('Authorization', `Bearer ${staffToken}`)
      .set('Idempotency-Key', key)
      .send({});
    expect(sendRes.status).toBe(201);

    return { orderId, lineId, kotId: sendRes.body.data.kot.id };
  }

  it('isolates kitchen tickets per outlet, strips prices, validates transitions, and deducts stock once on Start Preparing (S4)', async () => {
    // Create Mohali KOT & Chandigarh 3-pizza KOT (S4: 1000g cheese -> 700g)
    const mohKot = await createAndSendOrder({
      outletId: mohOutletId,
      tableId: mohT01Id,
      staffToken: mohStaffToken,
      qty: 1,
      key: 'kds-moh-1',
    });

    const chdKot = await createAndSendOrder({
      outletId: chdOutletId,
      tableId: chdT01Id,
      staffToken: chdStaffToken,
      qty: 3,
      key: 'kds-chd-1',
    });

    // Chandigarh kitchen sees CHD ticket (zero price fields), gets 404 on Mohali ticket
    const listRes = await request(app)
      .get('/api/kitchen/tickets')
      .set('Authorization', `Bearer ${chdKitchenToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.every((t) => t.outletId === chdOutletId)).toBe(true);
    const serialized = JSON.stringify(listRes.body.data);
    expect(serialized).not.toContain('unitPrice');
    expect(serialized).not.toContain('payableAmount');
    expect(serialized).not.toContain('taxRate');

    const crossKitchen = await request(app)
      .get(`/api/kitchen/tickets/${mohKot.kotId}`)
      .set('Authorization', `Bearer ${chdKitchenToken}`);
    expect(crossKitchen.status).toBe(404);

    // Outlet staff cannot advance KOT status
    const staffDenied = await request(app)
      .patch(`/api/kitchen/tickets/${chdKot.kotId}/status`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({ status: 'PREPARING' });
    expect(staffDenied.status).toBe(403);

    // Invalid transition NEW -> READY rejected
    const jumpToReady = await request(app)
      .patch(`/api/kitchen/tickets/${chdKot.kotId}/status`)
      .set('Authorization', `Bearer ${chdKitchenToken}`)
      .send({ status: 'READY' });
    expect(jumpToReady.status).toBe(409);
    expect(jumpToReady.body.error.code).toBe('KOT_INVALID_STATE');

    // Start Preparing: deducts 3 * 100g = 300g Mozzarella Cheese (1000g -> 700g)
    const startRes = await request(app)
      .patch(`/api/kitchen/tickets/${chdKot.kotId}/status`)
      .set('Authorization', `Bearer ${chdKitchenToken}`)
      .send({ status: 'PREPARING' });
    expect(startRes.status).toBe(200);
    expect(startRes.body.data.status).toBe('PREPARING');
    expect(startRes.body.data.stockDeducted).toBe(true);

    // Duplicate Start Preparing rejected and does NOT re-deduct
    const dupStart = await request(app)
      .patch(`/api/kitchen/tickets/${chdKot.kotId}/status`)
      .set('Authorization', `Bearer ${chdKitchenToken}`)
      .send({ status: 'PREPARING' });
    expect(dupStart.status).toBe(409);

    const { rows: [balRow] } = await pool.query(
      'SELECT balance FROM outlet_inventory_balance WHERE outlet_id = $1 AND ingredient_id = $2',
      [chdOutletId, cheeseId]
    );
    expect(Number(balRow.balance)).toBe(700);

    const { rows: movRows } = await pool.query(
      "SELECT quantity_delta FROM inventory_movement WHERE kot_id = $1 AND ingredient_id = $2 AND movement_type = 'KOT_CONSUMPTION'",
      [chdKot.kotId, cheeseId]
    );
    expect(movRows).toHaveLength(1);
    expect(Number(movRows[0].quantity_delta)).toBe(-300);

    // Mark Ready -> transitions order to READY_FOR_BILLING, stock stays 700g
    const readyRes = await request(app)
      .patch(`/api/kitchen/tickets/${chdKot.kotId}/status`)
      .set('Authorization', `Bearer ${chdKitchenToken}`)
      .send({ status: 'READY' });
    expect(readyRes.status).toBe(200);
    expect(readyRes.body.data.status).toBe('READY');
    expect(readyRes.body.data.statusHistory.map((h) => h.toStatus)).toEqual([
      'NEW',
      'PREPARING',
      'READY',
    ]);

    const { rows: [orderAfterReady] } = await pool.query(
      'SELECT status FROM orders WHERE id = $1',
      [chdKot.orderId]
    );
    expect(orderAfterReady.status).toBe('READY_FOR_BILLING');

    // Unused variable lint guard
    expect(mohKitchenToken).toBeDefined();
  });

  it('rolls back completely on insufficient stock (S5) and allows only one winner under concurrent Start Preparing', async () => {
    // Reduce Chandigarh Mozzarella Cheese from 700g to 100g via manual adjustment
    const { rows: [admin] } = await pool.query("SELECT id FROM app_user WHERE email = 'admin@urbanfork.in'");
    await pool.query(
      `INSERT INTO inventory_movement (outlet_id, ingredient_id, movement_type, quantity_delta, reason, created_by)
       VALUES ($1, $2, 'MANUAL_ADJUSTMENT', -600.000, 'Test setup to 100g', $3)`,
      [chdOutletId, cheeseId, admin.id]
    );

    // S5: 100g cheese left, 2 pizzas needing 200g -> fails, stays NEW, no stock change
    const twoPizzas = await createAndSendOrder({
      outletId: chdOutletId,
      tableId: chdT02Id,
      staffToken: chdStaffToken,
      qty: 2,
      key: 'kds-s5-1',
    });

    const failStart = await request(app)
      .patch(`/api/kitchen/tickets/${twoPizzas.kotId}/status`)
      .set('Authorization', `Bearer ${chdKitchenToken}`)
      .send({ status: 'PREPARING' });
    expect(failStart.status).toBe(409);
    expect(failStart.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect(failStart.body.error.message).toContain('Mozzarella Cheese');

    const ticketAfterFail = await request(app)
      .get(`/api/kitchen/tickets/${twoPizzas.kotId}`)
      .set('Authorization', `Bearer ${chdKitchenToken}`);
    expect(ticketAfterFail.body.data.status).toBe('NEW');

    // Concurrent Start Preparing: two 1-pizza KOTs (100g each) compete for the 100g left
    const raceA = await createAndSendOrder({
      outletId: chdOutletId,
      tableId: chdT03Id,
      staffToken: chdStaffToken,
      qty: 1,
      key: 'kds-race-a',
    });
    const raceB = await createAndSendOrder({
      outletId: chdOutletId,
      tableId: chdT04Id,
      staffToken: chdStaffToken,
      qty: 1,
      key: 'kds-race-b',
    });

    const [resA, resB] = await Promise.all([
      request(app)
        .patch(`/api/kitchen/tickets/${raceA.kotId}/status`)
        .set('Authorization', `Bearer ${chdKitchenToken}`)
        .send({ status: 'PREPARING' }),
      request(app)
        .patch(`/api/kitchen/tickets/${raceB.kotId}/status`)
        .set('Authorization', `Bearer ${chdKitchenToken}`)
        .send({ status: 'PREPARING' }),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    const { rows: [balAfterRace] } = await pool.query(
      'SELECT balance FROM outlet_inventory_balance WHERE outlet_id = $1 AND ingredient_id = $2',
      [chdOutletId, cheeseId]
    );
    expect(Number(balAfterRace.balance)).toBe(0);
  });

  it('uses submission-time recipe snapshot (S9) and reverses stock when cancelling a PREPARING item (S10)', async () => {
    // Top up Mohali Mozzarella Cheese & test on Mohali KOT created in test 1 (currently 1500g, 1 pizza snapshotted at 100g)
    // Edit recipe_component for Margherita Pizza from 100g -> 250g AFTER KOT submission (S9)
    await pool.query(
      `UPDATE recipe_component
       SET quantity_per_unit = 250.000
       WHERE menu_item_id = $1 AND ingredient_id = $2`,
      [margheritaId, cheeseId]
    );

    const { rows: [mohKot] } = await pool.query(
      `SELECT k.id, k.order_id, kl.order_line_id
       FROM kot k
       JOIN kot_line kl ON kl.kot_id = k.id
       WHERE k.outlet_id = $1 AND k.status = 'NEW'
       LIMIT 1`,
      [mohOutletId]
    );

    // Start Preparing on old Mohali KOT -> must consume 100g (old snapshot), NOT 250g!
    const startOld = await request(app)
      .patch(`/api/kitchen/tickets/${mohKot.id}/status`)
      .set('Authorization', `Bearer ${mohKitchenToken}`)
      .send({ status: 'PREPARING' });
    expect(startOld.status).toBe(200);

    const { rows: [balAfterStart] } = await pool.query(
      'SELECT balance FROM outlet_inventory_balance WHERE outlet_id = $1 AND ingredient_id = $2',
      [mohOutletId, cheeseId]
    );
    expect(Number(balAfterStart.balance)).toBe(1400);

    // Cancel that item while KOT is PREPARING -> posts +100g CANCEL_REVERSAL (1400 -> 1500), KOT becomes CANCELLED
    const cancelWhilePreparing = await request(app)
      .post(`/api/orders/${mohKot.order_id}/items/${mohKot.order_line_id}/cancel`)
      .set('Authorization', `Bearer ${mohStaffToken}`)
      .send({ quantity: 1, reason: 'Kitchen delay' });
    expect(cancelWhilePreparing.status).toBe(200);
    expect(cancelWhilePreparing.body.data.cancellations[0].stockReversed).toBe(true);

    const { rows: [balAfterCancel] } = await pool.query(
      'SELECT balance FROM outlet_inventory_balance WHERE outlet_id = $1 AND ingredient_id = $2',
      [mohOutletId, cheeseId]
    );
    expect(Number(balAfterCancel.balance)).toBe(1500);

    // All-cancelled KOT is now CANCELLED and cannot be marked READY
    const readyCancelled = await request(app)
      .patch(`/api/kitchen/tickets/${mohKot.id}/status`)
      .set('Authorization', `Bearer ${mohKitchenToken}`)
      .send({ status: 'READY' });
    expect(readyCancelled.status).toBe(409);
    expect(readyCancelled.body.error.code).toBe('KOT_INVALID_STATE');

    // Reconciliation views return 0 rows
    const invRec = await pool.query('SELECT * FROM v_inventory_reconciliation');
    const ordRec = await pool.query('SELECT * FROM v_order_line_reconciliation');
    expect(invRec.rows).toHaveLength(0);
    expect(ordRec.rows).toHaveLength(0);
  });

  it('exposes outlet-isolated Kitchen Pantry balances & portion capacity with zero financial prices and filters LIVE queue', async () => {
    const pantryRes = await request(app)
      .get('/api/kitchen/pantry')
      .set('Authorization', `Bearer ${mohKitchenToken}`);
    expect(pantryRes.status).toBe(200);
    expect(pantryRes.body.data.outletId).toBe(mohOutletId);
    const cheese = pantryRes.body.data.ingredients.find((i) => i.name === 'Mozzarella Cheese');
    expect(cheese).toBeDefined();
    expect(cheese.balance).toBe(1500);
    expect(cheese.availableAfterQueue).toBe(1500);

    const pizzaDish = pantryRes.body.data.dishes.find((d) => d.name === 'Margherita Pizza');
    expect(pizzaDish).toBeDefined();
    expect(pizzaDish.maxPortionsAfterQueue).toBe(6); // 1500g / 250g per pizza

    const serializedPantry = JSON.stringify(pantryRes.body.data);
    expect(serializedPantry).not.toContain('basePrice');
    expect(serializedPantry).not.toContain('unitPrice');
    expect(serializedPantry).not.toContain('payableAmount');

    // Cross-outlet pantry lookup returns 404
    const crossPantry = await request(app)
      .get(`/api/outlets/${chdOutletId}/kitchen/pantry`)
      .set('Authorization', `Bearer ${mohKitchenToken}`);
    expect(crossPantry.status).toBe(404);

    // LIVE window query succeeds
    const liveQueue = await request(app)
      .get('/api/kitchen/tickets?window=LIVE')
      .set('Authorization', `Bearer ${chdKitchenToken}`);
    expect(liveQueue.status).toBe(200);
    expect(Array.isArray(liveQueue.body.data)).toBe(true);
  });

  it('retains READY tickets in LIVE queue past 30 minutes until bill is paid and order closes', async () => {
    const orderRes = await request(app)
      .post(`/api/outlets/${mohOutletId}/orders`)
      .set('Authorization', `Bearer ${mohStaffToken}`)
      .send({
        orderType: 'TAKEAWAY',
        customerLabel: 'Ready Stay Guest',
        items: [{ menuItemId: margheritaId, quantity: 1 }],
      });
    expect(orderRes.status).toBe(201);
    const orderId = orderRes.body.data.id;

    const sendRes = await request(app)
      .post(`/api/orders/${orderId}/send-to-kitchen`)
      .set('Authorization', `Bearer ${mohStaffToken}`)
      .set('Idempotency-Key', 'kot-ready-live-stay')
      .send({ enforceStockCheck: true });
    expect(sendRes.status).toBe(201);
    const kotId = sendRes.body.data.kot.id;

    await request(app)
      .patch(`/api/kitchen/tickets/${kotId}/status`)
      .set('Authorization', `Bearer ${mohKitchenToken}`)
      .send({ status: 'PREPARING' });
    await request(app)
      .patch(`/api/kitchen/tickets/${kotId}/status`)
      .set('Authorization', `Bearer ${mohKitchenToken}`)
      .send({ status: 'READY' });

    // Simulate ticket marked READY 4 hours ago while guest still hasn't paid
    await pool.query("UPDATE kot SET ready_at = NOW() - INTERVAL '4 hours' WHERE id = $1", [kotId]);

    const liveBeforePay = await request(app)
      .get('/api/kitchen/tickets?window=LIVE')
      .set('Authorization', `Bearer ${mohKitchenToken}`);
    expect(liveBeforePay.status).toBe(200);
    expect(liveBeforePay.body.data.some((t) => t.id === kotId)).toBe(true);

    // Generate bill & settle payment -> closes order
    const billRes = await request(app)
      .post(`/api/orders/${orderId}/bill`)
      .set('Authorization', `Bearer ${mohStaffToken}`)
      .send({});
    expect(billRes.status).toBe(200);
    const payable = Number(billRes.body.data.bill.payableAmount);

    const payRes = await request(app)
      .post(`/api/orders/${orderId}/payments`)
      .set('Authorization', `Bearer ${mohStaffToken}`)
      .set('Idempotency-Key', 'pay-ready-live-stay')
      .send({ method: 'CASH', amount: payable });
    expect(payRes.status).toBe(201);

    const closeRes = await request(app)
      .post(`/api/orders/${orderId}/close`)
      .set('Authorization', `Bearer ${mohStaffToken}`);
    expect(closeRes.status).toBe(200);
    expect(closeRes.body.data.status).toBe('CLOSED');

    // Immediately after bill settlement & order closure, READY ticket clears from LIVE queue but remains in TODAY history
    const liveAfterClose = await request(app)
      .get('/api/kitchen/tickets?window=LIVE')
      .set('Authorization', `Bearer ${mohKitchenToken}`);
    expect(liveAfterClose.status).toBe(200);
    expect(liveAfterClose.body.data.some((t) => t.id === kotId)).toBe(false);

    const todayHistory = await request(app)
      .get('/api/kitchen/tickets?window=TODAY')
      .set('Authorization', `Bearer ${mohKitchenToken}`);
    expect(todayHistory.status).toBe(200);
    expect(todayHistory.body.data.some((t) => t.id === kotId)).toBe(true);
  });
});
