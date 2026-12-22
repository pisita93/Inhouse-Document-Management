import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { xhrUpload } from './xhrUpload.js';
import { onUnauthenticated } from './authEvents.js';

class FakeXhr {
  static last: FakeXhr | null = null;
  method = '';
  url = '';
  status = 0;
  statusText = '';
  responseText = '';
  sent: unknown = null;
  aborted = false;
  upload: { onprogress: ((e: Partial<ProgressEvent>) => void) | null } = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;

  constructor() {
    FakeXhr.last = this;
  }
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  send(body: unknown) {
    this.sent = body;
  }
  abort() {
    this.aborted = true;
    this.onabort?.();
  }
  respond(status: number, body: unknown) {
    this.status = status;
    this.responseText = typeof body === 'string' ? body : JSON.stringify(body);
    this.onload?.();
  }
}

describe('xhrUpload', () => {
  beforeEach(() => {
    FakeXhr.last = null;
    vi.stubGlobal('XMLHttpRequest', FakeXhr);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('POSTs the form data and resolves with the parsed JSON body', async () => {
    const fd = new FormData();
    const p = xhrUpload<{ id: string }>('/api/documents', fd);
    const xhr = FakeXhr.last!;
    expect(xhr.method).toBe('POST');
    expect(xhr.url).toBe('/api/documents');
    expect(xhr.sent).toBe(fd);
    xhr.respond(201, { id: 'd1' });
    await expect(p).resolves.toEqual({ id: 'd1' });
  });

  it('reports progress with a percentage when the total is known', () => {
    const onProgress = vi.fn();
    void xhrUpload('/u', new FormData(), { onProgress }).catch(() => {});
    FakeXhr.last!.upload.onprogress!({ loaded: 25, total: 100, lengthComputable: true });
    FakeXhr.last!.upload.onprogress!({ loaded: 5, total: 0, lengthComputable: false });
    expect(onProgress).toHaveBeenNthCalledWith(1, { loaded: 25, total: 100, percent: 25 });
    expect(onProgress).toHaveBeenNthCalledWith(2, { loaded: 5, total: 0, percent: null });
  });

  it('rejects with the server error envelope on a non-2xx status', async () => {
    const p = xhrUpload('/u', new FormData());
    FakeXhr.last!.respond(415, { error: { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'nope' } });
    await expect(p).rejects.toMatchObject({
      code: 'UNSUPPORTED_MEDIA_TYPE',
      message: 'nope',
      status: 415,
    });
  });

  it('a 401 UNAUTHENTICATED during upload notifies', async () => {
    const listener = vi.fn();
    const off = onUnauthenticated(listener);

    const p = xhrUpload('/u', new FormData());
    FakeXhr.last!.respond(401, { error: { code: 'UNAUTHENTICATED', message: 'Sign in' } });

    await expect(p).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(listener).toHaveBeenCalledTimes(1);
    off();
  });

  it('rejects with INTERNAL when the error body is not JSON', async () => {
    const p = xhrUpload('/u', new FormData());
    const xhr = FakeXhr.last!;
    xhr.statusText = 'Bad Gateway';
    xhr.respond(502, '<html>');
    await expect(p).rejects.toMatchObject({ code: 'INTERNAL', message: 'Bad Gateway' });
  });

  it('rejects with NETWORK on a transport error', async () => {
    const p = xhrUpload('/u', new FormData());
    FakeXhr.last!.onerror!();
    await expect(p).rejects.toMatchObject({ code: 'NETWORK' });
  });

  it('aborts the request when the signal fires', async () => {
    const ctrl = new AbortController();
    const p = xhrUpload('/u', new FormData(), { signal: ctrl.signal });
    ctrl.abort();
    await expect(p).rejects.toMatchObject({ code: 'ABORTED' });
    expect(FakeXhr.last!.aborted).toBe(true);
  });

  it('rejects immediately when the signal is already aborted', async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    await expect(xhrUpload('/u', new FormData(), { signal: ctrl.signal })).rejects.toMatchObject({
      code: 'ABORTED',
    });
    expect(FakeXhr.last).toBeNull();
  });
});
