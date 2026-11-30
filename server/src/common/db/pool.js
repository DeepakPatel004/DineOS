import pg from 'pg';

const { Pool } = pg;

/**
 * Creates a PostgreSQL connection pool configured for local or Neon PostgreSQL.
 */
export function createPool({ databaseUrl, dbSsl = false, max = 10 }) {
  if (!databaseUrl) {
    throw new Error('Cannot initialize PostgreSQL pool without a databaseUrl.');
  }

  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: dbSsl ? { rejectUnauthorized: false } : false,
    max,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 30_000,
  });

  pool.on('error', (err) => {
    console.error('[DB_POOL_ERROR]', err.message);
  });

  return pool;
}

/**
 * Runs a callback inside a single PostgreSQL transaction.
 * Automatically commits on success and rolls back on any error.
 */
export async function withTransaction(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      console.error('[DB_ROLLBACK_ERROR]', rollbackErr.message);
    }
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Checks PostgreSQL connectivity with a lightweight query.
 */
export async function checkDatabaseHealth(pool) {
  const start = process.hrtime.bigint();
  await pool.query('SELECT 1 AS ok');
  const latencyMs = Number(process.hrtime.bigint() - start) / 1_000_000;
  return {
    connected: true,
    latencyMs: Number(latencyMs.toFixed(2)),
  };
}
