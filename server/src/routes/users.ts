import { Router } from 'express';
import { ApiError } from '../middleware/errorHandler.js';
import { UserCreateSchema, UserPatchSchema } from '../../../shared/schemas.js';
import type { UsersRepo } from '../db/usersRepo.js';
import type { SessionsRepo } from '../db/sessionsRepo.js';
import { hashPassword } from '../auth/passwords.js';
import { requireUser } from '../auth/types.js';

interface Deps {
  usersRepo: UsersRepo;
  sessionsRepo: SessionsRepo;
}

export function usersRouter({ usersRepo, sessionsRepo }: Deps): Router {
  const r = Router();

  r.get('/', (_req, res, next) => {
    try {
      res.json(usersRepo.list());
    } catch (e) {
      next(e);
    }
  });

  r.post('/', async (req, res, next) => {
    try {
      const { username, password, role } = UserCreateSchema.parse(req.body);
      const passwordHash = await hashPassword(password);
      try {
        const dto = usersRepo.create({
          username,
          passwordHash,
          createdAt: new Date().toISOString(),
          role,
        });
        res.status(201).json(dto);
      } catch (e: unknown) {
        if (e instanceof Error && /UNIQUE/i.test(e.message)) {
          throw new ApiError(409, 'USERNAME_TAKEN', `username '${username}' is already taken`);
        }
        throw e;
      }
    } catch (e) {
      next(e);
    }
  });

  r.patch('/:id', async (req, res, next) => {
    try {
      const patch = UserPatchSchema.parse(req.body);
      const id = req.params.id ?? '';
      const me = requireUser(req);
      if (patch.disabled === true && id === me.id) {
        throw new ApiError(409, 'CANNOT_DISABLE_SELF', 'You cannot switch off your own account');
      }
      if (patch.password !== undefined && id === me.id) {
        throw new ApiError(
          400,
          'USE_CHANGE_PASSWORD',
          'Change your own password in Settings → Accounts',
        );
      }
      if (!usersRepo.getById(id)) throw new ApiError(404, 'NOT_FOUND', 'account not found');

      const passwordHash = patch.password === undefined ? null : await hashPassword(patch.password);
      const disabledAt = patch.disabled ? new Date().toISOString() : null;
      // First, because it may refuse.
      const dto = usersRepo.update(id, {
        role: patch.role,
        disabledAt: patch.disabled === undefined ? undefined : disabledAt,
      });
      if (passwordHash !== null) usersRepo.setPasswordHash(id, passwordHash);
      if (passwordHash !== null || patch.disabled) sessionsRepo.deleteForUser(id);
      res.json(dto);
    } catch (e) {
      next(e);
    }
  });

  return r;
}
