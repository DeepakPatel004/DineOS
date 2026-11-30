import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestPool, getTestDbEnv, prepareTestDatabase } from './helpers/testDb.js';

const env = getTestDbEnv();
const hasTestDb = Boolean(env.databaseUrl);

describe.skipIf(!hasTestDb)('Phase 1 — PostgreSQL schema, migrations, seed & DB guards', () => {
  let pool;
  let chdOutletId;
  let mohOutletId;
  let adminId;
  let chdTable1Id;
  let mohTable1Id;
  let lotusStemId;

  beforeAll(async () => {
    pool = createTestPool();
    const summary = await prepareTestDatabase(pool);
    chdOutletId = summary.outlets.CHD;
    mohOutletId = summary.outlets.MOH;

    const { rows: [admin] } = await pool.query(
      "SELECT id FROM app_user WHERE email = 'admin@urbanfork.in'"
    );
    adminId = admin.id;

    const { rows: [chdT1] } = await pool.query(
      "SELECT id FROM dining_table WHERE outlet_id = $1 AND table_number = 'T01'",
      [chdOutletId]
    );
    chdTable1Id = chdT1.id;

    const { rows: [mohT1] } = await pool.query(
      "SELECT id FROM dining_table WHERE outlet_id = $1 AND table_number = 'T01'",
      [mohOutletId]
    );
    mohTable1Id = mohT1.id;

    const { rows: [lotus] } = await pool.query(
      "SELECT id FROM menu_item WHERE name = 'Crispy Lotus Stem'"
    );
    lotusStemId = lotus.id;
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

  it('seeds Urban Fork with expected counts and outlet-specific menu orderability', async () => {
    const counts = await pool.query(`
      SELECT
        (SELECT COUNT(*)::int FROM brand) AS brands,
        (SELECT COUNT(*)::int FROM outlet) AS outlets,
        (SELECT COUNT(*)::int FROM app_user) AS users,
        (SELECT COUNT(*)::int FROM dining_table) AS tables,
        (SELECT COUNT(*)::int FROM menu_category) AS categories,
        (SELECT COUNT(*)::int FROM menu_item) AS items,
        (SELECT COUNT(*)::int FROM ingredient) AS ingredients,
        (SELECT COUNT(DISTINCT menu_item_id)::int FROM recipe_component) AS recipe_items,
        (SELECT COUNT(*)::int FROM outlet_inventory_balance) AS balances
    `);

    expect(counts.rows[0]).toEqual({
      brands: 1,
      outlets: 2,
      users: 5,
      tables: 16,
      categories: 5,
      items: 24,
      ingredients: 28,
      recipe_items: 17,
      balances: 56,
    });

    const menuCheck = await pool.query(
      `SELECT outlet_id, COUNT(*) FILTER (WHERE is_orderable)::int AS orderable_count
       FROM v_outlet_menu
       GROUP BY outlet_id`
    );
    const byOutlet = new Map(menuCheck.rows.map((r) => [r.outlet_id, r.orderable_count]));
    expect(byOutlet.get(chdOutletId)).toBe(24);
    expect(byOutlet.get(mohOutletId)).toBe(23);
  });

  it('enforces single open dine-in order per table and prevents cross-outlet table attachment', async () => {
    const { rows: [brand] } = await pool.query('SELECT id FROM brand LIMIT 1');

    // Open T01 in Chandigarh
    await pool.query(
      `INSERT INTO orders (brand_id, outlet_id, order_number, order_type, table_id, created_by)
       VALUES ($1, $2, 'CHD-ORD-TEST-1', 'DINE_IN', $3, $4)`,
      [brand.id, chdOutletId, chdTable1Id, adminId]
    );

    // Concurrent/second open order on same table T01 fails with 23505
    await expect(
      pool.query(
        `INSERT INTO orders (brand_id, outlet_id, order_number, order_type, table_id, created_by)
         VALUES ($1, $2, 'CHD-ORD-TEST-2', 'DINE_IN', $3, $4)`,
        [brand.id, chdOutletId, chdTable1Id, adminId]
      )
    ).rejects.toMatchObject({ code: '23505' });

    // Cross-outlet table attachment fails FK (table_id, outlet_id)
    await expect(
      pool.query(
        `INSERT INTO orders (brand_id, outlet_id, order_number, order_type, table_id, created_by)
         VALUES ($1, $2, 'CHD-ORD-TEST-3', 'DINE_IN', $3, $4)`,
        [brand.id, chdOutletId, mohTable1Id, adminId]
      )
    ).rejects.toMatchObject({ code: '23503' });
  });

  it('blocks ordering an item that is unavailable in the target outlet at DB trigger level', async () => {
    const { rows: [brand] } = await pool.query('SELECT id FROM brand LIMIT 1');
    const { rows: [mohOrder] } = await pool.query(
      `INSERT INTO orders (brand_id, outlet_id, order_number, order_type, table_id, created_by)
       VALUES ($1, $2, 'MOH-ORD-TEST-1', 'DINE_IN', $3, $4)
       RETURNING id`,
      [brand.id, mohOutletId, mohTable1Id, adminId]
    );

    await expect(
      pool.query(
        `INSERT INTO order_line (
           order_id, outlet_id, menu_item_id, item_name_snapshot, unit_price_snapshot, tax_rate_snapshot, quantity
         )
         VALUES ($1, $2, $3, 'Crispy Lotus Stem', 240.00, 5.00, 1)`,
        [mohOrder.id, mohOutletId, lotusStemId]
      )
    ).rejects.toThrow(/ITEM_UNAVAILABLE/);
  });

  it('blocks negative stock adjustments and maintains zero rows in all reconciliation views', async () => {
    const { rows: [cheese] } = await pool.query(
      "SELECT id FROM ingredient WHERE name = 'Mozzarella Cheese'"
    );

    await expect(
      pool.query(
        `INSERT INTO inventory_movement (
           outlet_id, ingredient_id, movement_type, quantity_delta, reason, created_by
         )
         VALUES ($1, $2, 'MANUAL_ADJUSTMENT', -5000.000, 'Over-deduction test', $3)`,
        [chdOutletId, cheese.id, adminId]
      )
    ).rejects.toThrow(/INSUFFICIENT_STOCK/);

    const invRec = await pool.query('SELECT * FROM v_inventory_reconciliation');
    const ordRec = await pool.query('SELECT * FROM v_order_line_reconciliation');
    const billRec = await pool.query('SELECT * FROM v_bill_reconciliation');

    expect(invRec.rows).toHaveLength(0);
    expect(ordRec.rows).toHaveLength(0);
    expect(billRec.rows).toHaveLength(0);
  });
});
