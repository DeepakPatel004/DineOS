import { seedDatabase } from '../../seed/seed.js';
import { runMigrations } from '../../src/common/db/migrate.js';
import { createPool } from '../../src/common/db/pool.js';
import { loadEnv } from '../../src/config/env.js';

export function getTestDbEnv({ enableCloudinary = false } = {}) {
  return loadEnv({
    ...process.env,
    NODE_ENV: 'test',
    ...(enableCloudinary
      ? {}
      : {
          CLOUDINARY_URL: '',
          CLOUDINARY_CLOUD_NAME: '',
          CLOUDINARY_API_KEY: '',
          CLOUDINARY_API_SECRET: '',
        }),
  });
}

export function createTestPool() {
  const env = getTestDbEnv();
  if (!env.databaseUrl) {
    return null;
  }
  return createPool({ databaseUrl: env.databaseUrl, dbSsl: env.dbSsl });
}

export async function truncateAllTables(pool) {
  await pool.query(`
    TRUNCATE TABLE
      payment_gateway_intent,
      payment,
      bill_line,
      bill,
      inventory_movement,
      outlet_inventory_balance,
      kot_status_history,
      order_line_cancellation,
      kot_recipe_snapshot,
      kot_line,
      kot,
      idempotency_record,
      order_line,
      orders,
      outlet_counter,
      recipe_component,
      ingredient,
      outlet_item_availability,
      menu_item,
      menu_category,
      dining_table,
      user_outlet,
      app_user,
      outlet,
      brand,
      audit_log
    RESTART IDENTITY CASCADE;
  `);
}

export async function prepareTestDatabase(pool) {
  await runMigrations(pool);
  await truncateAllTables(pool);
  return seedDatabase(pool, { bcryptRounds: 4 });
}
