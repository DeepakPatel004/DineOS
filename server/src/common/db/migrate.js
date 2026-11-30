import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from '../../config/env.js';
import { createPool } from './pool.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_MIGRATIONS_DIR = path.resolve(__dirname, '../../../migrations');

function sha256(content) {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

async function ensureMigrationsTable(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY,
      checksum TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

async function listSqlFiles(migrationsDir) {
  const entries = await fs.readdir(migrationsDir, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.sql'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));
}

export async function getMigrationStatus(pool, migrationsDir = DEFAULT_MIGRATIONS_DIR) {
  const client = await pool.connect();
  try {
    await ensureMigrationsTable(client);
    const files = await listSqlFiles(migrationsDir);
    const { rows } = await client.query(
      'SELECT filename, checksum, applied_at FROM schema_migrations ORDER BY filename ASC'
    );
    const appliedMap = new Map(rows.map((row) => [row.filename, row]));

    return files.map((filename) => {
      const record = appliedMap.get(filename);
      return {
        filename,
        applied: Boolean(record),
        appliedAt: record ? record.applied_at : null,
      };
    });
  } finally {
    client.release();
  }
}

export async function runMigrations(pool, migrationsDir = DEFAULT_MIGRATIONS_DIR) {
  const client = await pool.connect();
  const appliedNow = [];

  try {
    await ensureMigrationsTable(client);
    const files = await listSqlFiles(migrationsDir);
    const { rows } = await client.query(
      'SELECT filename, checksum FROM schema_migrations'
    );
    const appliedMap = new Map(rows.map((row) => [row.filename, row.checksum]));

    for (const filename of files) {
      const fullPath = path.join(migrationsDir, filename);
      const sql = await fs.readFile(fullPath, 'utf8');
      const checksum = sha256(sql);

      if (appliedMap.has(filename)) {
        const previousChecksum = appliedMap.get(filename);
        if (previousChecksum !== checksum) {
          throw new Error(
            `Migration checksum mismatch for ${filename}. Do not modify already-applied migrations.`
          );
        }
        continue;
      }

      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query(
          'INSERT INTO schema_migrations (filename, checksum) VALUES ($1, $2)',
          [filename, checksum]
        );
        await client.query('COMMIT');
        appliedNow.push(filename);
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${filename} failed: ${err.message}`);
      }
    }

    return appliedNow;
  } finally {
    client.release();
  }
}

async function main() {
  const isStatusOnly = process.argv.includes('--status');
  const env = loadEnv();
  const pool = createPool({
    databaseUrl: env.databaseUrl,
    dbSsl: env.dbSsl,
  });

  try {
    if (isStatusOnly) {
      const status = await getMigrationStatus(pool);
      if (status.length === 0) {
        console.log('No SQL migration files found in server/migrations.');
      } else {
        for (const item of status) {
          const state = item.applied ? `APPLIED (${item.appliedAt.toISOString()})` : 'PENDING';
          console.log(`${item.filename}: ${state}`);
        }
      }
    } else {
      const applied = await runMigrations(pool);
      if (applied.length === 0) {
        console.log('Database is up to date. No pending migrations.');
      } else {
        console.log(`Applied ${applied.length} migration(s): ${applied.join(', ')}`);
      }
    }
  } finally {
    await pool.end();
  }
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === __filename;

if (isDirectExecution) {
  main().catch((err) => {
    console.error('[MIGRATE_ERROR]', err.message);
    process.exit(1);
  });
}
