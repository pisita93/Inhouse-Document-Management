import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { makeTestEnv } from './helpers.js';
import { hashPassword } from '../src/auth/passwords.js';

describe('auth routes', () => {
  let env: ReturnType<typeof makeTestEnv>;
  let userId: string;

  beforeEach(async () => {
    env = makeTestEnv();
    const u = env.usersRepo.create({
      username: 'pisit',
      passwordHash: await hashPassword('correct horse'),
      createdAt: new Date().toISOString(),
      role: 'member',
    });
    userId = u.id;
  });
  afterEach(() => env.cleanup());

  const signIn = (username = 'pisit', password = 'correct horse') =>
    request(env.anonApp).post('/api/auth/sign-in').send({ username, password });

  function cookieOf(res: request.Response): string {
    const raw = res.headers['set-cookie'] as unknown as string[];
    return (raw[0] as string).split(';')[0] as string;
  }

  it('signs in and sets the session cookie', async () => {
    const res = await signIn();
    expect(res.status).toBe(200);
    expect(res.body.user.username).toBe('pisit');
    expect((res.headers['set-cookie'] as unknown as string[])[0]).toMatch(
      /^dms_session=[A-Za-z0-9_-]{43}; HttpOnly; SameSite=Strict; Path=\/; Max-Age=2592000$/,
    );
  });

  it('sign-in ignores username case', async () => {
    expect((await signIn('Pisit')).status).toBe(200);
  });

  it('a wrong password, an unknown user and a switched-off user get the same 401 BAD_CREDENTIALS', async () => {
    const off = env.usersRepo.create({
      username: 'off',
      passwordHash: await hashPassword('correct horse'),
      createdAt: new Date().toISOString(),
      role: 'member',
    });
    env.usersRepo.update(off.id, { disabledAt: new Date().toISOString() });
    const results = [
      await signIn('pisit', 'nope'),
      await signIn('ghost', 'correct horse'),
      await signIn('off', 'correct horse'),
    ];
    for (const r of results) {
      expect(r.status).toBe(401);
      expect(r.body.error.code).toBe('BAD_CREDENTIALS');
    }
    expect(new Set(results.map((r) => r.body.error.message)).size).toBe(1);
  });

  it('me returns the signed-in user', async () => {
    const cookie = cookieOf(await signIn());
    const res = await request(env.anonApp).get('/api/auth/me').set('Cookie', cookie);
    expect(res.status).toBe(200);
    expect(res.body.user.username).toBe('pisit');
  });

  it('sign-out ends the session', async () => {
    const cookie = cookieOf(await signIn());
    const out = await request(env.anonApp).post('/api/auth/sign-out').set('Cookie', cookie);
    expect(out.status).toBe(204);
    expect((out.headers['set-cookie'] as unknown as string[])[0]).toMatch(/Max-Age=0/);
    const me = await request(env.anonApp).get('/api/auth/me').set('Cookie', cookie);
    expect(me.status).toBe(401);
  });

  it('changing your password ends your other sessions but keeps this one', async () => {
    const a = cookieOf(await signIn());
    const b = cookieOf(await signIn());
    const res = await request(env.anonApp)
      .post('/api/auth/password')
      .set('Cookie', a)
      .send({ currentPassword: 'correct horse', newPassword: 'battery staple 42' });
    expect(res.status).toBe(204);
    expect((await request(env.anonApp).get('/api/auth/me').set('Cookie', a)).status).toBe(200);
    expect((await request(env.anonApp).get('/api/auth/me').set('Cookie', b)).status).toBe(401);
    expect((await signIn('pisit', 'battery staple 42')).status).toBe(200);
  });

  it('a wrong current password is 400 BAD_CREDENTIALS and changes nothing', async () => {
    const a = cookieOf(await signIn());
    const res = await request(env.anonApp)
      .post('/api/auth/password')
      .set('Cookie', a)
      .send({ currentPassword: 'wrong', newPassword: 'battery staple 42' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_CREDENTIALS');
    expect((await signIn()).status).toBe(200);
  });

  it('a renewed session sends a fresh cookie', async () => {
    const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    const token = env.sessionsRepo.create(userId, twoDaysAgo);
    const res = await request(env.anonApp)
      .get('/api/auth/me')
      .set('Cookie', `dms_session=${token}`);
    expect(res.status).toBe(200);
    expect((res.headers['set-cookie'] as unknown as string[])[0]).toContain(`dms_session=${token}`);
  });
});
