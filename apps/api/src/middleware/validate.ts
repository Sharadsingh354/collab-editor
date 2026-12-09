import type { RequestHandler } from 'express';
import type { ZodType } from 'zod';
import { AppError } from '@/middleware/error-handler';

/**
 * Parses data with a Zod schema or throws a 400 whose details.fields maps each field to its first
 * message, so the client can show it next to the input.
 */
export function parseOrThrow<T>(schema: ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (result.success) return result.data;

  const fields: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = issue.path.join('.') || '_';
    fields[key] ??= issue.message;
  }
  throw new AppError(400, 'VALIDATION_FAILED', 'Check the highlighted fields.', { fields });
}

/** Validates req.body and replaces it with the parsed value (so trimming and lowercasing apply). */
export function validateBody<T>(schema: ZodType<T>): RequestHandler {
  return (req, _res, next) => {
    try {
      req.body = parseOrThrow(schema, req.body);
      next();
    } catch (err) {
      next(err);
    }
  };
}
