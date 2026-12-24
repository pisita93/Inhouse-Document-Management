import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase, type DB } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrations.js';
import { createUsersRepo, type UsersRepo } from '../src/db/usersRepo.js';
import { createSessionsRepo, type SessionsRepo } from '../src/db/sessionsRepo.js';

const day = 86_400_000;
const hour = 3_600_000;
const t0 = new Date('2026-12-17T10:00:00.000Z');
const at = (ms: number) => new Date(t0.getTime() + ms);

describe('sessionsRepo', () => {
  let tmp: string;
  let db: DB;
  let users: UsersRepo;
  let sessions: SessionsRepo;
  let userId: string;

  const expiresAt = () =>
    (db.prepare('SELECT expires_at AS e FROM sessions').get() as { e: string }).e;
  const count = () => (db.prepare('SELECT COUNT(*) AS c FROM sessions').get() as { c: number }).c;

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sessions-'));
    db = openDatabase(path.join(tmp, 'test.db'));
    runMigrations(db);
    users = createUsersRepo(db);
    sessions = createSessionsRepo(db);
    userId = users.create({
      username: 'amy',
      passwordHash: 'h',
      createdAt: t0.toISOString(),
      role: 'member',
    }).id;
  });
  afterEach(() => {
    db.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('resolves a new session to its user', () => {
    const token = sessions.create(userId, t0);
    const r = sessions.resolve(token, at(1000));
    expect(r?.user.username).toBe('amy');
    expect(r?.renewed).toBe(false);
  });

  it('returns null for an unknown token', () => {
    expect(sessions.resolve('nope', t0)).toBeNull();
  });

  it('stores only a hash of the token', () => {
    const token = sessions.create(userId, t0);
    const ids = (db.prepare('SELECT id FROM sessions').all() as { id: string }[]).map((r) => r.id);
    expect(ids).not.toContain(token);
    expect(ids).toContain(crypto.createHash('sha256').update(token).digest('hex'));
  });

  it('does not renew within a day', () => {
    const token = sessions.create(userId, t0);
    const before = expiresAt();
    const r = sessions.resolve(token, at(23 * hour));
    expect(r?.renewed).toBe(false);
    expect(expiresAt()).toBe(before);
  });

  it('renews after a day and slides the expiry', () => {
    const token = sessions.create(userId, t0);
    expect(sessions.resolve(token, at(29 * day))?.renewed).toBe(true);
    expect(sessions.resolve(token, at(50 * day))).not.toBeNull();
  });

  it('expires 30 days after last use', () => {
    const token = sessions.create(userId, t0);
    expect(sessions.resolve(token, at(30 * day + 1))).toBeNull();
    expect(count()).toBe(0);
  });

  it("refuses a switched-off user's session", () => {
    const token = sessions.create(userId, t0);
    users.update(userId, { disabledAt: t0.toISOString() });
    expect(sessions.resolve(token, at(1000))).toBeNull();
  });

  it('deleteForUser keeps the excepted session', () => {
    const keep = sessions.create(userId, t0);
    const drop = sessions.create(userId, t0);
    sessions.deleteForUser(userId, keep);
    expect(sessions.resolve(keep, at(1000))).not.toBeNull();
    expect(sessions.resolve(drop, at(1000))).toBeNull();
  });

  it('deleteForUser without an exception removes all', () => {
    sessions.create(userId, t0);
    sessions.create(userId, t0);
    sessions.deleteForUser(userId);
    expect(count()).toBe(0);
  });

  it('delete removes one session', () => {
    const a = sessions.create(userId, t0);
    const b = sessions.create(userId, t0);
    sessions.delete(a);
    expect(sessions.resolve(a, at(1000))).toBeNull();
    expect(sessions.resolve(b, at(1000))).not.toBeNull();
  });

  it('deleteExpired removes only expired rows', () => {
    sessions.create(userId, t0);
    sessions.create(userId, at(20 * day));
    expect(sessions.deleteExpired(at(31 * day))).toBe(1);
    expect(count()).toBe(1);
  });
});
