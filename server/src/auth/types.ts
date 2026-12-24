import type { Request } from 'express';
import { ApiError } from '../middleware/errorHandler.js';

/** Who is asking. Whatever returns or changes a document for a person needs one. */
export interface Viewer {
  id: string;
  isAdmin: boolean;
}

export interface AuthUser extends Viewer {
  username: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
      sessionToken?: string;
    }
  }
}

export function requireUser(req: Request): AuthUser {
  if (!req.user) throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in to continue');
  return req.user;
}
