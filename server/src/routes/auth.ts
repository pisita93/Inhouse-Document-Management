import { Router } from 'express';
import { ApiError } from '../middleware/errorHandler.js';
import { PasswordChangeSchema, SignInSchema } from '../../../shared/schemas.js';
import type { UsersRepo } from '../db/usersRepo.js';
import type { SessionsRepo } from '../db/sessionsRepo.js';
import { burnPasswordCheck, verifyPassword, hashPassword } from '../auth/passwords.js';
import { clearedSessionCookie, sessionCookie } from '../auth/cookies.js';
import { requireUser } from '../auth/types.js';

interface Deps {
  usersRepo: UsersRepo;
  sessionsRepo: SessionsRepo;
}

const badSignIn = () => new ApiError(401, 'BAD_CREDENTIALS', 'Wrong username or password');

export function authRouter({ usersRepo, sessionsRepo }: Deps): Router {
  const r = Router();

  r.post('/sign-in', async (req, res, next) => {
    try {
      const { username, password } = SignInSchema.parse(req.body);
      const user = usersRepo.getByUsername(username);
      const stored = user ? usersRepo.passwordHashOf(user.id) : null;
      if (!user || !stored) {
        await burnPasswordCheck(password);
        throw badSignIn();
      }
      const ok = await verifyPassword(password, stored);
      if (!ok || user.disabled) throw badSignIn();
      const token = sessionsRepo.create(user.id, new Date());
      res.append('Set-Cookie', sessionCookie(token));
      res.json({ user });
    } catch (e) {
      next(e);
    }
  });

  r.post('/sign-out', (req, res, next) => {
    try {
      if (req.sessionToken) sessionsRepo.delete(req.sessionToken);
      res.append('Set-Cookie', clearedSessionCookie());
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  });

  r.get('/me', (req, res, next) => {
    try {
      const authUser = requireUser(req);
      const user = usersRepo.getById(authUser.id);
      if (!user) throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in to continue');
      res.json({ user });
    } catch (e) {
      next(e);
    }
  });

  r.post('/password', async (req, res, next) => {
    try {
      const { id } = requireUser(req);
      const { currentPassword, newPassword } = PasswordChangeSchema.parse(req.body);
      const stored = usersRepo.passwordHashOf(id);
      if (!stored || !(await verifyPassword(currentPassword, stored))) {
        throw new ApiError(400, 'BAD_CREDENTIALS', 'Current password is wrong');
      }
      usersRepo.setPasswordHash(id, await hashPassword(newPassword));
      sessionsRepo.deleteForUser(id, req.sessionToken);
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  });

  return r;
}
