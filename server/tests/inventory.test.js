import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEMO_USER_PASSWORD } from '../seed/seed.js';
import { createApp } from '../src/app.js';
import { createTestPool, getTestDbEnv, prepareTestDatabase } from './helpers/testDb.js';

const env = getTestDbEnv();
const hasTestDb = Boolean(env.databaseUrl);

describe.skipIf(!hasTestDb)('Phase 6 — Inventory Ledger, Low-Stock & Recipes APIs', () => {
  let pool;
  let app;
  let chdOutletId;
  let mohOutletId;
  let adminToken;
  let chdStaffToken;
  let chdKitchenToken;
  let margheritaId;
  let waterId;
  let flourId;
  let cheeseId;
  let sauceId;
  let chdT05Id;
  let chdT06Id;
  let chdT07Id;

  beforeAll(async () => {
    pool = createTestPool();
    const summary = await prepareTestDatabase(pool);
    chdOutletId = summary.outlets.CHD;
    mohOutletId = summary.outlets.MOH;
    app = createApp({ env, dbPool: pool });

    const [adminRes, staffRes, kitchenRes] = await Promise.all([
      request(app).post('/api/auth/login').send({ email: 'admin@urbanfork.in', password: DEMO_USER_PASSWORD }),
      request(app).post('/api/auth/login').send({ email: 'staff.chd@urbanfork.in', password: DEMO_USER_PASSWORD }),
      request(app).post('/api/auth/login').send({ email: 'kitchen.chd@urbanfork.in', password: DEMO_USER_PASSWORD }),
    ]);

    adminToken = adminRes.body.data.token;
    chdStaffToken = staffRes.body.data.token;
    chdKitchenToken = kitchenRes.body.data.token;

    const { rows: items } = await pool.query(
      "SELECT id, name FROM menu_item WHERE name IN ('Margherita Pizza', 'Sparkling Mineral Water')"
    );
    for (const item of items) {
      if (item.name === 'Margherita Pizza') margheritaId = item.id;
      if (item.name === 'Sparkling Mineral Water') waterId = item.id;
    }

    const { rows: ings } = await pool.query(
      "SELECT id, name FROM ingredient WHERE name IN ('Refined Flour', 'Mozzarella Cheese', 'Tomato Sauce')"
    );
    for (const ing of ings) {
      if (ing.name === 'Refined Flour') flourId = ing.id;
      if (ing.name === 'Mozzarella Cheese') cheeseId = ing.id;
      if (ing.name === 'Tomato Sauce') sauceId = ing.id;
    }

    const { rows: tables } = await pool.query(
      "SELECT id, table_number FROM dining_table WHERE outlet_id = $1 AND table_number IN ('T05', 'T06', 'T07')",
      [chdOutletId]
    );
    for (const t of tables) {
      if (t.table_number === 'T05') chdT05Id = t.id;
      if (t.table_number === 'T06') chdT06Id = t.id;
      if (t.table_number === 'T07') chdT07Id = t.id;
    }
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

  it('blocks non-admin roles and exposes real outlet-isolated stock & low-stock alerts', async () => {
    expect(
      (await request(app).get('/api/inventory').set('Authorization', `Bearer ${chdStaffToken}`)).status
    ).toBe(403);
    expect(
      (await request(app).get('/api/inventory').set('Authorization', `Bearer ${chdKitchenToken}`)).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .put(`/api/menu/items/${margheritaId}/recipe`)
          .set('Authorization', `Bearer ${chdStaffToken}`)
          .send({ components: [] })
      ).status
    ).toBe(403);

    // Chandigarh has Lemon Juice at 120ml <= 150ml threshold; Mohali has 1000ml
    const chdLow = await request(app)
      .get(`/api/inventory/low-stock?outletId=${chdOutletId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(chdLow.status).toBe(200);
    expect(chdLow.body.data.map((i) => i.ingredientName)).toContain('Lemon Juice');

    const mohLow = await request(app)
      .get(`/api/inventory/low-stock?outletId=${mohOutletId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(mohLow.status).toBe(200);
    expect(mohLow.body.data).toHaveLength(0);
  });

  it('creates ingredients, posts signed ledger adjustments, blocks negative balances, and reconciles', async () => {
    const createIng = await request(app)
      .post('/api/inventory/ingredients')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Truffle Oil',
        baseUnit: 'ml',
        lowStockThreshold: 100,
        openingBalances: [{ outletId: chdOutletId, quantity: 500 }],
      });
    expect(createIng.status).toBe(201);
    const truffleId = createIng.body.data.id;
    expect(createIng.body.data.outletBalances[chdOutletId]).toBe(500);
    expect(createIng.body.data.outletBalances[mohOutletId]).toBe(0);

    // Restock +250ml
    const addRes = await request(app)
      .post('/api/inventory/adjustments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        outletId: chdOutletId,
        ingredientId: truffleId,
        movementType: 'ADDITION',
        quantityDelta: 250,
        reason: 'Morning supplier delivery',
      });
    expect(addRes.status).toBe(201);
    expect(addRes.body.data.stock.balance).toBe(750);

    // Negative adjustment taking stock below zero rejected (409 INSUFFICIENT_STOCK)
    const overDeduct = await request(app)
      .post('/api/inventory/adjustments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        outletId: chdOutletId,
        ingredientId: truffleId,
        movementType: 'MANUAL_ADJUSTMENT',
        quantityDelta: -800,
        reason: 'Spillage audit',
      });
    expect(overDeduct.status).toBe(409);
    expect(overDeduct.body.error.code).toBe('INSUFFICIENT_STOCK');

    // Valid negative adjustment (-680 -> 70ml <= 100ml threshold)
    const adjustRes = await request(app)
      .post('/api/inventory/adjustments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        outletId: chdOutletId,
        ingredientId: truffleId,
        movementType: 'MANUAL_ADJUSTMENT',
        quantityDelta: -680,
        reason: 'Bottle breakage',
      });
    expect(adjustRes.status).toBe(201);
    expect(adjustRes.body.data.stock.balance).toBe(70);
    expect(adjustRes.body.data.stock.isLowStock).toBe(true);

    // Ledger shows OPENING, ADDITION, MANUAL_ADJUSTMENT
    const ledgerRes = await request(app)
      .get(`/api/inventory/ledger?outletId=${chdOutletId}&ingredientId=${truffleId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(ledgerRes.status).toBe(200);
    expect(ledgerRes.body.data.map((m) => m.movementType)).toEqual([
      'MANUAL_ADJUSTMENT',
      'ADDITION',
      'OPENING',
    ]);

    const recRes = await request(app)
      .get('/api/inventory/reconciliation')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(recRes.status).toBe(200);
    expect(recRes.body.data.healthy).toBe(true);
  });

  it('updates recipes via API without altering already-submitted KOT snapshots (S9)', async () => {
    // Send old KOT of 1 Margherita Pizza (snapshot: 100g cheese)
    const oldOrder = await request(app)
      .post(`/api/outlets/${chdOutletId}/orders`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({
        orderType: 'DINE_IN',
        tableId: chdT05Id,
        guestCount: 2,
        items: [{ menuItemId: margheritaId, quantity: 1 }],
      });
    const oldSend = await request(app)
      .post(`/api/orders/${oldOrder.body.data.id}/send-to-kitchen`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .set('Idempotency-Key', 'inv-s9-old')
      .send({});
    const oldKotId = oldSend.body.data.kot.id;

    // Brand Admin edits Margherita Pizza recipe: cheese 100g -> 150g
    const putRecipe = await request(app)
      .put(`/api/menu/items/${margheritaId}/recipe`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        components: [
          { ingredientId: flourId, quantityPerUnit: 200 },
          { ingredientId: cheeseId, quantityPerUnit: 150 },
          { ingredientId: sauceId, quantityPerUnit: 80 },
        ],
      });
    expect(putRecipe.status).toBe(200);
    expect(putRecipe.body.data.components).toHaveLength(3);

    // Send new KOT of 1 Margherita Pizza (snapshot: 150g cheese)
    const newOrder = await request(app)
      .post(`/api/outlets/${chdOutletId}/orders`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({
        orderType: 'DINE_IN',
        tableId: chdT06Id,
        guestCount: 2,
        items: [{ menuItemId: margheritaId, quantity: 1 }],
      });
    const newSend = await request(app)
      .post(`/api/orders/${newOrder.body.data.id}/send-to-kitchen`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .set('Idempotency-Key', 'inv-s9-new')
      .send({});
    const newKotId = newSend.body.data.kot.id;

    // Start preparing both KOTs: old consumes 100g, new consumes 150g -> 1000 - 250 = 750g
    const prepOld = await request(app)
      .patch(`/api/kitchen/tickets/${oldKotId}/status`)
      .set('Authorization', `Bearer ${chdKitchenToken}`)
      .send({ status: 'PREPARING' });
    expect(prepOld.status).toBe(200);

    const prepNew = await request(app)
      .patch(`/api/kitchen/tickets/${newKotId}/status`)
      .set('Authorization', `Bearer ${chdKitchenToken}`)
      .send({ status: 'PREPARING' });
    expect(prepNew.status).toBe(200);

    const chdInv = await request(app)
      .get(`/api/outlets/${chdOutletId}/inventory?search=Mozzarella`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(chdInv.body.data[0].balance).toBe(750);
  });

  it('allows preparing and completing an item with no configured recipe without stock movements', async () => {
    const waterRecipe = await request(app)
      .get(`/api/menu/items/${waterId}/recipe`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(waterRecipe.body.data.components).toHaveLength(0);

    const waterOrder = await request(app)
      .post(`/api/outlets/${chdOutletId}/orders`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({
        orderType: 'DINE_IN',
        tableId: chdT07Id,
        guestCount: 1,
        items: [{ menuItemId: waterId, quantity: 2 }],
      });
    const waterSend = await request(app)
      .post(`/api/orders/${waterOrder.body.data.id}/send-to-kitchen`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .set('Idempotency-Key', 'inv-water-1')
      .send({});
    const waterKotId = waterSend.body.data.kot.id;

    const prepWater = await request(app)
      .patch(`/api/kitchen/tickets/${waterKotId}/status`)
      .set('Authorization', `Bearer ${chdKitchenToken}`)
      .send({ status: 'PREPARING' });
    expect(prepWater.status).toBe(200);

    const readyWater = await request(app)
      .patch(`/api/kitchen/tickets/${waterKotId}/status`)
      .set('Authorization', `Bearer ${chdKitchenToken}`)
      .send({ status: 'READY' });
    expect(readyWater.status).toBe(200);

    const rec = await request(app)
      .get('/api/inventory/reconciliation')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(rec.body.data.healthy).toBe(true);
  });

  it('supports updating ingredient low-stock thresholds per outlet and across all outlets', async () => {
    // Override Refined Flour threshold only for Chandigarh (CHD) above its 10000g opening stock
    const chdOverride = await request(app)
      .patch(`/api/inventory/ingredients/${flourId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ outletId: chdOutletId, lowStockThreshold: 12000 });
    expect(chdOverride.status).toBe(200);
    expect(chdOverride.body.data.outletThresholds[chdOutletId]).toBe(12000);
    expect(chdOverride.body.data.outletThresholds[mohOutletId]).not.toBe(12000);

    // CHD stock endpoint sees new 12000 threshold & marks low stock accordingly
    const chdStock = await request(app)
      .get(`/api/outlets/${chdOutletId}/inventory?search=Refined%20Flour`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(chdStock.body.data[0].lowStockThreshold).toBe(12000);
    expect(chdStock.body.data[0].isLowStock).toBe(true);

    // Updating threshold without outletId applies uniformly to ALL outlets (clears per-outlet overrides)
    const allUpdate = await request(app)
      .patch(`/api/inventory/ingredients/${flourId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ lowStockThreshold: 250 });
    expect(allUpdate.status).toBe(200);
    expect(allUpdate.body.data.lowStockThreshold).toBe(250);
    expect(allUpdate.body.data.outletThresholds[chdOutletId]).toBe(250);
    expect(allUpdate.body.data.outletThresholds[mohOutletId]).toBe(250);

    // Setting different per-outlet overrides & global default with preserveOutletOverrides keeps distinct values
    const batchThresholds = await request(app)
      .patch(`/api/inventory/ingredients/${flourId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        lowStockThreshold: 300,
        preserveOutletOverrides: true,
        outletThresholds: [
          { outletId: chdOutletId, lowStockThreshold: 900 },
          { outletId: mohOutletId, lowStockThreshold: 450 },
        ],
      });
    expect(batchThresholds.status).toBe(200);
    expect(batchThresholds.body.data.lowStockThreshold).toBe(300);
    expect(batchThresholds.body.data.outletThresholds[chdOutletId]).toBe(900);
    expect(batchThresholds.body.data.outletThresholds[mohOutletId]).toBe(450);

    // Clearing only Mohali override reverts Mohali to 300 while Chandigarh remains 900
    const clearMoh = await request(app)
      .patch(`/api/inventory/ingredients/${flourId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ outletId: mohOutletId, lowStockThreshold: null });
    expect(clearMoh.status).toBe(200);
    expect(clearMoh.body.data.outletThresholds[mohOutletId]).toBe(300);
    expect(clearMoh.body.data.outletThresholds[chdOutletId]).toBe(900);
  });

  it('tracks running ledger balanceAfter accurately and guards ingredient deactivation or baseUnit change when in use', async () => {
    // Filtered ledger query must preserve true running balanceAfter across movements
    const fullLedger = await request(app)
      .get(`/api/inventory/ledger?outletId=${chdOutletId}&ingredientId=${cheeseId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(fullLedger.status).toBe(200);
    expect(fullLedger.body.data.length).toBeGreaterThanOrEqual(2);
    expect(fullLedger.body.data[0].balanceAfter).toBe(750);

    const kotOnlyLedger = await request(app)
      .get(`/api/inventory/ledger?outletId=${chdOutletId}&ingredientId=${cheeseId}&movementType=KOT_CONSUMPTION`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(kotOnlyLedger.status).toBe(200);
    expect(kotOnlyLedger.body.data[0].balanceAfter).toBe(750);

    // Block deactivating an ingredient referenced by an active dish recipe
    const deactivateUsed = await request(app)
      .patch(`/api/inventory/ingredients/${cheeseId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    expect(deactivateUsed.status).toBe(409);
    expect(deactivateUsed.body.error.code).toBe('INGREDIENT_IN_RECIPE');

    // Block changing baseUnit when ingredient has recipe or movement history
    const changeUsedUnit = await request(app)
      .patch(`/api/inventory/ingredients/${cheeseId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ baseUnit: 'piece' });
    expect(changeUsedUnit.status).toBe(409);
    expect(changeUsedUnit.body.error.code).toBe('INGREDIENT_IN_USE');

    // Unused ingredient without movements or recipes can still change baseUnit and deactivate
    const unusedCreate = await request(app)
      .post('/api/inventory/ingredients')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Fresh Mint Leaves', baseUnit: 'g', lowStockThreshold: 20, openingBalances: [] });
    expect(unusedCreate.status).toBe(201);
    const unusedId = unusedCreate.body.data.id;

    const unitChange = await request(app)
      .patch(`/api/inventory/ingredients/${unusedId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ baseUnit: 'piece', isActive: false });
    expect(unitChange.status).toBe(200);
    expect(unitChange.body.data.baseUnit).toBe('piece');
    expect(unitChange.body.data.isActive).toBe(false);
  });

  it('reports outletQueued from NEW KOTs in inventory ingredients for Admin & Kitchen consistency', async () => {
    const orderRes = await request(app)
      .post(`/api/outlets/${chdOutletId}/orders`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({
        orderType: 'TAKEAWAY',
        customerLabel: 'Queue Check Guest',
        items: [{ menuItemId: margheritaId, quantity: 1 }],
      });
    expect(orderRes.status).toBe(201);

    const beforeIngs = await request(app)
      .get('/api/inventory/ingredients')
      .set('Authorization', `Bearer ${adminToken}`);
    const beforeCheese = beforeIngs.body.data.find((i) => i.id === cheeseId);
    const queuedBefore = Number(beforeCheese.outletQueued?.[chdOutletId] ?? 0);

    const sendRes = await request(app)
      .post(`/api/orders/${orderRes.body.data.id}/send-to-kitchen`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .set('Idempotency-Key', 'inv-queue-sync-1')
      .send({ enforceStockCheck: true });
    expect(sendRes.status).toBe(201);

    const afterIngs = await request(app)
      .get('/api/inventory/ingredients')
      .set('Authorization', `Bearer ${adminToken}`);
    const afterCheese = afterIngs.body.data.find((i) => i.id === cheeseId);
    // Test #3 above updated Margherita Pizza recipe in-place to 150g Mozzarella Cheese per portion
    expect(Number(afterCheese.outletQueued?.[chdOutletId] ?? 0)).toBe(queuedBefore + 150);

    // GET /api/inventory/recipes returns an Array containing seeded dish recipes (matching Kitchen Pantry)
    const allRecipes = await request(app)
      .get('/api/inventory/recipes')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(allRecipes.status).toBe(200);
    expect(Array.isArray(allRecipes.body.data)).toBe(true);
    expect(allRecipes.body.data.length).toBeGreaterThanOrEqual(23);
    const wrapRecipe = allRecipes.body.data.find((r) => r.itemName === 'Peri Peri Chicken Wrap');
    expect(wrapRecipe).toBeDefined();
    expect(wrapRecipe.components.length).toBeGreaterThanOrEqual(3);
  });
});
