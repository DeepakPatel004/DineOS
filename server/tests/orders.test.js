import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEMO_USER_PASSWORD } from '../seed/seed.js';
import { createApp } from '../src/app.js';
import { createTestPool, getTestDbEnv, prepareTestDatabase } from './helpers/testDb.js';

const env = getTestDbEnv();
const hasTestDb = Boolean(env.databaseUrl);

describe.skipIf(!hasTestDb)('Phase 4 — POS Ordering, Incremental KOT & Idempotency', () => {
  let pool;
  let app;
  let chdOutletId;
  let mohOutletId;
  let adminToken;
  let chdStaffToken;
  let mohStaffToken;
  let chdKitchenToken;
  let chdT02Id;
  let margheritaId;
  let coffeeId;
  let lotusStemId;

  beforeAll(async () => {
    pool = createTestPool();
    const summary = await prepareTestDatabase(pool);
    chdOutletId = summary.outlets.CHD;
    mohOutletId = summary.outlets.MOH;
    app = createApp({ env, dbPool: pool });

    const [adminRes, chdStaffRes, mohStaffRes, chdKitchenRes] = await Promise.all([
      request(app).post('/api/auth/login').send({ email: 'admin@urbanfork.in', password: DEMO_USER_PASSWORD }),
      request(app).post('/api/auth/login').send({ email: 'staff.chd@urbanfork.in', password: DEMO_USER_PASSWORD }),
      request(app).post('/api/auth/login').send({ email: 'staff.moh@urbanfork.in', password: DEMO_USER_PASSWORD }),
      request(app).post('/api/auth/login').send({ email: 'kitchen.chd@urbanfork.in', password: DEMO_USER_PASSWORD }),
    ]);

    adminToken = adminRes.body.data.token;
    chdStaffToken = chdStaffRes.body.data.token;
    mohStaffToken = mohStaffRes.body.data.token;
    chdKitchenToken = chdKitchenRes.body.data.token;

    const { rows: [t02] } = await pool.query(
      "SELECT id FROM dining_table WHERE outlet_id = $1 AND table_number = 'T02'",
      [chdOutletId]
    );
    chdT02Id = t02.id;

    const { rows: items } = await pool.query(
      "SELECT id, name FROM menu_item WHERE name IN ('Margherita Pizza', 'Iced Cold Coffee', 'Crispy Lotus Stem')"
    );
    for (const item of items) {
      if (item.name === 'Margherita Pizza') margheritaId = item.id;
      if (item.name === 'Iced Cold Coffee') coffeeId = item.id;
      if (item.name === 'Crispy Lotus Stem') lotusStemId = item.id;
    }
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

  it('prevents concurrent table acquisition (S8), supports takeaway, and enforces outlet/role isolation (S3)', async () => {
    // Parallel table acquisition for Chandigarh T02 -> exactly one 201 and one 409
    const [r1, r2] = await Promise.all([
      request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${chdStaffToken}`)
        .send({ outletId: chdOutletId, orderType: 'DINE_IN', tableId: chdT02Id, guestCount: 3 }),
      request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${chdStaffToken}`)
        .send({ outletId: chdOutletId, orderType: 'DINE_IN', tableId: chdT02Id, guestCount: 2 }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const createdOrder = r1.status === 201 ? r1.body.data : r2.body.data;
    const conflictRes = r1.status === 409 ? r1 : r2;
    expect(conflictRes.body.error.code).toBe('TABLE_OCCUPIED');

    // Mohali staff cannot view Chandigarh order (returns 404, no leakage)
    const crossOutlet = await request(app)
      .get(`/api/orders/${createdOrder.id}`)
      .set('Authorization', `Bearer ${mohStaffToken}`);
    expect(crossOutlet.status).toBe(404);

    // Kitchen staff blocked from creating/reading POS orders
    const kitchenOrder = await request(app)
      .get(`/api/orders/${createdOrder.id}`)
      .set('Authorization', `Bearer ${chdKitchenToken}`);
    expect(kitchenOrder.status).toBe(403);

    // Takeaway order in Mohali (no table)
    const takeaway = await request(app)
      .post(`/api/outlets/${mohOutletId}/orders`)
      .set('Authorization', `Bearer ${mohStaffToken}`)
      .send({
        order_type: 'TAKEAWAY',
        customer_label: 'Karan Malhotra',
        phone: '9876543210',
      });
    expect(takeaway.status).toBe(201);
    expect(takeaway.body.data.orderType).toBe('TAKEAWAY');
    expect(takeaway.body.data.tableId).toBeNull();

    // Unavailable item in Mohali blocked
    const unavail = await request(app)
      .post(`/api/orders/${takeaway.body.data.id}/items`)
      .set('Authorization', `Bearer ${mohStaffToken}`)
      .send({ menuItemId: lotusStemId, quantity: 1 });
    expect(unavail.status).toBe(409);
    expect(unavail.body.error.code).toBe('ITEM_UNAVAILABLE');
  });

  it('preserves historical price snapshots (S7) and supports draft line edits and removals', async () => {
    const { rows: [t03] } = await pool.query(
      "SELECT id FROM dining_table WHERE outlet_id = $1 AND table_number = 'T03'",
      [chdOutletId]
    );
    const openRes = await request(app)
      .post(`/api/outlets/${chdOutletId}/orders`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({ orderType: 'DINE_IN', tableId: t03.id, guestCount: 2 });
    expect(openRes.status).toBe(201);
    const orderId = openRes.body.data.id;

    // Empty order cannot be sent to kitchen
    const emptySend = await request(app)
      .post(`/api/orders/${orderId}/send-to-kitchen`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .set('Idempotency-Key', 'empty-key-1')
      .send({});
    expect(emptySend.status).toBe(400);
    expect(emptySend.body.error.code).toBe('EMPTY_ORDER');

    // Add 1 Margherita Pizza at ₹299, edit draft quantity to 2, add & delete a temporary coffee line
    const addPizza = await request(app)
      .post(`/api/orders/${orderId}/items`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({ menuItemId: margheritaId, quantity: 1, notes: 'Extra crisp' });
    expect(addPizza.status).toBe(201);
    const pizzaLine1Id = addPizza.body.data.lines[0].id;
    expect(addPizza.body.data.lines[0].unitPriceSnapshot).toBe(299);

    const patchDraft = await request(app)
      .patch(`/api/orders/${orderId}/items/${pizzaLine1Id}`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({ quantity: 2 });
    expect(patchDraft.status).toBe(200);
    expect(patchDraft.body.data.lines[0].quantity).toBe(2);

    const addTemp = await request(app)
      .post(`/api/orders/${orderId}/items`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({ menuItemId: coffeeId, quantity: 1 });
    const tempLineId = addTemp.body.data.lines[1].id;

    const delTemp = await request(app)
      .delete(`/api/orders/${orderId}/items/${tempLineId}`)
      .set('Authorization', `Bearer ${chdStaffToken}`);
    expect(delTemp.status).toBe(200);
    expect(delTemp.body.data.lines).toHaveLength(1);

    // Brand Admin updates Margherita Pizza price from ₹299 -> ₹349 (S7)
    const priceChange = await request(app)
      .patch(`/api/menu/items/${margheritaId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ basePrice: 349 });
    expect(priceChange.status).toBe(200);

    // Add another Margherita Pizza -> new line snapshots ₹349, old line keeps ₹299
    const addNewPizza = await request(app)
      .post(`/api/orders/${orderId}/items`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({ menuItemId: margheritaId, quantity: 1 });
    expect(addNewPizza.status).toBe(201);
    expect(addNewPizza.body.data.lines[0].unitPriceSnapshot).toBe(299);
    expect(addNewPizza.body.data.lines[1].unitPriceSnapshot).toBe(349);
  });

  it('handles incremental KOTs (S2), idempotency, and submitted cancellations before Ready (S10)', async () => {
    const { rows: [t04] } = await pool.query(
      "SELECT id FROM dining_table WHERE outlet_id = $1 AND table_number = 'T04'",
      [chdOutletId]
    );
    const openRes = await request(app)
      .post(`/api/outlets/${chdOutletId}/orders`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({
        orderType: 'DINE_IN',
        tableId: t04.id,
        guestCount: 2,
        items: [{ menuItemId: margheritaId, quantity: 2, notes: 'Less oil' }],
      });
    expect(openRes.status).toBe(201);
    const orderId = openRes.body.data.id;
    const pizzaLine1Id = openRes.body.data.lines[0].id;

    // Send to Kitchen (KOT #1) with Idempotency-Key
    const kot1Res = await request(app)
      .post(`/api/orders/${orderId}/send-to-kitchen`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .set('Idempotency-Key', 'kot-send-1')
      .send({});
    expect(kot1Res.status).toBe(201);
    expect(kot1Res.body.data.kot.lines).toHaveLength(1);
    expect(kot1Res.body.data.order.state).toBe('ACTIVE');

    // Replay same Idempotency-Key -> returns same KOT, no duplicate created
    const kot1Replay = await request(app)
      .post(`/api/orders/${orderId}/send-to-kitchen`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .set('Idempotency-Key', 'kot-send-1')
      .send({});
    expect(kot1Replay.status).toBe(201);
    expect(kot1Replay.body.meta.idempotentReplay).toBe(true);
    expect(kot1Replay.body.data.kot.id).toBe(kot1Res.body.data.kot.id);

    // Same Idempotency-Key with different payload -> 422
    const kot1Mismatch = await request(app)
      .post(`/api/orders/${orderId}/send-to-kitchen`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .set('Idempotency-Key', 'kot-send-1')
      .send({ note: 'different' });
    expect(kot1Mismatch.status).toBe(422);
    expect(kot1Mismatch.body.error.code).toBe('IDEMPOTENCY_CONFLICT');

    // Add Iced Cold Coffee and send again (S2 incremental KOT)
    await request(app)
      .post(`/api/orders/${orderId}/items`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({ menuItemId: coffeeId, quantity: 1 });

    const kot2Res = await request(app)
      .post(`/api/orders/${orderId}/send-to-kitchen`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .set('Idempotency-Key', 'kot-send-2')
      .send({});
    expect(kot2Res.status).toBe(201);
    expect(kot2Res.body.data.kot.lines).toHaveLength(1);
    expect(kot2Res.body.data.kot.lines[0].itemName).toBe('Iced Cold Coffee');
    expect(kot2Res.body.data.order.kots).toHaveLength(2);

    // Cannot delete submitted order line directly
    const delSubmitted = await request(app)
      .delete(`/api/orders/${orderId}/items/${pizzaLine1Id}`)
      .set('Authorization', `Bearer ${chdStaffToken}`);
    expect(delSubmitted.status).toBe(409);

    // Cancel 1 unit of Margherita Pizza before Ready (while KOT is NEW -> no stock reversal needed)
    const cancelRes = await request(app)
      .post(`/api/orders/${orderId}/items/${pizzaLine1Id}/cancel`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({ quantity: 1, reason: 'Guest changed mind' });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.lines[0].cancelledQuantity).toBe(1);
    expect(cancelRes.body.data.lines[0].activeQuantity).toBe(1);
    expect(cancelRes.body.data.cancellations[0].stockReversed).toBe(false);

    // Order line reconciliation view must remain 0 rows
    const rec = await pool.query('SELECT * FROM v_order_line_reconciliation');
    expect(rec.rows).toHaveLength(0);
  });

  it('deletes/cancels an open takeaway order only once all submitted items are cancelled', async () => {
    const createRes = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({ outletId: chdOutletId, orderType: 'TAKEAWAY', customerName: 'Walk-in Guest' });
    expect(createRes.status).toBe(201);
    const takeawayId = createRes.body.data.id;

    const addRes = await request(app)
      .post(`/api/orders/${takeawayId}/items`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({ menuItemId: margheritaId, quantity: 1 });
    expect(addRes.status).toBe(201);
    const lineId = addRes.body.data.lines[0].id;

    const sendRes = await request(app)
      .post(`/api/orders/${takeawayId}/send-to-kitchen`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .set('Idempotency-Key', 'takeaway-cancel-kot-1')
      .send({});
    expect(sendRes.status).toBe(201);

    // Cannot delete while active items remain
    const blockedDelete = await request(app)
      .delete(`/api/orders/${takeawayId}`)
      .set('Authorization', `Bearer ${chdStaffToken}`);
    expect(blockedDelete.status).toBe(409);
    expect(blockedDelete.body.error.code).toBe('ORDER_HAS_ACTIVE_ITEMS');

    // Cancel all submitted food items
    const cancelLineRes = await request(app)
      .post(`/api/orders/${takeawayId}/items/${lineId}/cancel`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({ quantity: 1, reason: 'Guest cancelled takeaway' });
    expect(cancelLineRes.status).toBe(200);

    // Deleting the empty takeaway order now succeeds
    const deleteRes = await request(app)
      .delete(`/api/orders/${takeawayId}`)
      .set('Authorization', `Bearer ${chdStaffToken}`);
    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body.data.status).toBe('CANCELLED');
    expect(deleteRes.body.data.orderType).toBe('TAKEAWAY');

    // Deleting an already-cancelled order is blocked
    const replayDelete = await request(app)
      .delete(`/api/orders/${takeawayId}`)
      .set('Authorization', `Bearer ${chdStaffToken}`);
    expect(replayDelete.status).toBe(409);
    expect(replayDelete.body.error.code).toBe('ORDER_CLOSED');
  });

  it('populates activeOrder.items on tables endpoint and supports clearing all draft items', async () => {
    const { rows: [freeTable] } = await pool.query(
      `SELECT id FROM dining_table
       WHERE outlet_id = $1
         AND is_active = TRUE
         AND id NOT IN (
           SELECT table_id FROM orders
           WHERE outlet_id = $1 AND table_id IS NOT NULL AND status IN ('DRAFT', 'ACTIVE', 'READY_FOR_BILLING')
         )
       ORDER BY table_number ASC
       LIMIT 1`,
      [chdOutletId]
    );
    const openRes = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({ outletId: chdOutletId, orderType: 'DINE_IN', tableId: freeTable.id, guestCount: 2 });
    expect(openRes.status).toBe(201);
    const orderId = openRes.body.data.id;

    await request(app)
      .post(`/api/orders/${orderId}/items`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({ menuItemId: margheritaId, quantity: 2 });
    await request(app)
      .post(`/api/orders/${orderId}/items`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({ menuItemId: coffeeId, quantity: 1 });

    // Tables API now returns activeOrder.items so Request Bill works on Floor panel
    const tablesRes = await request(app)
      .get(`/api/outlets/${chdOutletId}/tables`)
      .set('Authorization', `Bearer ${chdStaffToken}`);
    expect(tablesRes.status).toBe(200);
    const tbl = tablesRes.body.data.find((t) => t.id === freeTable.id);
    expect(tbl.activeOrder.items).toHaveLength(2);

    // Clear all draft items at once
    const clearedRes = await request(app)
      .delete(`/api/orders/${orderId}/items`)
      .set('Authorization', `Bearer ${chdStaffToken}`);
    expect(clearedRes.status).toBe(200);
    expect(clearedRes.body.data.lines).toHaveLength(0);

    // Empty DRAFT table order can now be cancelled to release the table
    const cancelRes = await request(app)
      .delete(`/api/orders/${orderId}`)
      .set('Authorization', `Bearer ${chdStaffToken}`);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.status).toBe('CANCELLED');
  });

  it('computes live dish maxPreparableQty and blocks concurrent overselling under enforceStockCheck', async () => {
    // Set Mohali Mozzarella Cheese to 100g cleanly via inventory_movement (exactly 1 Margherita Pizza)
    const { rows: [cheese] } = await pool.query("SELECT id FROM ingredient WHERE name = 'Mozzarella Cheese'");
    const { rows: [sumRow] } = await pool.query(
      `SELECT COALESCE(balance, 0)::numeric(14,3) AS bal FROM outlet_inventory_balance WHERE outlet_id = $1 AND ingredient_id = $2`,
      [mohOutletId, cheese.id]
    );
    const diff = (100 - Number(sumRow?.bal ?? 0)).toFixed(3);
    if (Number(diff) !== 0) {
      const { rows: [admin] } = await pool.query("SELECT id FROM app_user WHERE email = 'admin@urbanfork.in'");
      await pool.query(
        `INSERT INTO inventory_movement (outlet_id, ingredient_id, movement_type, quantity_delta, reason, created_by)
         VALUES ($1, $2, 'MANUAL_ADJUSTMENT', $3, 'Test sync 100g', $4)`,
        [mohOutletId, cheese.id, diff, admin.id]
      );
    }

    const menuBefore = await request(app)
      .get(`/api/outlets/${mohOutletId}/menu`)
      .set('Authorization', `Bearer ${mohStaffToken}`);
    expect(menuBefore.status).toBe(200);
    const pizzaBefore = menuBefore.body.data.items.find((i) => i.id === margheritaId);
    expect(pizzaBefore.maxPreparableQty).toBe(1);
    expect(pizzaBefore.stockStatus).toBe('LOW_STOCK');

    // Two staff open separate takeaway drafts and both add 1 Margherita Pizza, then race Send to Kitchen with enforceStockCheck
    const [o1, o2] = await Promise.all([
      request(app)
        .post(`/api/outlets/${mohOutletId}/orders`)
        .set('Authorization', `Bearer ${mohStaffToken}`)
        .send({ orderType: 'TAKEAWAY', customerLabel: 'Race 1', items: [{ menuItemId: margheritaId, quantity: 1 }] }),
      request(app)
        .post(`/api/outlets/${mohOutletId}/orders`)
        .set('Authorization', `Bearer ${mohStaffToken}`)
        .send({ orderType: 'TAKEAWAY', customerLabel: 'Race 2', items: [{ menuItemId: margheritaId, quantity: 1 }] }),
    ]);
    expect(o1.status).toBe(201);
    expect(o2.status).toBe(201);

    const [send1, send2] = await Promise.all([
      request(app)
        .post(`/api/orders/${o1.body.data.id}/send-to-kitchen`)
        .set('Authorization', `Bearer ${mohStaffToken}`)
        .set('Idempotency-Key', 'strict-race-1')
        .send({ enforceStockCheck: true }),
      request(app)
        .post(`/api/orders/${o2.body.data.id}/send-to-kitchen`)
        .set('Authorization', `Bearer ${mohStaffToken}`)
        .set('Idempotency-Key', 'strict-race-2')
        .send({ enforceStockCheck: true }),
    ]);

    const raceStatuses = [send1.status, send2.status].sort((a, b) => a - b);
    expect(raceStatuses).toEqual([201, 409]);
    const loser = send1.status === 409 ? send1 : send2;
    expect(loser.body.error.code).toBe('INSUFFICIENT_STOCK');

    // Menu immediately reflects 0 portions left / OUT_OF_STOCK after winning NEW KOT promised all 100g
    const menuAfter = await request(app)
      .get(`/api/outlets/${mohOutletId}/menu`)
      .set('Authorization', `Bearer ${mohStaffToken}`);
    const pizzaAfter = menuAfter.body.data.items.find((i) => i.id === margheritaId);
    expect(pizzaAfter.maxPreparableQty).toBe(0);
    expect(pizzaAfter.stockStatus).toBe('OUT_OF_STOCK');

    // Draft addItem with enforceStockCheck: true blocks when queued NEW KOT already consumes remaining 100g
    const blockedDraft = await request(app)
      .post(`/api/outlets/${mohOutletId}/orders`)
      .set('Authorization', `Bearer ${mohStaffToken}`)
      .send({ orderType: 'TAKEAWAY', customerLabel: 'Blocked Draft' });
    const blockedAdd = await request(app)
      .post(`/api/orders/${blockedDraft.body.data.id}/items`)
      .set('Authorization', `Bearer ${mohStaffToken}`)
      .send({ menuItemId: margheritaId, quantity: 1, enforceStockCheck: true });
    expect(blockedAdd.status).toBe(409);
    expect(blockedAdd.body.error.code).toBe('INSUFFICIENT_STOCK');
  });

  it('keeps prior KOT lines and recipe snapshots immutable after dish edits and requires a fresh line for extra qty', async () => {
    const orderRes = await request(app)
      .post(`/api/outlets/${chdOutletId}/orders`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({
        orderType: 'TAKEAWAY',
        customerLabel: 'Snapshot Guard Guest',
        items: [{ menuItemId: coffeeId, quantity: 1 }],
      });
    expect(orderRes.status).toBe(201);
    const orderId = orderRes.body.data.id;
    const line1Id = orderRes.body.data.lines[0].id;
    expect(orderRes.body.data.lines[0].unitPriceSnapshot).toBe(150);

    const kot1Res = await request(app)
      .post(`/api/orders/${orderId}/send-to-kitchen`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .set('Idempotency-Key', 'kot-immutable-1')
      .send({ enforceStockCheck: true });
    expect(kot1Res.status).toBe(201);
    const kot1Id = kot1Res.body.data.kot.id;

    // Brand Admin edits coffee name, price, and recipe after KOT1 was sent
    const { rows: [espresso] } = await pool.query("SELECT id FROM ingredient WHERE name = 'Espresso Shot'");
    const editDish = await request(app)
      .patch(`/api/menu/items/${coffeeId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'House Iced Cold Coffee', basePrice: 199 });
    expect(editDish.status).toBe(200);

    const editRecipe = await request(app)
      .put(`/api/menu/items/${coffeeId}/recipe`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ components: [{ ingredientId: espresso.id, quantityPerUnit: 90 }] });
    expect(editRecipe.status).toBe(200);

    // Expanding already-submitted line directly is rejected so prior KOT price stays locked
    const expandOld = await request(app)
      .patch(`/api/orders/${orderId}/items/${line1Id}`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({ quantity: 2, enforceStockCheck: true });
    expect(expandOld.status).toBe(409);
    expect(expandOld.body.error.code).toBe('ORDER_INVALID_STATE');

    // Adding a second coffee creates a fresh line at the new ₹199 price & name, leaving line1 + KOT1 snapshots untouched
    const addNew = await request(app)
      .post(`/api/orders/${orderId}/items`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({ menuItemId: coffeeId, quantity: 1, enforceStockCheck: true });
    expect(addNew.status).toBe(201);
    expect(addNew.body.data.lines).toHaveLength(2);
    expect(addNew.body.data.lines[0].unitPriceSnapshot).toBe(150);
    expect(addNew.body.data.lines[0].itemNameSnapshot).toBe('Iced Cold Coffee');
    expect(addNew.body.data.lines[1].unitPriceSnapshot).toBe(199);
    expect(addNew.body.data.lines[1].itemNameSnapshot).toBe('House Iced Cold Coffee');

    const kdsTickets = await request(app)
      .get('/api/kitchen/tickets?window=LIVE')
      .set('Authorization', `Bearer ${chdKitchenToken}`);
    const kot1 = kdsTickets.body.data.find((t) => t.id === kot1Id);
    expect(kot1.lines[0].nameSnapshot).toBe('Iced Cold Coffee');
    expect(kot1.lines[0].recipeSnapshot).toHaveLength(2);
    const oldShot = kot1.lines[0].recipeSnapshot.find((r) => r.ingredientId === espresso.id);
    expect(oldShot.quantityPerDish).toBe(60);
  });

  it('prevents 4 different staff/admin accounts from racing past last ingredient portion simultaneously', async () => {
    // Create 2 additional Chandigarh Outlet Staff accounts (so 4 distinct accounts race simultaneously)
    const [extra1Res, extra2Res] = await Promise.all([
      request(app)
        .post('/api/users')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          email: 'race.staff1@urbanfork.in',
          password: 'Password@123',
          fullName: 'Race Waiter 1',
          role: 'OUTLET_STAFF',
          assignedOutletIds: [chdOutletId],
          pin: '2233',
        }),
      request(app)
        .post('/api/users')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          email: 'race.staff2@urbanfork.in',
          password: 'Password@123',
          fullName: 'Race Waiter 2',
          role: 'OUTLET_STAFF',
          assignedOutletIds: [chdOutletId],
          pin: '3344',
        }),
    ]);
    expect(extra1Res.status).toBe(201);
    expect(extra2Res.status).toBe(201);

    const [login1, login2] = await Promise.all([
      request(app).post('/api/auth/login').send({ email: 'race.staff1@urbanfork.in', password: 'Password@123' }),
      request(app).post('/api/auth/login').send({ email: 'race.staff2@urbanfork.in', password: 'Password@123' }),
    ]);
    const token3 = login1.body.data.token;
    const token4 = login2.body.data.token;

    // Set Mohali Tortilla Wrap or Chandigarh Chicken Patty? Use Paneer Slab on Chandigarh set to exactly 120g (1 Crispy Paneer Burger)
    const { rows: [paneer] } = await pool.query("SELECT id FROM ingredient WHERE name = 'Paneer Slab'");
    const { rows: [burger] } = await pool.query("SELECT id FROM menu_item WHERE name = 'Crispy Paneer Burger'");
    const { rows: [balRow] } = await pool.query(
      'SELECT COALESCE(balance, 0)::numeric(14,3) AS bal FROM outlet_inventory_balance WHERE outlet_id = $1 AND ingredient_id = $2',
      [chdOutletId, paneer.id]
    );
    const { rows: [adminRow] } = await pool.query("SELECT id FROM app_user WHERE email = 'admin@urbanfork.in'");
    const delta = (120 - Number(balRow?.bal ?? 0)).toFixed(3);
    if (Number(delta) !== 0) {
      await pool.query(
        `INSERT INTO inventory_movement (outlet_id, ingredient_id, movement_type, quantity_delta, reason, created_by)
         VALUES ($1, $2, 'MANUAL_ADJUSTMENT', $3, '4-account race test setup', $4)`,
        [chdOutletId, paneer.id, delta, adminRow.id]
      );
    }

    const racers = [chdStaffToken, adminToken, token3, token4];
    const drafts = await Promise.all(
      racers.map((tok, i) =>
        request(app)
          .post(`/api/outlets/${chdOutletId}/orders`)
          .set('Authorization', `Bearer ${tok}`)
          .send({
            orderType: 'TAKEAWAY',
            customerLabel: `Racer Account ${i + 1}`,
            items: [{ menuItemId: burger.id, quantity: 1 }],
          })
      )
    );
    expect(drafts.every((d) => d.status === 201)).toBe(true);

    // All 4 different accounts click Send to Kitchen simultaneously
    const sends = await Promise.all(
      drafts.map((d, i) =>
        request(app)
          .post(`/api/orders/${d.body.data.id}/send-to-kitchen`)
          .set('Authorization', `Bearer ${racers[i]}`)
          .set('Idempotency-Key', `four-acct-race-${i + 1}`)
          .send({ enforceStockCheck: true })
      )
    );

    const winners = sends.filter((r) => r.status === 201);
    const losers = sends.filter((r) => r.status === 409);
    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(3);
    expect(losers.every((r) => r.body.error.code === 'INSUFFICIENT_STOCK')).toBe(true);
  });
});
