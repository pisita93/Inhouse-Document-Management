import { PasswordSchema, UsernameSchema } from '../../../shared/schemas.js';
import type { AppConfig } from '../config.js';
import type { UsersRepo } from '../db/usersRepo.js';
import type { SessionsRepo } from '../db/sessionsRepo.js';
import { logger } from '../logger.js';
import { hashPassword } from './passwords.js';

interface Deps {
  usersRepo: UsersRepo;
  sessionsRepo: SessionsRepo;
}

function parseCredentials(
  usernameVar: string,
  passwordVar: string,
  username: string | undefined,
  password: string | undefined,
): { username: string; password: string } {
  if (username === undefined) throw new Error(`${usernameVar} must be set (with ${passwordVar}).`);
  if (password === undefined) throw new Error(`${passwordVar} must be set (with ${usernameVar}).`);
  const name = UsernameSchema.safeParse(username);
  if (!name.success) {
    throw new Error(
      `${usernameVar} must be 1-40 characters: letters, digits, dot, underscore or hyphen.`,
    );
  }
  const pass = PasswordSchema.safeParse(password);
  if (!pass.success) throw new Error(`${passwordVar} must be 8 to 200 characters.`);
  return { username: name.data, password: pass.data };
}

async function createFirstAccount(
  { usersRepo }: Deps,
  auth: AppConfig['auth'],
  now: Date,
): Promise<string> {
  const { username, password } = parseCredentials(
    'DMS_INITIAL_USERNAME',
    'DMS_INITIAL_PASSWORD',
    auth.initialUsername,
    auth.initialPassword,
  );
  usersRepo.create({
    username,
    passwordHash: await hashPassword(password),
    createdAt: now.toISOString(),
    role: 'admin',
  });
  logger.info({ username }, 'created the first account');
  return username;
}

async function recoverAccount(
  { usersRepo, sessionsRepo }: Deps,
  auth: AppConfig['auth'],
): Promise<string> {
  const { username, password } = parseCredentials(
    'DMS_RECOVER_USERNAME',
    'DMS_RECOVER_PASSWORD',
    auth.recoverUsername,
    auth.recoverPassword,
  );
  const user = usersRepo.getByUsername(username);
  if (!user) throw new Error(`DMS_RECOVER_USERNAME "${username}" is not an existing account.`);
  usersRepo.setPasswordHash(user.id, await hashPassword(password));
  usersRepo.update(user.id, { role: 'admin', disabledAt: null });
  sessionsRepo.deleteForUser(user.id);
  logger.warn(
    { username },
    'password recovery applied; remove DMS_RECOVER_USERNAME and DMS_RECOVER_PASSWORD',
  );
  return username;
}

/** Runs at startup. Throws an Error whose message tells the operator which variable to fix. */
export async function ensureAccounts(
  deps: Deps,
  auth: AppConfig['auth'],
  now: Date,
): Promise<{ created?: string; recovered?: string }> {
  const result: { created?: string; recovered?: string } = {};
  if (deps.usersRepo.count() === 0) result.created = await createFirstAccount(deps, auth, now);
  if (auth.recoverUsername !== undefined || auth.recoverPassword !== undefined) {
    result.recovered = await recoverAccount(deps, auth);
  }
  return result;
}
