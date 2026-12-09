import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { ApiError } from '@collab/shared';

export interface RateLimitOptions {
  windowMs: number;
  limit: number;
}

export function createRateLimiter({ windowMs, limit }: RateLimitOptions): RequestHandler {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => {
      const body: ApiError = {
        code: 'RATE_LIMITED',
        message: 'Too many attempts. Wait a few minutes and try again.',
      };
      res.status(429).json(body);
    },
  });
}
