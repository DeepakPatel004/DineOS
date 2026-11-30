import crypto from 'node:crypto';
import { unprocessable } from '../errors/AppError.js';

function canonicalStringify(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalStringify).join(',')}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalStringify(value[k])}`).join(',')}}`;
}

export function hashRequestPayload(payload) {
  return crypto.createHash('sha256').update(canonicalStringify(payload), 'utf8').digest('hex');
}

/**
 * Acquires or replays an idempotency record inside an active DB transaction.
 * Concurrent callers with the same (outletId, scope, key) serialize on the row lock.
 */
export async function beginIdempotency(client, { outletId, scope, key, requestHash }) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const inserted = await client.query(
      `INSERT INTO idempotency_record (outlet_id, scope, idempotency_key, request_hash, status)
       VALUES ($1, $2, $3, $4, 'IN_PROGRESS')
       ON CONFLICT (outlet_id, scope, idempotency_key) DO NOTHING
       RETURNING id`,
      [outletId, scope, key, requestHash]
    );

    if (inserted.rows.length > 0) {
      return { replay: false, recordId: inserted.rows[0].id };
    }

    const existing = await client.query(
      `SELECT id, request_hash, status, response_status, response_body
       FROM idempotency_record
       WHERE outlet_id = $1 AND scope = $2 AND idempotency_key = $3
       FOR UPDATE`,
      [outletId, scope, key]
    );

    if (existing.rows.length === 0) {
      // First writer rolled back before committing; retry acquiring the key once.
      continue;
    }

    const row = existing.rows[0];
    if (row.request_hash !== requestHash) {
      throw unprocessable(
        'IDEMPOTENCY_CONFLICT',
        'Idempotency-Key was already used with a different request payload.'
      );
    }

    if (row.status === 'COMPLETED') {
      return {
        replay: true,
        status: row.response_status,
        body: row.response_body,
      };
    }

    return { replay: false, recordId: row.id };
  }

  throw unprocessable('IDEMPOTENCY_RETRY_FAILED', 'Unable to acquire idempotency lock.');
}

export async function completeIdempotency(client, { recordId, responseStatus, responseBody }) {
  await client.query(
    `UPDATE idempotency_record
     SET status = 'COMPLETED',
         response_status = $1,
         response_body = $2
     WHERE id = $3`,
    [responseStatus, JSON.stringify(responseBody), recordId]
  );
}
