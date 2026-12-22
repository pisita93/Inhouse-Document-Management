import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
import { logger } from '../logger.js';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields?: Record<string, string>,
  ) {
    super(message);
  }
}

/**
 * The status of a request the body parser refused. Such an error carries the raw
 * body, which can hold a password, so it must never be logged.
 */
function refusedBodyStatus(err: unknown): number | null {
  const { type, status } = (err ?? {}) as { type?: unknown; status?: unknown };
  if (typeof type !== 'string' || typeof status !== 'number') return null;
  return status >= 400 && status < 500 ? status : null;
}

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ApiError) {
    res.status(err.status).json({
      error: { code: err.code, message: err.message, ...(err.fields && { fields: err.fields }) },
    });
    return;
  }
  if (err instanceof ZodError) {
    const fields: Record<string, string> = {};
    for (const issue of err.issues) {
      const key = issue.path.join('.') || '_';
      fields[key] = issue.message;
    }
    res.status(400).json({
      error: { code: 'VALIDATION', message: 'Invalid request', fields },
    });
    return;
  }
  const bodyStatus = refusedBodyStatus(err);
  if (bodyStatus !== null) {
    res.status(bodyStatus).json({ error: { code: 'VALIDATION', message: 'Invalid request' } });
    return;
  }
  logger.error({ err }, 'unexpected error');
  res.status(500).json({ error: { code: 'INTERNAL', message: 'Internal server error' } });
};
