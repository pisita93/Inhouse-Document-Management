import type { RequestHandler } from 'express';
import { ApiError } from '../middleware/errorHandler.js';
import { requireUser } from './types.js';

/** Lets only admins through. The role was read from the database for this request. */
export function requireAdmin(): RequestHandler {
  return (req, _res, next) => {
    try {
      if (!requireUser(req).isAdmin)
        throw new ApiError(403, 'FORBIDDEN', 'Only admins can do this');
      next();
    } catch (e) {
      next(e);
    }
  };
}
