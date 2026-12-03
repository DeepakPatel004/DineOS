import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEMO_USER_PASSWORD } from '../seed/seed.js';
import { createApp } from '../src/app.js';
import { createTestPool, getTestDbEnv, prepareTestDatabase } from './helpers/testDb.js';

const env = getTestDbEnv();
const hasTestDb = Boolean(env.databaseUrl);

describe.skipIf(!hasTestDb)('Phase 3 — Menu, Dish Image Abstraction, Availability & Tables', () => {
  let pool;
  let app;
  let chdOutletId;
  let mohOutletId;
  let adminToken;
  let chdStaffToken;
  let chdKitchenToken;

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
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

  it('enforces role permissions and outlet isolation across menu and table routes', async () => {
    // Kitchen staff blocked from menus and tables
    expect(
      (await request(app).get('/api/menu/items').set('Authorization', `Bearer ${chdKitchenToken}`)).status
    ).toBe(403);
    expect(
      (await request(app).get(`/api/outlets/${chdOutletId}/tables`).set('Authorization', `Bearer ${chdKitchenToken}`)).status
    ).toBe(403);

    // Outlet staff can read own outlet menu/floors/tables, gets 404 on other outlet, 403 on master edits
    const chdMenu = await request(app)
      .get(`/api/outlets/${chdOutletId}/menu`)
      .set('Authorization', `Bearer ${chdStaffToken}`);
    expect(chdMenu.status).toBe(200);
    expect(chdMenu.body.data.categories).toHaveLength(5);
    expect(chdMenu.body.data.items).toHaveLength(24);

    const mohMenu = await request(app)
      .get(`/api/outlets/${mohOutletId}/menu`)
      .set('Authorization', `Bearer ${chdStaffToken}`);
    expect(mohMenu.status).toBe(404);

    const mohTables = await request(app)
      .get(`/api/outlets/${mohOutletId}/tables`)
      .set('Authorization', `Bearer ${chdStaffToken}`);
    expect(mohTables.status).toBe(404);

    const staffEditItem = await request(app)
      .post('/api/menu/categories')
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({ name: 'Unauthorized Cat' });
    expect(staffEditItem.status).toBe(403);

    const staffAddTable = await request(app)
      .post(`/api/outlets/${chdOutletId}/tables`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({ tableNumber: 'T99', seatingCapacity: 4 });
    expect(staffAddTable.status).toBe(403);
  });

  it('creates global menu items, defaults availability to off unless switched on, and propagates image updates across outlets', async () => {
    // Create category
    const catRes = await request(app)
      .post('/api/menu/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Desserts', displayOrder: 6 });
    expect(catRes.status).toBe(201);
    const categoryId = catRes.body.data.id;

    // Create item switched on ONLY in Chandigarh (missing Mohali -> unavailable)
    const itemRes = await request(app)
      .post('/api/menu/items')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId,
        name: 'Classic Tiramisu',
        description: 'Mascarpone and espresso soaked ladyfingers.',
        basePrice: 280,
        taxRate: 5,
        isVeg: true,
        availableOutletIds: [chdOutletId],
      });
    expect(itemRes.status).toBe(201);
    const itemId = itemRes.body.data.id;
    expect(itemRes.body.data.outletAvailability[chdOutletId]).toBe(true);
    expect(itemRes.body.data.outletAvailability[mohOutletId]).toBe(false);

    // Unsafe image URL rejected, binaryUpload explicitly rejected
    const badImg = await request(app)
      .post(`/api/menu/items/${itemId}/image`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ imageUrl: 'javascript:alert(1)' });
    expect(badImg.status).toBe(400);
    expect(badImg.body.error.code).toBe('INVALID_IMAGE_URL');

    const binaryAttempt = await request(app)
      .post(`/api/menu/items/${itemId}/image`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ binaryUpload: true });
    expect(binaryAttempt.status).toBe(400);
    expect(binaryAttempt.body.error.code).toBe('UPLOAD_STORAGE_NOT_CONFIGURED');

    // Update global image URL -> visible in both Chandigarh and Mohali views
    const newUrl = 'https://images.unsplash.com/photo-1571877227200-a0d98ea607e9?w=800';
    const imgRes = await request(app)
      .post(`/api/menu/items/${itemId}/image`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ imageUrl: newUrl });
    expect(imgRes.status).toBe(200);
    expect(imgRes.body.data.imageUrl).toBe(newUrl);

    const chdItem = await request(app)
      .get(`/api/menu/items/${itemId}?outletId=${chdOutletId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    const mohItem = await request(app)
      .get(`/api/menu/items/${itemId}?outletId=${mohOutletId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(chdItem.body.data.imageUrl).toBe(newUrl);
    expect(chdItem.body.data.isOrderable).toBe(true);
    expect(mohItem.body.data.imageUrl).toBe(newUrl);
    expect(mohItem.body.data.isOrderable).toBe(false);

    // Switching category inactive makes item unorderable in Chandigarh too
    await request(app)
      .patch(`/api/menu/categories/${categoryId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });

    const chdAfterCatOff = await request(app)
      .get(`/api/menu/items/${itemId}?outletId=${chdOutletId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(chdAfterCatOff.body.data.isOrderable).toBe(false);

    // Toggle availability & soft delete
    await request(app)
      .patch(`/api/outlets/${mohOutletId}/menu/items/${itemId}/availability`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isAvailable: true });

    const delRes = await request(app)
      .delete(`/api/menu/items/${itemId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.data.isActive).toBe(false);
  });

  it('supports floors, identical table numbers across outlets, and blocks deactivating an occupied table', async () => {
    // Floors list
    const floorsRes = await request(app)
      .get(`/api/outlets/${chdOutletId}/floors`)
      .set('Authorization', `Bearer ${chdStaffToken}`);
    expect(floorsRes.status).toBe(200);
    expect(floorsRes.body.data.map((f) => f.name)).toEqual(expect.arrayContaining(['Main Hall', 'Patio']));

    // Floor-filtered tables
    const mainHallRes = await request(app)
      .get(`/api/outlets/${chdOutletId}/floors/main-hall/tables`)
      .set('Authorization', `Bearer ${chdStaffToken}`);
    expect(mainHallRes.status).toBe(200);
    expect(mainHallRes.body.data).toHaveLength(5);
    expect(mainHallRes.body.data[0].derivedStatus).toBe('AVAILABLE');

    // Identical table number T09 created in both Chandigarh and Mohali without collision
    const chdT9 = await request(app)
      .post(`/api/outlets/${chdOutletId}/tables`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ tableNumber: 'T09', floorName: 'Patio', seatingCapacity: 4 });
    expect(chdT9.status).toBe(201);

    const mohT9 = await request(app)
      .post(`/api/outlets/${mohOutletId}/tables`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ tableNumber: 'T09', floorName: 'Patio', seatingCapacity: 4 });
    expect(mohT9.status).toBe(201);

    // Duplicate T09 in same outlet rejected
    const dupT9 = await request(app)
      .post(`/api/outlets/${chdOutletId}/tables`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ tableNumber: 'T09', floorName: 'Patio', seatingCapacity: 4 });
    expect(dupT9.status).toBe(409);
    expect(dupT9.body.error.code).toBe('TABLE_NUMBER_EXISTS');

    // Open an order directly in DB on T09 to verify derived occupancy and deactivation guard
    const { rows: [brand] } = await pool.query('SELECT id FROM brand LIMIT 1');
    const { rows: [admin] } = await pool.query("SELECT id FROM app_user WHERE email = 'admin@urbanfork.in'");
    await pool.query(
      `INSERT INTO orders (brand_id, outlet_id, order_number, order_type, table_id, status, guest_count, created_by)
       VALUES ($1, $2, 'CHD-ORD-TEST-T9', 'DINE_IN', $3, 'ACTIVE', 3, $4)`,
      [brand.id, chdOutletId, chdT9.body.data.id, admin.id]
    );

    const activeOrderCheck = await request(app)
      .get(`/api/outlets/${chdOutletId}/tables/${chdT9.body.data.id}/active-order`)
      .set('Authorization', `Bearer ${chdStaffToken}`);
    expect(activeOrderCheck.status).toBe(200);
    expect(activeOrderCheck.body.data.table.derivedStatus).toBe('OCCUPIED');
    expect(activeOrderCheck.body.data.activeOrder.guestCount).toBe(3);

    const deactivateOccupied = await request(app)
      .patch(`/api/tables/${chdT9.body.data.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    expect(deactivateOccupied.status).toBe(409);
    expect(deactivateOccupied.body.error.code).toBe('TABLE_OCCUPIED');
  });

  it('rejects out-of-floor coordinates, table-on-table overlaps, and non-admin table moves', async () => {
    const mainHallRes = await request(app)
      .get(`/api/outlets/${chdOutletId}/floors/main-hall/tables`)
      .set('Authorization', `Bearer ${adminToken}`);
    const t01 = mainHallRes.body.data.find((t) => t.tableNumber === 'T01');
    const t02 = mainHallRes.body.data.find((t) => t.tableNumber === 'T02');
    expect(t01).toBeDefined();
    expect(t02).toBeDefined();

    // Outlet staff cannot reposition tables
    const staffMove = await request(app)
      .patch(`/api/tables/${t01.id}`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({ posX: 700, posY: 320 });
    expect(staffMove.status).toBe(403);

    // Out-of-floor bounds rejected (too close to edge or beyond max canvas)
    const tooLeft = await request(app)
      .patch(`/api/tables/${t01.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ posX: 10, posY: 140 });
    expect(tooLeft.status).toBe(400);
    expect(tooLeft.body.error.code).toBe('TABLE_OUT_OF_BOUNDS');

    const tooFarRight = await request(app)
      .patch(`/api/tables/${t01.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ posX: 1390, posY: 140 });
    expect(tooFarRight.status).toBe(400);
    expect(tooFarRight.body.error.code).toBe('TABLE_OUT_OF_BOUNDS');

    // Overlapping another table on same floor rejected (409 TABLE_OVERLAP)
    const overlapMove = await request(app)
      .patch(`/api/tables/${t01.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ posX: t02.x, posY: t02.y });
    expect(overlapMove.status).toBe(409);
    expect(overlapMove.body.error.code).toBe('TABLE_OVERLAP');

    // Creating a new table directly on top of T02 also rejected
    const overlapCreate = await request(app)
      .post(`/api/outlets/${chdOutletId}/tables`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        tableNumber: 'T10',
        floorName: 'Main Hall',
        seatingCapacity: 4,
        posX: t02.x + 10,
        posY: t02.y,
      });
    expect(overlapCreate.status).toBe(409);
    expect(overlapCreate.body.error.code).toBe('TABLE_OVERLAP');

    // Moving T01 to a valid free space succeeds
    const validMove = await request(app)
      .patch(`/api/tables/${t01.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ posX: 780, posY: 320 });
    expect(validMove.status).toBe(200);
    expect(validMove.body.data.x).toBe(780);
    expect(validMove.body.data.y).toBe(320);
  });

  it('scopes table numbers per floor and reactivates soft-deleted table numbers cleanly', async () => {
    // Creating T06 on Main Hall SUCCEEDS even though T06 is active on Patio
    const crossFloorSameNumber = await request(app)
      .post(`/api/outlets/${chdOutletId}/tables`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        tableNumber: 'T06',
        floorName: 'Main Hall',
        seatingCapacity: 4,
      });
    expect(crossFloorSameNumber.status).toBe(201);
    expect(crossFloorSameNumber.body.data.tableNumber).toBe('T06');
    expect(crossFloorSameNumber.body.data.floorName).toBe('Main Hall');

    // Creating duplicate T06 on Patio (same floor) returns 409
    const sameFloorDup = await request(app)
      .post(`/api/outlets/${chdOutletId}/tables`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        tableNumber: 'T06',
        floorName: 'Patio',
        seatingCapacity: 4,
      });
    expect(sameFloorDup.status).toBe(409);
    expect(sameFloorDup.body.error.code).toBe('TABLE_NUMBER_EXISTS');
    expect(sameFloorDup.body.error.message).toContain('Patio');

    // Simulate a soft-deleted table on Main Hall -> recreating it on Main Hall reactivates cleanly
    const t05Res = await request(app)
      .get(`/api/outlets/${chdOutletId}/tables`)
      .set('Authorization', `Bearer ${adminToken}`);
    const t05 = t05Res.body.data.find((t) => t.tableNumber === 'T05' && t.floorName === 'Main Hall');
    expect(t05).toBeDefined();

    await pool.query('UPDATE dining_table SET is_active = FALSE WHERE id = $1', [t05.id]);

    const recreateT05 = await request(app)
      .post(`/api/outlets/${chdOutletId}/tables`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        tableNumber: 'T05',
        floorName: 'Main Hall',
        seatingCapacity: 6,
        shape: 'rectangle',
      });
    expect(recreateT05.status).toBe(201);
    expect(recreateT05.body.data.id).toBe(t05.id);
    expect(recreateT05.body.data.floorName).toBe('Main Hall');
  });

  it('enforces per-shape capacity multiples/bounds and preserves standalone position updates', async () => {
    const oddSquare = await request(app)
      .post(`/api/outlets/${chdOutletId}/tables`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        tableNumber: 'T18',
        floorName: 'Patio',
        shape: 'square',
        seatingCapacity: 3,
      });
    expect(oddSquare.status).toBe(400);
    expect(oddSquare.body.error.code).toBe('INVALID_TABLE_CAPACITY');

    const overMaxSquare = await request(app)
      .post(`/api/outlets/${chdOutletId}/tables`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        tableNumber: 'T18',
        floorName: 'Patio',
        shape: 'square',
        seatingCapacity: 6,
      });
    expect(overMaxSquare.status).toBe(400);
    expect(overMaxSquare.body.error.code).toBe('INVALID_TABLE_CAPACITY');

    const rect10 = await request(app)
      .post(`/api/outlets/${chdOutletId}/tables`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        tableNumber: 'T19',
        floorName: 'Patio',
        shape: 'rectangle',
        seatingCapacity: 10,
        posX: 600,
        posY: 420,
      });
    expect(rect10.status).toBe(201);
    expect(rect10.body.data.seatingCapacity).toBe(10);
    expect(rect10.body.data.width).toBe(204);
    expect(rect10.body.data.height).toBe(94);

    const t19Id = rect10.body.data.id;
    const moved = await request(app)
      .patch(`/api/tables/${t19Id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ posX: 648, posY: 444 });
    expect(moved.status).toBe(200);
    expect(moved.body.data.x).toBe(648);
    expect(moved.body.data.y).toBe(444);

    const invalidRound = await request(app)
      .patch(`/api/tables/${t19Id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ shape: 'round', seatingCapacity: 8 });
    expect(invalidRound.status).toBe(400);
    expect(invalidRound.body.error.code).toBe('INVALID_TABLE_CAPACITY');
  });

  it('creates a new outlet and deletes it cleanly without audit_log foreign-key errors', async () => {
    const createOutletRes = await request(app)
      .post('/api/outlets')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Ludhiana Pop-up', city: 'Ludhiana', code: 'LDH' });
    expect(createOutletRes.status).toBe(201);
    const outletId = createOutletRes.body.data.id;

    const deleteOutletRes = await request(app)
      .delete(`/api/outlets/${outletId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(deleteOutletRes.status).toBe(200);
    expect(deleteOutletRes.body.data.deleted).toBe(true);
  });

  it('blocks deleting non-empty categories and deletes empty categories cleanly', async () => {
    const catList = await request(app)
      .get('/api/menu/categories?includeInactive=true')
      .set('Authorization', `Bearer ${adminToken}`);
    const nonEmptyCat = catList.body.data[0];

    const blockedRes = await request(app)
      .delete(`/api/menu/categories/${nonEmptyCat.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(blockedRes.status).toBe(409);
    expect(blockedRes.body.error.code).toBe('CATEGORY_HAS_ITEMS');

    const emptyCatRes = await request(app)
      .post('/api/menu/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Temporary Combos', displayOrder: 99 });
    expect(emptyCatRes.status).toBe(201);

    const deletedRes = await request(app)
      .delete(`/api/menu/categories/${emptyCatRes.body.data.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(deletedRes.status).toBe(200);
    expect(deletedRes.body.data.deleted).toBe(true);
  });

  it('safely archives instead of 500-crashing when permanently deleting a dish held in an open draft order', async () => {
    const catList = await request(app)
      .get('/api/menu/categories')
      .set('Authorization', `Bearer ${adminToken}`);
    const catId = catList.body.data[0].id;

    const dishRes = await request(app)
      .post('/api/menu/items')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId: catId,
        name: 'Limited Saffron Tart',
        description: 'Seasonal limited dessert',
        basePrice: 250,
        taxRate: 5,
        isVeg: true,
        availableOutletIds: [chdOutletId],
      });
    expect(dishRes.status).toBe(201);
    const dishId = dishRes.body.data.id;

    // Staff puts this dish into an unsubmitted Takeaway draft order
    const orderRes = await request(app)
      .post(`/api/outlets/${chdOutletId}/orders`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({
        orderType: 'TAKEAWAY',
        customerLabel: 'Draft Race Guest',
        items: [{ menuItemId: dishId, quantity: 1 }],
      });
    expect(orderRes.status).toBe(201);

    // Admin tries to permanently delete the dish -> archives cleanly instead of FK 500 crash
    const delDish = await request(app)
      .delete(`/api/menu/items/${dishId}?permanent=true`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delDish.status).toBe(200);
    expect(delDish.body.data.deleted).toBe(false);
    expect(delDish.body.data.archived).toBe(true);

    // Attempting Send to Kitchen on that draft fails cleanly with 409 ITEM_UNAVAILABLE
    const sendRes = await request(app)
      .post(`/api/orders/${orderRes.body.data.id}/send-to-kitchen`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .set('Idempotency-Key', 'kot-deleted-draft-dish')
      .send({});
    expect(sendRes.status).toBe(409);
    expect(sendRes.body.error.code).toBe('ITEM_UNAVAILABLE');
  });
});
