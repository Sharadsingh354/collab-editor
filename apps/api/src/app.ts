import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { Env } from '@/config/env';
import type { Database } from '@/db/client';
import type { Logger } from '@/lib/logger';
import { errorHandler, notFoundHandler } from '@/middleware/error-handler';
import { createRateLimiter, type RateLimitOptions } from '@/middleware/rate-limit';
import { requireSameOrigin } from '@/middleware/same-origin';
import { createAuthRouter } from '@/modules/auth/auth.routes';
import { createAuthService } from '@/modules/auth/auth.service';
import { argon2Hasher, type PasswordHasher } from '@/modules/auth/passwords';
import { createTokenService } from '@/modules/auth/tokens';
import { createDocumentsRouter } from '@/modules/documents/documents.routes';
import { createDocumentsService } from '@/modules/documents/documents.service';
import type { ImageStorage } from '@/modules/uploads/image-storage';
import { createUploadsRouter } from '@/modules/uploads/uploads.routes';
import { createCollaborationRouter } from '@/modules/collaboration/collaboration.routes';
import type { CollaborationServer } from '@/modules/collaboration/server';
import { createPermissionService } from '@/modules/permissions/permissions.service';
import { createLinksRouter, createSharingRouter } from '@/modules/sharing/sharing.routes';
import { createSharingService } from '@/modules/sharing/sharing.service';
import { createVersionsRouter } from '@/modules/versions/versions.routes';
import { createVersionsService } from '@/modules/versions/versions.service';
import { createVersionsRepository } from '@/modules/versions/versions.repository';
import { createHealthRouter } from '@/modules/health/health.routes';
import type { HealthChecks } from '@/modules/health/health.service';

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;

const DEFAULT_LIMITS = {
  // Sign-in and sign-up are the brute-force targets, so they get the tightest budget.
  credentials: { windowMs: FIFTEEN_MINUTES_MS, limit: 10 },
  // The web app refreshes silently, so it needs more room.
  refresh: { windowMs: FIFTEEN_MINUTES_MS, limit: 60 },
  uploads: { windowMs: FIFTEEN_MINUTES_MS, limit: 30 },
  // One ticket per (re)connect, so this must tolerate a flaky network without locking anyone out.
  tickets: { windowMs: 60 * 1000, limit: 120 },
  links: { windowMs: FIFTEEN_MINUTES_MS, limit: 30 },
} satisfies Record<string, RateLimitOptions>;

export interface AppDeps {
  env: Pick<
    Env,
    | 'NODE_ENV'
    | 'WEB_ORIGIN'
    | 'JWT_ACCESS_SECRET'
    | 'JWT_REFRESH_SECRET'
    | 'TRUST_PROXY'
    | 'RATE_LIMIT_SCALE'
  >;
  db: Database;
  checks: HealthChecks;
  logger: Logger;
  /** Overridable in tests (a fast hasher, a controllable clock, tiny rate limits). */
  collaboration: Pick<CollaborationServer, 'tickets' | 'revoke' | 'restore'>;
  /** Where uploaded images go. Omit it and the upload endpoint answers 503. */
  imageStorage?: ImageStorage;
  hasher?: PasswordHasher;
  now?: () => Date;
  rateLimits?: Partial<Record<keyof typeof DEFAULT_LIMITS, RateLimitOptions>>;
}

/** Builds the Express app. Everything it needs is injected, so tests control the clock and limits. */
export function createApp({
  env,
  db,
  checks,
  logger,
  collaboration,
  imageStorage,
  hasher,
  now,
  rateLimits,
}: AppDeps): Express {
  const webOrigin = new URL(env.WEB_ORIGIN).origin;
  const tokens = createTokenService({
    accessSecret: env.JWT_ACCESS_SECRET,
    refreshSecret: env.JWT_REFRESH_SECRET,
    now,
  });
  const authService = createAuthService({ db, hasher: hasher ?? argon2Hasher, tokens, now });
  const permissions = createPermissionService(db);
  const documentsService = createDocumentsService({
    db,
    now,
    // A deleted document must stop being editable immediately, so connected users are cut off.
    onDeleted: (documentId) =>
      collaboration
        .revoke(documentId)
        .catch((err: unknown) =>
          logger.warn({ err, documentId }, 'could not disconnect collaborators'),
        ),
  });

  const sharingService = createSharingService({
    db,
    permissions,
    linkSecret: env.JWT_REFRESH_SECRET,
    webOrigin,
    now,
    disconnect: (documentId, userId, code) =>
      collaboration
        .revoke(documentId, userId, code)
        .catch((err: unknown) =>
          logger.warn({ err, documentId }, 'could not update live sessions'),
        ),
  });

  const versionsService = createVersionsService({
    repository: createVersionsRepository(db),
    permissions,
    restoreDocument: (documentId, input) => collaboration.restore(documentId, input),
  });

  // Defaults scale with RATE_LIMIT_SCALE; limits passed in explicitly (tests) are used as given.
  const scaled = (options: RateLimitOptions): RateLimitOptions => ({
    ...options,
    limit: options.limit * env.RATE_LIMIT_SCALE,
  });

  const app = express();
  app.disable('x-powered-by');
  if (env.TRUST_PROXY > 0) app.set('trust proxy', env.TRUST_PROXY);
  app.use(helmet());
  app.use(cors({ origin: [webOrigin], credentials: true }));
  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));
  app.use(requireSameOrigin(webOrigin));

  app.use('/api/health', createHealthRouter(checks, logger));
  app.use(
    '/api/auth',
    createAuthRouter({
      service: authService,
      tokens,
      secureCookies: env.NODE_ENV === 'production',
      limits: {
        credentials: createRateLimiter(
          rateLimits?.credentials ?? scaled(DEFAULT_LIMITS.credentials),
        ),
        refresh: createRateLimiter(rateLimits?.refresh ?? scaled(DEFAULT_LIMITS.refresh)),
      },
    }),
  );

  app.use(
    '/api/documents',
    createCollaborationRouter({
      tokens,
      permissions,
      tickets: collaboration.tickets,
      limiter: createRateLimiter(rateLimits?.tickets ?? scaled(DEFAULT_LIMITS.tickets)),
    }),
  );
  app.use('/api/documents', createSharingRouter({ service: sharingService, tokens }));
  app.use('/api/documents', createVersionsRouter({ service: versionsService, tokens }));
  app.use('/api/documents', createDocumentsRouter({ service: documentsService, tokens }));
  app.use(
    '/api/links',
    createLinksRouter({
      service: sharingService,
      tokens,
      limiter: createRateLimiter(rateLimits?.links ?? scaled(DEFAULT_LIMITS.links)),
    }),
  );

  app.use(
    '/api/uploads',
    createUploadsRouter({
      tokens,
      storage: imageStorage,
      limiter: createRateLimiter(rateLimits?.uploads ?? scaled(DEFAULT_LIMITS.uploads)),
    }),
  );

  app.use(notFoundHandler);
  app.use(errorHandler(logger));
  return app;
}
