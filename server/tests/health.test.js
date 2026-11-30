import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../src/app.js';
import { AppError } from '../src/common/errors/AppError.js';
import { errorHandler, notFoundHandler } from '../src/common/errors/errorHandler.js';
import { validate } from '../src/common/middleware/validate.js';
import { loadEnv } from '../src/config/env.js';

describe('Phase 0 — Project foundation', () => {
  it('GET /api/health returns 200 when database is connected', async () => {
    const app = createApp({
      env: { nodeEnv: 'test', isTest: true, corsOrigin: 'http://localhost:5173' },
      dbPool: {},
      healthChecker: async () => ({ connected: true, latencyMs: 1.5 }),
    });

    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe('ok');
    expect(res.body.data.database).toEqual({
      status: 'connected',
      latencyMs: 1.5,
    });
    expect(typeof res.body.data.timestamp).toBe('string');
  });

  it('GET /api/health returns 503 when database check fails without leaking internals', async () => {
    const app = createApp({
      env: { nodeEnv: 'test', isTest: true },
      dbPool: {},
      healthChecker: async () => {
        throw new Error('password authentication failed for postgres://secret@host/db');
      },
    });

    const res = await request(app).get('/api/health');

    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      success: false,
      error: {
        code: 'DATABASE_UNAVAILABLE',
        message: 'Database connectivity check failed.',
      },
    });
    expect(JSON.stringify(res.body)).not.toContain('postgres://');
  });

  it('GET /api/health returns 503 when dbPool is missing', async () => {
    const app = createApp({
      env: { nodeEnv: 'test', isTest: true },
      dbPool: null,
    });

    const res = await request(app).get('/api/health');
    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('DATABASE_NOT_CONFIGURED');
  });

  it('returns consistent 404 JSON format for unknown routes', async () => {
    const app = createApp({
      env: { nodeEnv: 'test', isTest: true },
      dbPool: {},
      healthChecker: async () => ({ connected: true, latencyMs: 1 }),
    });

    const res = await request(app).get('/api/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      success: false,
      error: {
        code: 'ROUTE_NOT_FOUND',
        message: 'Route GET /api/does-not-exist not found.',
      },
    });
  });

  it('validates requests with Zod middleware and formats errors consistently', async () => {
    const app = createApp({
      env: { nodeEnv: 'test', isTest: true },
      dbPool: {},
      healthChecker: async () => ({ connected: true, latencyMs: 1 }),
    });

    // Mount a temporary test route before error handlers using a fresh express router via errorHandler check
    const express = (await import('express')).default;
    const testApp = express();
    testApp.use(express.json());
    testApp.post(
      '/test-validate',
      validate({
        body: z.object({
          quantity: z.number().int().positive(),
        }),
      }),
      (req, res) => res.json({ success: true, data: req.body })
    );
    testApp.get('/test-app-error', () => {
      throw new AppError(409, 'TABLE_OCCUPIED', 'Table is already occupied.');
    });
    testApp.get('/test-unexpected', () => {
      throw new Error('secret stack internal detail');
    });
    testApp.use(notFoundHandler);
    testApp.use(errorHandler);

    const invalidRes = await request(testApp)
      .post('/test-validate')
      .send({ quantity: -1 });
    expect(invalidRes.status).toBe(400);
    expect(invalidRes.body.success).toBe(false);
    expect(invalidRes.body.error.code).toBe('VALIDATION_ERROR');
    expect(invalidRes.body.error.details[0].path).toBe('quantity');

    const appErrRes = await request(testApp).get('/test-app-error');
    expect(appErrRes.status).toBe(409);
    expect(appErrRes.body).toEqual({
      success: false,
      error: {
        code: 'TABLE_OCCUPIED',
        message: 'Table is already occupied.',
      },
    });

    const unexpectedRes = await request(testApp).get('/test-unexpected');
    expect(unexpectedRes.status).toBe(500);
    expect(unexpectedRes.body).toEqual({
      success: false,
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected internal error occurred.',
      },
    });
    expect(JSON.stringify(unexpectedRes.body)).not.toContain('secret stack');

    // Suppress unused variable warning while ensuring app creation works cleanly
    expect(app).toBeDefined();
  });

  it('requires DATABASE_URL and JWT_SECRET in non-test environments', () => {
    expect(() =>
      loadEnv({ NODE_ENV: 'development', PORT: '4000' })
    ).toThrow(/DATABASE_URL is required/);

    expect(() =>
      loadEnv({
        NODE_ENV: 'development',
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/dineos',
      })
    ).toThrow(/JWT_SECRET is required/);

    const valid = loadEnv({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://user:pass@ep-test.neon.tech/dineos?sslmode=require',
      JWT_SECRET: 'a-very-long-test-secret-key-1234',
    });
    expect(valid.dbSsl).toBe(true);
    expect(valid.isProduction).toBe(true);
  });

  it('enforces sliding-window rate limits with 429 RATE_LIMITED', async () => {
    const express = (await import('express')).default;
    const { createRateLimiter } = await import('../src/common/middleware/rateLimit.js');

    const rlApp = express();
    rlApp.use(createRateLimiter({ windowMs: 60_000, maxRequests: 2, keyPrefix: 'test-rl', enabled: true }));
    rlApp.get('/ping', (_req, res) => res.json({ ok: true }));
    rlApp.use(errorHandler);

    expect((await request(rlApp).get('/ping')).status).toBe(200);
    expect((await request(rlApp).get('/ping')).status).toBe(200);
    const blocked = await request(rlApp).get('/ping');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
  });
});
