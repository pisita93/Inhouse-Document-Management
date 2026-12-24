import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase, type DB } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrations.js';
import { createUsersRepo, type UsersRepo } from '../src/db/usersRepo.js';

const T0 = '2026-12-17T10:00:00.000Z';
const T1 = '2026-12-18T10:00:00.000Z';

describe('usersRepo', () => {
  let tmp: string;
  let db: DB;
  let users: UsersRepo;

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'users-'));
    db = openDatabase(path.join(tmp, 'test.db'));
    runMigrations(db);
    users = createUsersRepo(db);
  });
  afterEach(() => {
    db.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('creates and lists users by username', () => {
    users.create({ username: 'zed', passwordHash: 'h1', createdAt: T0, role: 'member' });
    const amy = users.create({
      username: 'amy',
      passwordHash: 'h2',
      createdAt: T1,
      role: 'member',
    });
    expect(users.count()).toBe(2);
    expect(users.list().map((u) => u.username)).toEqual(['amy', 'zed']);
    expect(users.getById(amy.id)).toEqual(amy);
    expect(users.passwordHashOf(amy.id)).toBe('h2');
    expect(users.passwordHashOf('missing')).toBeNull();
    expect(users.getById('missing')).toBeNull();
  });

  it('getByUsername ignores case', () => {
    const amy = users.create({ username: 'amy', passwordHash: 'h', createdAt: T0, role: 'member' });
    expect(users.getByUsername('AMY')?.id).toBe(amy.id);
    expect(users.getByUsername('nobody')).toBeNull();
  });

  it('refuses a duplicate username', () => {
    users.create({ username: 'amy', passwordHash: 'h', createdAt: T0, role: 'member' });
    expect(() =>
      users.create({ username: 'amy', passwordHash: 'h', createdAt: T0, role: 'member' }),
    ).toThrow(/UNIQUE/);
  });

  it('switches a user off and on', () => {
    const amy = users.create({ username: 'amy', passwordHash: 'h', createdAt: T0, role: 'member' });
    expect(users.update(amy.id, { disabledAt: T1 })?.disabled).toBe(true);
    expect(users.update(amy.id, { disabledAt: null })?.disabled).toBe(false);
    expect(users.update('missing', { disabledAt: T1 })).toBeNull();
  });

  it('replaces a password hash', () => {
    const amy = users.create({
      username: 'amy',
      passwordHash: 'old',
      createdAt: T0,
      role: 'member',
    });
    users.setPasswordHash(amy.id, 'new');
    expect(users.passwordHashOf(amy.id)).toBe('new');
  });

  it('never returns the hash in a UserDTO', () => {
    users.create({ username: 'amy', passwordHash: 'h', createdAt: T0, role: 'member' });
    expect(Object.keys(users.list()[0])).toEqual([
      'id',
      'username',
      'role',
      'disabled',
      'createdAt',
    ]);
  });

  it('migration 007 adds the tables', () => {
    const names = (
      db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as { name: string }[]
    ).map((r) => r.name);
    expect(names).toEqual(expect.arrayContaining(['users', 'sessions']));
    const idx = db.prepare(`SELECT name FROM sqlite_master WHERE name = 'idx_sessions_user'`).get();
    expect(idx).toBeTruthy();
  });
});
