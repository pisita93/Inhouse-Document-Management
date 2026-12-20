import type { RequestHandler } from 'express';
import { ApiError } from '../middleware/errorHandler.js';

const SAFE_METHODS = new Set(['GET', 'HEAD']);

/**
 * Refuses state-changing requests that come from another origin. SameSite=Strict
 * does not help against other ports on the same host, so check Origin and
 * Sec-Fetch-Site too. Requests with neither header (curl, tests) pass.
 */
export function originCheck(): RequestHandler {
  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();
    const origin = req.get('origin');
    const site = req.get('sec-fetch-site');
    const ownOrigin = `${req.protocol}://${req.get('host')}`;
    if (
      (origin !== undefined && origin !== ownOrigin) ||
      site === 'cross-site' ||
      site === 'same-site'
    ) {
      return next(new ApiError(403, 'FORBIDDEN_ORIGIN', 'Request origin not allowed'));
    }
    next();
  };
}
