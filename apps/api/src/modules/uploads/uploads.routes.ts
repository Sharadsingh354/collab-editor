import { Router, type RequestHandler } from 'express';
import multer from 'multer';
import { IMAGE_MAX_BYTES } from '@collab/shared';
import { currentUserId, requireAuth } from '@/middleware/authenticate';
import { AppError } from '@/middleware/error-handler';
import type { TokenService } from '@/modules/auth/tokens';
import { detectImageType } from './image-types';
import type { ImageStorage } from './image-storage';

export interface UploadsRouterDeps {
  tokens: TokenService;
  /** Undefined when Cloudinary is not configured; uploads then answer 503. */
  storage: ImageStorage | undefined;
  limiter: RequestHandler;
}

const FIELD = 'file';

// Memory storage is fine because multer stops reading at the size limit.
const parser = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: IMAGE_MAX_BYTES, files: 1, fields: 0 },
}).single(FIELD);

/** Runs multer and turns its errors into the API's standard error responses. */
const readFile: RequestHandler = (req, res, next) => {
  parser(req, res, (err: unknown) => {
    if (!err) {
      next();
      return;
    }
    if (err instanceof multer.MulterError) {
      next(
        err.code === 'LIMIT_FILE_SIZE'
          ? new AppError(
              413,
              'BAD_REQUEST',
              `Images can be up to ${IMAGE_MAX_BYTES / (1024 * 1024)} MB.`,
            )
          : new AppError(400, 'BAD_REQUEST', `Upload one image in the "${FIELD}" field.`),
      );
      return;
    }
    next(err);
  });
};

export function createUploadsRouter({ tokens, storage, limiter }: UploadsRouterDeps): Router {
  const router = Router();

  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  router.post(
    '/image',
    requireAuth(tokens),
    // Counted per IP and only for signed-in callers, so anonymous traffic cannot burn the budget.
    limiter,
    (_req, _res, next) => {
      if (!storage) {
        next(
          new AppError(
            503,
            'UNAVAILABLE',
            'Image uploads are not set up on this server. Insert the image by link instead.',
          ),
        );
        return;
      }
      next();
    },
    readFile,
    async (req, res) => {
      const file = req.file;
      if (!file) throw new AppError(400, 'BAD_REQUEST', 'Choose an image to upload.');
      if (!detectImageType(file.buffer)) {
        throw new AppError(400, 'BAD_REQUEST', 'That file is not a PNG, JPEG, WebP or GIF image.');
      }

      const { url } = await storage!.upload({ buffer: file.buffer, userId: currentUserId(res) });
      res.status(201).json({ url });
    },
  );

  return router;
}
