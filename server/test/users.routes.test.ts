import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { makeTestEnv } from './helpers.js';
import { hashPassword } from '../src/auth/passwords.js';

describe('users routes', () => {
  let env: ReturnType<typeof makeTestEnv>;

  beforeEach(() => {
    env = makeTestEnv();
  });
  afterEach(() => env.cleanup());

  const addUser = (username = 'pisit', password = 'correct horse') =>
    request(env.app).post('/api/users').send({ username, password });

  const signInAgent = async (username: string, password: string) => {
    const agent = request.agent(env.anonApp);
    const res = await agent.post('/api/auth/sign-in').send({ username, password });
    expect(res.status).toBe(200);
    return agent;
  };

  it('lists accounts without password hashes', async () => {
    await addUser();
    const res = await request(env.app).get('/api/users');
    expect(res.status).toBe(200);
    expect(res.body.map((u: { username: string }) => u.username)).toEqual([
      'member',
      'pisit',
      'tester',
    ]);
    expect(JSON.stringify(res.body).toLowerCase()).not.toContain('hash');
  });

  it('adds an account that can then sign in', async () => {
    const res = await addUser();
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ username: 'pisit', disabled: false });
    const signIn = await request(env.anonApp)
      .post('/api/auth/sign-in')
      .send({ username: 'pisit', password: 'correct horse' });
    expect(signIn.status).toBe(200);
  });

  it('refuses a username that differs only in case', async () => {
    await addUser('pisit');
    const res = await addUser('Tester');
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('USERNAME_TAKEN');
  });

  it('refuses a 201-character password and a 7-character one', async () => {
    for (const password of ['x'.repeat(201), 'x'.repeat(7)]) {
      const res = await addUser('someone', password);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION');
    }
  });

  it('switching someone off signs them out everywhere', async () => {
    const created = (await addUser()).body;
    const agent = await signInAgent('pisit', 'correct horse');
    expect((await agent.get('/api/documents')).status).toBe(200);

    const res = await request(env.app).patch(`/api/users/${created.id}`).send({ disabled: true });
    expect(res.status).toBe(200);
    expect(res.body.disabled).toBe(true);
    expect((await agent.get('/api/documents')).status).toBe(401);
  });

  it('switching back on lets them sign in again', async () => {
    const created = (await addUser()).body;
    await request(env.app).patch(`/api/users/${created.id}`).send({ disabled: true });
    const blocked = await request(env.anonApp)
      .post('/api/auth/sign-in')
      .send({ username: 'pisit', password: 'correct horse' });
    expect(blocked.status).toBe(401);

    const res = await request(env.app).patch(`/api/users/${created.id}`).send({ disabled: false });
    expect(res.status).toBe(200);
    expect(res.body.disabled).toBe(false);
    const again = await request(env.anonApp)
      .post('/api/auth/sign-in')
      .send({ username: 'pisit', password: 'correct horse' });
    expect(again.status).toBe(200);
  });

  it("you can't switch yourself off", async () => {
    const res = await request(env.app).patch(`/api/users/${env.user.id}`).send({ disabled: true });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CANNOT_DISABLE_SELF');
    expect(env.usersRepo.getById(env.user.id)?.disabled).toBe(false);
  });

  it("resetting someone's password ends their sessions and the new password works", async () => {
    const created = (await addUser()).body;
    const agent = await signInAgent('pisit', 'correct horse');

    const res = await request(env.app)
      .patch(`/api/users/${created.id}`)
      .send({ password: 'brand new pass' });
    expect(res.status).toBe(200);
    expect((await agent.get('/api/documents')).status).toBe(401);

    const old = await request(env.anonApp)
      .post('/api/auth/sign-in')
      .send({ username: 'pisit', password: 'correct horse' });
    expect(old.status).toBe(401);
    const fresh = await request(env.anonApp)
      .post('/api/auth/sign-in')
      .send({ username: 'pisit', password: 'brand new pass' });
    expect(fresh.status).toBe(200);
  });

  it('resetting your own password here is refused', async () => {
    const res = await request(env.app)
      .patch(`/api/users/${env.user.id}`)
      .send({ password: 'brand new pass' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('USE_CHANGE_PASSWORD');
    expect(res.body.error.message).toBe('Change your own password in Settings → Accounts');
  });

  it('an empty patch is 400', async () => {
    const res = await request(env.app).patch(`/api/users/${env.user.id}`).send({});
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION');
  });

  it('an unknown id is 404', async () => {
    const res = await request(env.app)
      .patch('/api/users/00000000-0000-4000-8000-000000000000')
      .send({ disabled: true });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('requires a session', async () => {
    expect((await request(env.anonApp).get('/api/users')).status).toBe(401);
  });

  it('stores a hashed password, not the plain one', async () => {
    const created = (await addUser()).body;
    const stored = env.usersRepo.passwordHashOf(created.id);
    expect(stored).toBeTruthy();
    expect(stored).not.toContain('correct horse');
    expect(stored).not.toBe(await hashPassword('correct horse'));
  });
});
