import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase, type DB } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrations.js';
import { createUsersRepo, type UsersRepo } from '../src/db/usersRepo.js';
import { createSessionsRepo, type SessionsRepo } from '../src/db/sessionsRepo.js';
import { hashPassword, verifyPassword } from '../src/auth/passwords.js';
import { ensureAccounts } from '../src/auth/bootstrap.js';

const NOW = new Date('2026-12-17T10:00:00.000Z');

describe('ensureAccounts', () => {
  let tmp: string;
  let db: DB;
  let usersRepo: UsersRepo;
  let sessionsRepo: SessionsRepo;

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bootstrap-'));
    db = openDatabase(path.join(tmp, 'test.db'));
    runMigrations(db);
    usersRepo = createUsersRepo(db);
    sessionsRepo = createSessionsRepo(db);
  });
  afterEach(() => {
    db.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const run = (auth: Parameters<typeof ensureAccounts>[1]) =>
    ensureAccounts({ usersRepo, sessionsRepo }, auth, NOW);

  async function seedUser(username = 'pisit', password = 'original-pass') {
    return usersRepo.create({
      username,
      passwordHash: await hashPassword(password),
      createdAt: NOW.toISOString(),
      role: 'member',
    });
  }

  it('creates the first account from the initial variables', async () => {
    const result = await run({ initialUsername: ' Pisit ', initialPassword: 'first-password' });
    expect(result).toEqual({ created: 'pisit' });
    const user = usersRepo.getByUsername('pisit');
    expect(user?.role).toBe('admin');
    const hash = usersRepo.passwordHashOf(user!.id)!;
    expect(await verifyPassword('first-password', hash)).toBe(true);
  });

  it('refuses to start with no accounts and no initial variables', async () => {
    await expect(run({})).rejects.toThrow(/DMS_INITIAL_USERNAME/);
    await expect(run({ initialUsername: 'pisit' })).rejects.toThrow(/DMS_INITIAL_PASSWORD/);
  });

  it('refuses an initial password shorter than 8', async () => {
    await expect(run({ initialUsername: 'pisit', initialPassword: 'short' })).rejects.toThrow(
      /DMS_INITIAL_PASSWORD/,
    );
    expect(usersRepo.count()).toBe(0);
  });

  it('refuses an invalid initial username', async () => {
    await expect(
      run({ initialUsername: 'a b', initialPassword: 'first-password' }),
    ).rejects.toThrow(/DMS_INITIAL_USERNAME/);
  });

  it('ignores the initial variables once an account exists', async () => {
    await seedUser();
    const result = await run({ initialUsername: 'other', initialPassword: 'other-password' });
    expect(result).toEqual({});
    expect(usersRepo.count()).toBe(1);
  });

  it('recovery sets the password, makes the account an active admin and ends its sessions', async () => {
    const user = await seedUser();
    usersRepo.update(user.id, { disabledAt: NOW.toISOString() });
    const token = sessionsRepo.create(user.id, NOW);

    const result = await run({ recoverUsername: 'PISIT', recoverPassword: 'recovered-pass' });

    expect(result).toEqual({ recovered: 'pisit' });
    expect(usersRepo.getById(user.id)).toMatchObject({ disabled: false, role: 'admin' });
    expect(await verifyPassword('recovered-pass', usersRepo.passwordHashOf(user.id)!)).toBe(true);
    expect(sessionsRepo.resolve(token, NOW)).toBeNull();
  });

  it('recovery runs again on the next start', async () => {
    const user = await seedUser();
    const auth = { recoverUsername: 'pisit', recoverPassword: 'recovered-pass' };
    await run(auth);
    usersRepo.setPasswordHash(user.id, await hashPassword('changed-later'));

    await run(auth);

    expect(await verifyPassword('recovered-pass', usersRepo.passwordHashOf(user.id)!)).toBe(true);
  });

  it('recovery of an unknown username refuses to start', async () => {
    await seedUser();
    await expect(
      run({ recoverUsername: 'ghost', recoverPassword: 'recovered-pass' }),
    ).rejects.toThrow(/DMS_RECOVER_USERNAME/);
  });

  it('recovery refuses a short password and a missing half of the pair', async () => {
    await seedUser();
    await expect(run({ recoverUsername: 'pisit', recoverPassword: 'short' })).rejects.toThrow(
      /DMS_RECOVER_PASSWORD/,
    );
    await expect(run({ recoverUsername: 'pisit' })).rejects.toThrow(/DMS_RECOVER_PASSWORD/);
    await expect(run({ recoverPassword: 'recovered-pass' })).rejects.toThrow(
      /DMS_RECOVER_USERNAME/,
    );
  });
});
