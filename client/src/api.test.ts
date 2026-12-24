import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  api,
  authApi,
  tagsApi,
  categoriesApi,
  documentTypesApi,
  maintenanceApi,
  usersApi,
} from './api.js';
import { onUnauthenticated } from './lib/authEvents.js';
import { xhrUpload } from './lib/xhrUpload.js';

vi.mock('./lib/xhrUpload.js', () => ({ xhrUpload: vi.fn() }));

function mockResponses(...responses: Array<Partial<Response> & { jsonBody?: unknown }>) {
  let i = 0;
  global.fetch = vi.fn(async (input?: unknown) => {
    const r = responses[i++] ?? responses[responses.length - 1]!;
    const make = () =>
      ({
        ok: (r.status ?? 200) < 400,
        status: r.status ?? 200,
        url: typeof input === 'string' ? input : '',
        json: async () => r.jsonBody,
        blob: async () => new Blob(['x']),
        clone() {
          return make();
        },
      }) as unknown as Response;
    return make();
  });
}

function lastFetchCall(): [string, RequestInit] {
  const calls = (global.fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls;
  const last = calls[calls.length - 1]!;
  return [String(last[0]), (last[1] ?? {}) as RequestInit];
}

describe('api', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('list calls /api/documents and resolves with body', async () => {
    mockResponses({ status: 200, jsonBody: { items: [], total: 0, page: 1, pageSize: 20 } });
    const res = await api.list({});
    expect(res.total).toBe(0);
    const calls = (global.fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls;
    expect(String(calls[0]?.[0])).toMatch(/^\/api\/documents/);
  });

  it('list serializes invoiceDateFrom/To and uploadDateFrom/To independently', async () => {
    mockResponses({ status: 200, jsonBody: { items: [], total: 0, page: 1, pageSize: 20 } });
    await api.list({
      invoiceDateFrom: '2026-01-01',
      uploadDateTo: '2026-12-31',
    });
    const calls = (global.fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls;
    const url = String(calls[0]?.[0]);
    expect(url).toContain('invoiceDateFrom=2026-01-01');
    expect(url).toContain('uploadDateTo=2026-12-31');
  });

  it('list serializes categoryId and a single tagId', async () => {
    mockResponses({ status: 200, jsonBody: { items: [], total: 0, page: 1, pageSize: 20 } });
    await api.list({
      categoryId: '11111111-1111-4111-8111-111111111111',
      tagIds: ['22222222-2222-4222-8222-222222222222'],
    });
    const url = String(
      (global.fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls[0]?.[0],
    );
    expect(url).toContain('categoryId=11111111-1111-4111-8111-111111111111');
    expect(url).toContain('tagIds=22222222-2222-4222-8222-222222222222');
  });

  it('encodes multiple tagIds and tagMatch in the list query', async () => {
    mockResponses({ status: 200, jsonBody: { items: [], total: 0, page: 1, pageSize: 20 } });
    await api.list({
      tagIds: ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'],
      tagMatch: 'any',
    });
    const url = String(
      (global.fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls[0]?.[0],
    );
    expect(url).toContain('tagIds=11111111-1111-4111-8111-111111111111');
    expect(url).toContain('tagIds=22222222-2222-4222-8222-222222222222');
    expect(url).toContain('tagMatch=any');
  });

  it('retries once on DB_BUSY then resolves', async () => {
    mockResponses(
      { status: 503, jsonBody: { error: { code: 'DB_BUSY', message: 'busy' } } },
      { status: 200, jsonBody: { items: [], total: 0, page: 1, pageSize: 20 } },
    );
    const res = await api.list({});
    expect(res.total).toBe(0);
    expect((global.fetch as unknown as { mock: { calls: unknown[] } }).mock.calls).toHaveLength(2);
  });

  it('does not retry on non-busy errors', async () => {
    mockResponses({ status: 404, jsonBody: { error: { code: 'NOT_FOUND', message: 'no' } } });
    await expect(api.getById('x')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((global.fetch as unknown as { mock: { calls: unknown[] } }).mock.calls).toHaveLength(1);
  });

  it('update PATCHes /api/documents/:id with the patch body', async () => {
    mockResponses({ status: 200, jsonBody: { id: 'd1', documentName: 'New' } });
    const res = await api.update('d1', { documentName: 'New' });
    expect(res.documentName).toBe('New');
    const [url, init] = lastFetchCall();
    expect(url).toBe('/api/documents/d1');
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(init.body as string)).toEqual({ documentName: 'New' });
  });

  it('revisions GETs /api/documents/:id/revisions', async () => {
    mockResponses({ status: 200, jsonBody: { items: [] } });
    const res = await api.revisions('d1');
    expect(res.items).toEqual([]);
    expect(lastFetchCall()[0]).toBe('/api/documents/d1/revisions');
  });

  it('replaceFile posts the file through the upload helper with progress and abort', async () => {
    const dto = { id: 'd1', originalName: 'new.pdf' };
    vi.mocked(xhrUpload).mockResolvedValue(dto);
    const file = new File(['%PDF'], 'new.pdf', { type: 'application/pdf' });
    const opts = { onProgress: vi.fn(), signal: new AbortController().signal };

    await expect(api.replaceFile('d1', file, opts)).resolves.toBe(dto);

    const [url, body, passed] = vi.mocked(xhrUpload).mock.calls[0]!;
    expect(url).toBe('/api/documents/d1/file');
    expect((body as FormData).get('file')).toBe(file);
    expect([...(body as FormData).keys()]).toEqual(['file']);
    expect(passed).toBe(opts);
  });

  it('listVersions GETs /api/documents/:id/versions', async () => {
    mockResponses({ status: 200, jsonBody: { items: [{ versionNo: 1 }] } });
    const res = await api.listVersions('d1');
    expect(res.items).toEqual([{ versionNo: 1 }]);
    expect(lastFetchCall()[0]).toBe('/api/documents/d1/versions');
  });

  it('versionFileUrl builds attachment and inline URLs', () => {
    expect(api.versionFileUrl('d1', 2)).toBe('/api/documents/d1/versions/2/file');
    expect(api.versionFileUrl('d1', 2, { inline: true })).toBe(
      '/api/documents/d1/versions/2/file?inline=1',
    );
  });
});

describe('tagsApi', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('list GETs /api/tags and returns items', async () => {
    mockResponses({
      status: 200,
      jsonBody: { items: [{ id: 't1', name: 'finance', createdAt: '2026-01-01' }] },
    });
    const res = await tagsApi.list();
    expect(res.items).toHaveLength(1);
    expect(lastFetchCall()[0]).toBe('/api/tags');
  });

  it('list URL-encodes the query', async () => {
    mockResponses({ status: 200, jsonBody: { items: [] } });
    await tagsApi.list('a b');
    expect(lastFetchCall()[0]).toBe('/api/tags?q=a%20b');
  });

  it('create POSTs the name', async () => {
    mockResponses({
      status: 201,
      jsonBody: { id: 't1', name: 'finance', createdAt: '2026-01-01' },
    });
    const dto = await tagsApi.create('finance');
    expect(dto.name).toBe('finance');
    const [url, init] = lastFetchCall();
    expect(url).toBe('/api/tags');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ name: 'finance' });
  });

  it('rename PATCHes the new name', async () => {
    mockResponses({ status: 200, jsonBody: { id: 't1', name: 'fin', createdAt: '2026-01-01' } });
    await tagsApi.rename('t1', 'fin');
    const [url, init] = lastFetchCall();
    expect(url).toBe('/api/tags/t1');
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(init.body as string)).toEqual({ name: 'fin' });
  });

  it('remove DELETEs and resolves on 204', async () => {
    mockResponses({ status: 204 });
    await expect(tagsApi.remove('t1')).resolves.toBeUndefined();
    const [url, init] = lastFetchCall();
    expect(url).toBe('/api/tags/t1');
    expect(init.method).toBe('DELETE');
  });
});

describe('categoriesApi', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('list GETs /api/categories and returns items', async () => {
    mockResponses({
      status: 200,
      jsonBody: {
        items: [
          { id: 'c1', name: 'Finance', sortOrder: 0, disabledAt: null, createdAt: '2026-01-01' },
        ],
      },
    });
    const res = await categoriesApi.list();
    expect(res.items[0]?.name).toBe('Finance');
    expect(lastFetchCall()[0]).toBe('/api/categories');
  });

  it('create POSTs name and sortOrder', async () => {
    mockResponses({
      status: 201,
      jsonBody: {
        id: 'c1',
        name: 'Finance',
        sortOrder: 2,
        disabledAt: null,
        createdAt: '2026-01-01',
      },
    });
    await categoriesApi.create({ name: 'Finance', sortOrder: 2 });
    const [url, init] = lastFetchCall();
    expect(url).toBe('/api/categories');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ name: 'Finance', sortOrder: 2 });
  });

  it('patch PATCHes the given fields', async () => {
    mockResponses({
      status: 200,
      jsonBody: { id: 'c1', name: 'Ops', sortOrder: 0, disabledAt: null, createdAt: '2026-01-01' },
    });
    await categoriesApi.patch('c1', { name: 'Ops' });
    const [url, init] = lastFetchCall();
    expect(url).toBe('/api/categories/c1');
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(init.body as string)).toEqual({ name: 'Ops' });
  });

  it('remove DELETEs and resolves on 204', async () => {
    mockResponses({ status: 204 });
    await expect(categoriesApi.remove('c1')).resolves.toBeUndefined();
    const [url, init] = lastFetchCall();
    expect(url).toBe('/api/categories/c1');
    expect(init.method).toBe('DELETE');
  });
});

describe('documentTypesApi', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('list GETs /api/document-types and returns items', async () => {
    mockResponses({
      status: 200,
      jsonBody: {
        items: [
          {
            id: 'invoice',
            label: 'Invoice',
            requiresFinancial: true,
            sortOrder: 0,
            disabledAt: null,
            createdAt: '2026-01-01',
          },
        ],
      },
    });
    const res = await documentTypesApi.list();
    expect(res.items[0]?.id).toBe('invoice');
    expect(lastFetchCall()[0]).toBe('/api/document-types');
  });

  it('create POSTs the new type', async () => {
    mockResponses({
      status: 201,
      jsonBody: {
        id: 'memo',
        label: 'Memo',
        requiresFinancial: false,
        sortOrder: 1,
        disabledAt: null,
        createdAt: '2026-01-01',
      },
    });
    await documentTypesApi.create({
      id: 'memo',
      label: 'Memo',
      requiresFinancial: false,
      sortOrder: 1,
    });
    const [url, init] = lastFetchCall();
    expect(url).toBe('/api/document-types');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({
      id: 'memo',
      label: 'Memo',
      requiresFinancial: false,
      sortOrder: 1,
    });
  });

  it('patch PATCHes the label', async () => {
    mockResponses({
      status: 200,
      jsonBody: {
        id: 'memo',
        label: 'Internal Memo',
        requiresFinancial: false,
        sortOrder: 1,
        disabledAt: null,
        createdAt: '2026-01-01',
      },
    });
    await documentTypesApi.patch('memo', { label: 'Internal Memo' });
    const [url, init] = lastFetchCall();
    expect(url).toBe('/api/document-types/memo');
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(init.body as string)).toEqual({ label: 'Internal Memo' });
  });
});

describe('maintenanceApi', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('checkFileNames posts with dryRun=1; repairFileNames posts without it', async () => {
    const report = { scanned: 1, repairs: [], applied: false, backupFile: null };
    mockResponses({ status: 200, jsonBody: report });

    expect(await maintenanceApi.checkFileNames()).toEqual(report);
    let [url, init] = lastFetchCall();
    expect(url).toBe('/api/maintenance/file-names/repair?dryRun=1');
    expect(init.method).toBe('POST');

    await maintenanceApi.repairFileNames();
    [url, init] = lastFetchCall();
    expect(url).toBe('/api/maintenance/file-names/repair');
    expect(init.method).toBe('POST');
  });

  it('backupStatus reads and startBackup posts to the same address', async () => {
    mockResponses({ status: 202, jsonBody: { running: true } });
    expect(await maintenanceApi.backupStatus()).toEqual({ running: true });
    let [url, init] = lastFetchCall();
    expect(url).toBe('/api/maintenance/backup');
    expect(init?.method ?? 'GET').toBe('GET');

    await maintenanceApi.startBackup();
    [url, init] = lastFetchCall();
    expect(url).toBe('/api/maintenance/backup');
    expect(init.method).toBe('POST');
  });
});

describe('usersApi', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('usersApi.update sends PATCH /api/users/:id with the patch', async () => {
    mockResponses({ status: 200, jsonBody: { id: 'u2', disabled: true } });
    await expect(usersApi.update('u2', { disabled: true })).resolves.toEqual({
      id: 'u2',
      disabled: true,
    });
    const [url, init] = lastFetchCall();
    expect(url).toBe('/api/users/u2');
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(init.body as string)).toEqual({ disabled: true });
  });

  it('list GETs /api/users and create POSTs username and password', async () => {
    mockResponses({ status: 200, jsonBody: [{ id: 'u1' }] });
    await expect(usersApi.list()).resolves.toEqual([{ id: 'u1' }]);
    expect(lastFetchCall()[0]).toBe('/api/users');

    await usersApi.create('ann', ' secret12 ', 'member');
    const [url, init] = lastFetchCall();
    expect(url).toBe('/api/users');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({
      username: 'ann',
      password: ' secret12 ',
      role: 'member',
    });
  });
});

describe('authApi', () => {
  const unauthenticated = { error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue' } };
  const listener = vi.fn();
  let off: () => void;

  beforeEach(() => {
    vi.restoreAllMocks();
    listener.mockReset();
    off = onUnauthenticated(listener);
  });
  afterEach(() => off());

  it('a 401 UNAUTHENTICATED notifies', async () => {
    mockResponses({ status: 401, jsonBody: unauthenticated });

    await expect(api.list({})).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    await expect(tagsApi.remove('t1')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    await expect(api.remove('d1')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });

    expect(listener).toHaveBeenCalledTimes(3);
  });

  it('a 401 BAD_CREDENTIALS from signIn does not', async () => {
    mockResponses({
      status: 401,
      jsonBody: { error: { code: 'BAD_CREDENTIALS', message: 'Wrong username or password' } },
    });

    await expect(authApi.signIn('pisit', 'wrong')).rejects.toMatchObject({
      code: 'BAD_CREDENTIALS',
    });

    expect(listener).not.toHaveBeenCalled();
  });

  it('signIn posts username and password as JSON', async () => {
    mockResponses({ status: 200, jsonBody: { user: { username: 'pisit' } } });

    await expect(authApi.signIn('pisit', ' secret12 ')).resolves.toEqual({
      user: { username: 'pisit' },
    });

    const [url, init] = lastFetchCall();
    expect(url).toBe('/api/auth/sign-in');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(JSON.parse(init.body as string)).toEqual({ username: 'pisit', password: ' secret12 ' });
  });

  it('me, signOut and changePassword call their routes', async () => {
    mockResponses({ status: 204 });

    await authApi.me();
    expect(lastFetchCall()[0]).toBe('/api/auth/me');

    await authApi.signOut();
    let [url, init] = lastFetchCall();
    expect(url).toBe('/api/auth/sign-out');
    expect(init.method).toBe('POST');

    await authApi.changePassword('old-secret', 'new-secret');
    [url, init] = lastFetchCall();
    expect(url).toBe('/api/auth/password');
    expect(JSON.parse(init.body as string)).toEqual({
      currentPassword: 'old-secret',
      newPassword: 'new-secret',
    });
  });
});
