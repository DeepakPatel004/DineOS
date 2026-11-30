import { checkDatabaseHealth } from '../../common/db/pool.js';
import { sendSuccess } from '../../common/http/response.js';

export function createHealthController({ dbPool, env, healthChecker = checkDatabaseHealth }) {
  return async function getHealth(_req, res) {
    const timestamp = new Date().toISOString();

    if (!dbPool) {
      return res.status(503).json({
        success: false,
        error: {
          code: 'DATABASE_NOT_CONFIGURED',
          message: 'Database pool is not initialized.',
        },
      });
    }

    try {
      const dbStatus = await healthChecker(dbPool);
      return sendSuccess(res, {
        status: 'ok',
        service: 'dineos-backend',
        environment: env.nodeEnv,
        database: {
          status: dbStatus.connected ? 'connected' : 'disconnected',
          latencyMs: dbStatus.latencyMs ?? null,
        },
        timestamp,
      });
    } catch (err) {
      console.error('[HEALTH_CHECK_FAILED]', err.message);
      return res.status(503).json({
        success: false,
        error: {
          code: 'DATABASE_UNAVAILABLE',
          message: 'Database connectivity check failed.',
        },
      });
    }
  };
}
