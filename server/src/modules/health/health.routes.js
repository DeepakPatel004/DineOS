import { Router } from 'express';
import { createHealthController } from './health.controller.js';

export function createHealthRouter({ dbPool, env, healthChecker }) {
  const router = Router();
  const getHealth = createHealthController({ dbPool, env, healthChecker });

  router.get('/', getHealth);

  return router;
}
