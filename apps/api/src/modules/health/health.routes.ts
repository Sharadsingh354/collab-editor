import { Router } from 'express';
import type { Logger } from '@/lib/logger';
import { getHealth, type HealthChecks } from './health.service';

export function createHealthRouter(checks: HealthChecks, logger: Logger): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    const health = await getHealth(checks, {
      onFailure: (service, err) => logger.warn({ err, service }, 'health check failed'),
    });
    res.status(health.status === 'ok' ? 200 : 503).json(health);
  });

  return router;
}
