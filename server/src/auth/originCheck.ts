import type { Request, RequestHandler } from 'express';
import { ApiError } from '../middleware/errorHandler.js';

const SAFE_METHODS = new Set(['GET', 'HEAD']);

/**
 * Refuses state-changing requests that come from another origin. SameSite=Strict
 * does not help against other ports on the same host, so check the request too.
 */
export function originCheck(): RequestHandler {
  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method) || isFromThisApp(req)) return next();
    next(new ApiError(403, 'FORBIDDEN_ORIGIN', 'Request origin not allowed'));
  };
}

/**
 * Sec-Fetch-Site is the browser's own verdict and pages can't forge it, so it decides
 * when present. Browsers leave it out over plain HTTP; then Origin must name the host the
 * request was sent to. Only the host is compared: behind an HTTPS reverse proxy the
 * request arrives here as HTTP. Requests with neither header (curl, tests) pass.
 */
function isFromThisApp(req: Request): boolean {
  const site = req.get('sec-fetch-site');
  if (site !== undefined) return site === 'same-origin' || site === 'none';
  const origin = req.get('origin');
  if (origin === undefined) return true;
  return URL.canParse(origin) && new URL(origin).host === req.get('host');
}
