import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Readable } from 'node:stream';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import { makeTestEnv } from './helpers.js';
import { readZip } from './readZip.js';

describe('GET /api/bulk/zip', () => {
  let env: ReturnType<typeof makeTestEnv>;
  beforeEach(() => {
    env = makeTestEnv();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    env.cleanup();
  });

  async function upload(documentName: string, bytes = env.fixtures.PDF_MIN) {
    const metadata = { documentName, type: 'contract', allowDuplicate: true };
    const res = await request(env.app)
      .post('/api/documents')
      .field('metadata', JSON.stringify(metadata))
      .attach('file', bytes, 'a.bin');
    expect(res.status).toBe(201);
    return res.body.id as string;
  }
  const download = (ids: string[], app = env.app) =>
    request(app)
      .get(`/api/bulk/zip?ids=${ids.join(',')}`)
      .buffer(true)
      .parse((r, done) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => done(null, Buffer.concat(chunks)));
      });
  function pathOf(id: string): string {
    const doc = env.repo.getById(id, env.admin)!;
    const [stem, ext] = doc.filename.split('.') as [string, string];
    return env.store.derivePath(stem, ext, doc.createdAt);
  }

  it('holds every file as it is stored, named after its document', async () => {
    const a = await upload('สัญญาเช่า');
    const b = await upload('Photo', env.fixtures.PNG_1x1);
    const c = await upload('photo', env.fixtures.PNG_1x1);
    const res = await download([a, b, c]);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/zip');
    expect(res.headers['content-disposition']).toMatch(
      /^attachment; filename="documents-\d{8}-\d{6}\.zip"/,
    );
    const zip = res.body as Buffer;
    expect(res.headers['content-length']).toBe(String(zip.length));
    expect(readZip(zip)).toEqual([
      { name: 'สัญญาเช่า.pdf', bytes: env.fixtures.PDF_MIN, method: 0 },
      { name: 'Photo.png', bytes: env.fixtures.PNG_1x1, method: 0 },
      { name: 'photo (2).png', bytes: env.fixtures.PNG_1x1, method: 0 },
    ]);
  });

  it('lists the files that are missing on disk', async () => {
    const lost = await upload('สูญหาย');
    const ok = await upload('Ok');
    fs.rmSync(pathOf(lost));
    const entries = readZip((await download([lost, ok])).body as Buffer);
    expect(entries.map((e) => e.name)).toEqual(['Ok.pdf', 'Missing files.txt']);
    expect(entries[1]!.bytes.toString()).toBe(
      'These files are missing on the server:\r\n\r\nสูญหาย.pdf\r\n',
    );
  });

  it('leaves out deleted and unknown documents, and answers 404 when none is left', async () => {
    const gone = await upload('Gone');
    const ok = await upload('Ok');
    await request(env.app).delete(`/api/documents/${gone}`);
    const entries = readZip((await download([gone, randomUUID(), ok, ok])).body as Buffer);
    expect(entries.map((e) => e.name)).toEqual(['Ok.pdf']);
    const res = await request(env.app).get(`/api/bulk/zip?ids=${gone}`);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('refuses no ids, too many, and what is not an id', async () => {
    const many = Array.from({ length: 101 }, () => randomUUID()).join(',');
    for (const query of ['', '?ids=', '?ids=x', '?ids=a&ids=b', `?ids=${many}`]) {
      const res = await request(env.app).get(`/api/bulk/zip${query}`);
      expect(res.status).toBe(400);
    }
  });

  it('needs a session', async () => {
    expect((await request(env.anonApp).get(`/api/bulk/zip?ids=${randomUUID()}`)).status).toBe(401);
  });

  async function listen() {
    const server = http.createServer(env.app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return { server, port: (server.address() as AddressInfo).port };
  }

  it('closes the file when the download is broken off, and goes on', async () => {
    const [a, b] = [await upload('A'), await upload('B')];
    const opened: Readable[] = [];
    vi.spyOn(env.store, 'size').mockReturnValue(1e9);
    vi.spyOn(env.store, 'openStream').mockImplementation(() => {
      const endless = new Readable({
        read() {
          this.push(Buffer.alloc(64 * 1024));
        },
      });
      opened.push(endless);
      return endless;
    });
    const { server, port } = await listen();
    try {
      await new Promise<void>((resolve, reject) => {
        const req = http.get({ port, host: '127.0.0.1', path: `/api/bulk/zip?ids=${a},${b}` });
        req.on('response', (res) => {
          res.once('data', () => {
            req.destroy();
            resolve();
          });
          res.on('error', () => {});
        });
        req.on('error', reject);
      });
      await vi.waitFor(() => expect(opened[0]?.destroyed).toBe(true));
      expect(opened).toHaveLength(1);
      vi.restoreAllMocks();
      expect((await download([a, b])).status).toBe(200);
    } finally {
      server.close();
    }
  });

  it('breaks the download off when a file cannot be read, and goes on', async () => {
    const [a, b] = [await upload('A'), await upload('B')];
    vi.spyOn(env.store, 'openStream').mockImplementationOnce(
      () =>
        new Readable({
          read() {
            this.destroy(new Error('disk error'));
          },
        }),
    );
    await expect(download([a, b])).rejects.toThrow();
    expect((await download([a, b])).status).toBe(200);
  });
});
