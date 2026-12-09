import type { ErrorRequestHandler, RequestHandler } from 'express';
import type { ApiError, ErrorCode } from '@collab/shared';
import type { Logger } from '@/lib/logger';

/** Throw this from a service or controller to return a specific API error. */
export class AppError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly details?: unknown;

  constructor(status: number, code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const notFoundHandler: RequestHandler = (req, res) => {
  const body: ApiError = {
    code: 'NOT_FOUND',
    message: `Route not found: ${req.method} ${req.path}`,
  };
  res.status(404).json(body);
};

/** Body-parser failures (malformed JSON, oversized body) arrive with a 4xx status and a type. */
function clientErrorStatus(err: unknown): number | undefined {
  if (typeof err === 'object' && err !== null && 'type' in err && 'status' in err) {
    const { status } = err as { status: unknown };
    if (typeof status === 'number' && status >= 400 && status < 500) {
      return status;
    }
  }
  return undefined;
}

export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (err: unknown, req, res, _next) => {
    if (err instanceof AppError) {
      const body: ApiError = { code: err.code, message: err.message };
      if (err.details !== undefined) {
        body.details = err.details;
      }
      res.status(err.status).json(body);
      return;
    }

    const clientStatus = clientErrorStatus(err);
    if (clientStatus !== undefined) {
      const body: ApiError = {
        code: 'BAD_REQUEST',
        message: clientStatus === 413 ? 'Request body is too large.' : 'Malformed request body.',
      };
      res.status(clientStatus).json(body);
      return;
    }

    logger.error({ err, method: req.method, path: req.path }, 'unhandled error');
    const body: ApiError = { code: 'INTERNAL', message: 'Something went wrong on our side.' };
    res.status(500).json(body);
  };
}
