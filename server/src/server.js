import { createApp } from './app.js';
import { createPool } from './common/db/pool.js';
import { loadEnv } from './config/env.js';

async function bootstrap() {
  const env = loadEnv();
  const dbPool = createPool({
    databaseUrl: env.databaseUrl,
    dbSsl: env.dbSsl,
  });

  const app = createApp({ env, dbPool });

  const server = app.listen(env.port, () => {
    console.info(`DineOS backend listening on port ${env.port} (${env.nodeEnv})`);
  });

  async function shutdown(signal) {
    console.info(`Received ${signal}. Shutting down gracefully...`);
    server.close(async () => {
      try {
        await dbPool.end();
        console.info('Database pool closed.');
        process.exit(0);
      } catch (err) {
        console.error('Error closing database pool:', err.message);
        process.exit(1);
      }
    });
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  console.error('[STARTUP_ERROR]', err.message);
  process.exit(1);
});
