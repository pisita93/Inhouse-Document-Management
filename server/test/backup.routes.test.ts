import { describe, it, expect, vi, afterEach } from 'vitest';
import request from 'supertest';
import { makeTestEnv, type MakeTestEnvOptions } from './helpers.js';
import { NOT_CONFIGURED } from '../src/backup/service.js';

const URL = '/api/maintenance/backup';

describe('/api/maintenance/backup', () => {
  let env: ReturnType<typeof makeTestEnv>;
  const start = (opts: MakeTestEnvOptions = {}): void => {
    env = makeTestEnv(opts);
  };
  afterEach(() => env.cleanup());

  it('says when backup is not set up', async () => {
    start();
    const got = await request(env.app).get(URL);
    expect(got.status).toBe(200);
    expect(got.body).toEqual(NOT_CONFIGURED);

    const posted = await request(env.app).post(URL);
    expect(posted.status).toBe(409);
    expect(posted.body.error.code).toBe('BACKUP_NOT_CONFIGURED');
  });

  it('starts a run, and reports it when it ends', async () => {
    start({ backup: true });
    const res = await request(env.app).post(URL);
    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({ configured: true, running: true });

    await expect
      .poll(async () => (await request(env.app).get(URL)).body)
      .toMatchObject({ running: false, lastSuccessAt: expect.any(String), lastError: null });
  });

  it('refuses a second run while one is going', async () => {
    start({ backup: true });
    // What run() returns while a run is going; backupService.test.ts covers that part.
    vi.spyOn(env.backup!, 'run').mockReturnValue(null);
    const res = await request(env.app).post(URL);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('BACKUP_RUNNING');
  });

  it('refuses requests without a session', async () => {
    start({ backup: true });
    expect((await request(env.anonApp).get(URL)).status).toBe(401);
    expect((await request(env.anonApp).post(URL)).status).toBe(401);
    expect(env.backup!.lastAttemptAt()).toBeNull();
  });
});
