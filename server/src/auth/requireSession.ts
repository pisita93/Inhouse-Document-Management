import type { RequestHandler } from 'express';
import { ApiError } from '../middleware/errorHandler.js';
import type { SessionsRepo } from '../db/sessionsRepo.js';
import { SESSION_COOKIE, readCookie, sessionCookie } from './cookies.js';
import './types.js';

export function requireSession(deps: { sessionsRepo: SessionsRepo }): RequestHandler {
  return (req, res, next) => {
    if (req.method === 'POST' && req.path === '/auth/sign-in') return next();
    try {
      const token = readCookie(req.headers.cookie, SESSION_COOKIE);
      const resolved = token ? deps.sessionsRepo.resolve(token, new Date()) : null;
      if (!token || !resolved) {
        throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in to continue');
      }
      const { id, username, role } = resolved.user;
      req.user = { id, username, isAdmin: role === 'admin' };
      req.sessionToken = token;
      if (resolved.renewed) res.append('Set-Cookie', sessionCookie(token));
      next();
    } catch (e) {
      next(e);
    }
  };
}
