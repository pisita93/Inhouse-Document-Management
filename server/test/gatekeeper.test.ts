import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { makeTestEnv } from './helpers.js';

describe('gatekeeper', () => {
  let env: ReturnType<typeof makeTestEnv>;
  let id: string;

  beforeEach(async () => {
    env = makeTestEnv();
    const res = await request(env.app)
      .post('/api/documents')
      .field('metadata', JSON.stringify({ documentName: 'Doc', type: 'contract' }))
      .attach('file', env.fixtures.PNG_1x1, 'a.png');
    expect(res.status).toBe(201);
    id = res.body.id;
  });
  afterEach(() => env.cleanup());

  const routes: Array<[string, (i: string) => string]> = [
    ['GET', () => '/api/documents'],
    ['GET', (i) => `/api/documents/${i}`],
    ['GET', (i) => `/api/documents/${i}/file`],
    ['GET', (i) => `/api/documents/${i}/versions/1/file`],
    ['POST', () => '/api/documents'],
    ['GET', () => '/api/tags'],
    ['GET', () => '/api/categories'],
    ['GET', () => '/api/document-types'],
    ['POST', () => '/api/maintenance/orphans/sweep'],
    ['GET', () => '/api/auth/me'],
    ['POST', () => '/api/auth/sign-out'],
  ];

  it.each(routes)('%s is refused without a session', async (method, path) => {
    const url = path(id);
    let req = method === 'GET' ? request(env.anonApp).get(url) : request(env.anonApp).post(url);
    if (method === 'POST' && url === '/api/documents') {
      req = req
        .field('metadata', JSON.stringify({ documentName: 'Sneak', type: 'contract' }))
        .attach('file', env.fixtures.PNG_1x1, 'sneak.png');
    }
    const res = await req;
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('health stays open', async () => {
    expect((await request(env.anonApp).get('/api/health')).status).toBe(200);
  });

  it('a bogus cookie is refused', async () => {
    const res = await request(env.anonApp).get('/api/documents').set('Cookie', 'dms_session=bogus');
    expect(res.status).toBe(401);
  });

  it('the signed-in test app still works', async () => {
    expect((await request(env.app).get('/api/documents')).status).toBe(200);
  });
});

describe('originCheck', () => {
  let env: ReturnType<typeof makeTestEnv>;
  beforeEach(() => {
    env = makeTestEnv();
  });
  afterEach(() => env.cleanup());

  it('refuses a POST from another origin', async () => {
    const res = await request(env.app).post('/api/auth/sign-out').set('Origin', 'http://nas:5000');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN_ORIGIN');
  });

  it('refuses Sec-Fetch-Site same-site', async () => {
    const res = await request(env.app)
      .post('/api/auth/sign-out')
      .set('Sec-Fetch-Site', 'same-site');
    expect(res.status).toBe(403);
  });

  it("allows the app's own origin", async () => {
    const agent = request(env.app);
    const probe = agent.post('/api/auth/sign-out');
    const url = new URL(probe.url);
    const res = await probe.set('Origin', `http://${url.host}`);
    expect(res.status).not.toBe(403);
  });

  it('allows a POST without either header', async () => {
    expect((await request(env.app).post('/api/auth/sign-out')).status).toBe(204);
  });

  // An HTTPS reverse proxy (Synology) passes requests on over plain HTTP and keeps the Host header.
  it.each([
    ['with Sec-Fetch-Site', { 'Sec-Fetch-Site': 'same-origin' }],
    ['from a browser without Sec-Fetch-Site', {}],
  ])('allows the app served over HTTPS by a reverse proxy, %s', async (_name, headers) => {
    const res = await request(env.app)
      .post('/api/auth/sign-out')
      .set({ Host: 'dms.example.com', Origin: 'https://dms.example.com', ...headers });
    expect(res.status).toBe(204);
  });

  it.each([
    ['another site', { Origin: 'https://evil.example', 'Sec-Fetch-Site': 'cross-site' }],
    ['another subdomain', { Origin: 'https://x.example.com', 'Sec-Fetch-Site': 'same-site' }],
    ['another site, without Sec-Fetch-Site', { Origin: 'https://evil.example' }],
    ['another port, without Sec-Fetch-Site', { Origin: 'https://dms.example.com:5001' }],
    ['a sandboxed page', { Origin: 'null' }],
  ])('refuses %s when behind a reverse proxy', async (_name, headers) => {
    const res = await request(env.app)
      .post('/api/auth/sign-in')
      .set({ Host: 'dms.example.com', ...headers })
      .send({ username: 'tester', password: 'whatever-1' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN_ORIGIN');
  });

  it('ignores GET', async () => {
    const res = await request(env.app).get('/api/documents').set('Origin', 'http://nas:5000');
    expect(res.status).toBe(200);
  });
});
