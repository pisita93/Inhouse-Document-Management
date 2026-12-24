import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { Express } from 'express';
import request from 'supertest';
import { makeTestEnv } from './helpers.js';
import { listRoutes } from './listRoutes.js';

const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

/** Who may use each address. A new route has to be added here, so somebody decides. */
const WHO: Record<string, 'admin' | 'everyone'> = {
  'GET /api/health': 'everyone',
  'POST /api/auth/sign-in': 'everyone',
  'POST /api/auth/sign-out': 'everyone',
  'GET /api/auth/me': 'everyone',
  'POST /api/auth/password': 'everyone',
  'GET /api/users': 'admin',
  'POST /api/users': 'admin',
  'PATCH /api/users/:id': 'admin',
  'GET /api/documents': 'everyone',
  'POST /api/documents': 'everyone',
  'GET /api/documents/:id': 'everyone',
  'PATCH /api/documents/:id': 'everyone',
  'DELETE /api/documents/:id': 'everyone',
  'GET /api/documents/:id/file': 'everyone',
  'POST /api/documents/:id/file': 'everyone',
  'GET /api/documents/:id/revisions': 'everyone',
  'GET /api/documents/:id/versions': 'everyone',
  'GET /api/documents/:id/versions/:n/file': 'everyone',
  'GET /api/bin': 'everyone',
  'POST /api/bin/:id/restore': 'everyone',
  'DELETE /api/bin/:id': 'admin',
  'POST /api/bulk': 'everyone',
  'GET /api/bulk/zip': 'everyone',
  'GET /api/document-types': 'everyone',
  'POST /api/document-types': 'admin',
  'PATCH /api/document-types/:id': 'admin',
  'GET /api/categories': 'everyone',
  'POST /api/categories': 'admin',
  'PATCH /api/categories/:id': 'admin',
  'DELETE /api/categories/:id': 'admin',
  'GET /api/tags': 'everyone',
  'POST /api/tags': 'admin',
  'PATCH /api/tags/:id': 'admin',
  'DELETE /api/tags/:id': 'admin',
  'GET /api/maintenance/backup': 'admin',
  'POST /api/maintenance/backup': 'admin',
  'POST /api/maintenance/orphans/sweep': 'admin',
  'POST /api/maintenance/file-names/repair': 'admin',
};

function send(app: Express, route: string) {
  const [method, path] = route.split(' ') as [string, string];
  const url = path.replace(/:id/, UNKNOWN_ID).replace(':n/', '1/');
  const call = method.toLowerCase() as 'get' | 'post' | 'patch' | 'delete';
  return request(app)[call](url);
}

describe('roles', () => {
  let env: ReturnType<typeof makeTestEnv>;

  beforeEach(() => {
    env = makeTestEnv();
  });
  afterEach(() => env.cleanup());

  it('has decided who may use each route', () => {
    expect(listRoutes(env.anonApp)).toEqual(Object.keys(WHO).sort());
  });

  it.each(Object.entries(WHO))('%s is for: %s', async (route, who) => {
    const asMember = await send(env.memberApp, route);
    if (who === 'admin') {
      expect(asMember.status).toBe(403);
      expect(asMember.body.error.code).toBe('FORBIDDEN');
    } else {
      expect(asMember.status).not.toBe(403);
    }
    expect((await send(env.app, route)).status).not.toBe(403);
  });

  it('tells people their role', async () => {
    expect((await request(env.app).get('/api/auth/me')).body.user.role).toBe('admin');
    expect((await request(env.memberApp).get('/api/auth/me')).body.user.role).toBe('member');
  });

  it('a new account is a member unless told otherwise', async () => {
    const add = (body: object) =>
      request(env.app)
        .post('/api/users')
        .send({ password: 'correct horse', ...body });
    expect((await add({ username: 'ann' })).body.role).toBe('member');
    expect((await add({ username: 'bob', role: 'admin' })).body.role).toBe('admin');
    expect((await add({ username: 'cat', role: 'owner' })).status).toBe(400);
  });

  describe('the last admin', () => {
    const patch = (app: Express, id: string, body: object) =>
      request(app).patch(`/api/users/${id}`).send(body);

    it("can't become a member", async () => {
      const res = await patch(env.app, env.user.id, { role: 'member' });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('LAST_ADMIN');
      expect(env.usersRepo.getById(env.user.id)?.role).toBe('admin');
    });

    it('a switched-off admin does not count as another one', async () => {
      const other = env.addUser('other', 'admin');
      expect((await patch(env.app, other.id, { disabled: true })).status).toBe(200);
      expect((await patch(env.app, env.user.id, { role: 'member' })).body.error.code).toBe(
        'LAST_ADMIN',
      );
    });

    it('one of two admins stays when they demote each other', () => {
      const other = env.addUser('other', 'admin');
      expect(env.usersRepo.update(other.id, { role: 'member' })?.role).toBe('member');
      // The request of `other` was let in before that.
      expect(() => env.usersRepo.update(env.user.id, { role: 'member' })).toThrow(
        expect.objectContaining({ code: 'LAST_ADMIN' }),
      );
    });

    it('a demoted admin loses the rights at once, in the same session', async () => {
      const other = env.addUser('other', 'admin');
      const otherApp = env.appOf(other.id);
      expect((await request(otherApp).get('/api/users')).status).toBe(200);
      expect((await patch(env.app, other.id, { role: 'member' })).body.role).toBe('member');
      const res = await request(otherApp).get('/api/users');
      expect(res.status).toBe(403);
      expect((await request(otherApp).get('/api/documents')).status).toBe(200);
    });
  });

  it('becoming an admin takes the account off the lists of categories', () => {
    const { id } = env.categoriesRepo.create({ name: 'Payroll', sortOrder: 0 });
    const list = () => env.db.prepare('SELECT user_id FROM category_members').all();
    env.db.prepare('INSERT INTO category_members VALUES (?, ?)').run(id, env.member.id);
    env.usersRepo.update(env.member.id, { disabledAt: null });
    expect(list()).toHaveLength(1);
    env.usersRepo.update(env.member.id, { role: 'admin' });
    expect(list()).toEqual([]);
  });
});
