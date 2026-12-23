import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { DocumentCreate, DocumentDTO } from '../types.js';
import { api, type UploadOptions } from '../api.js';
import { useUploadQueue, type QueueItem } from './useUploadQueue.js';

vi.mock('../api.js', () => ({ api: { upload: vi.fn() } }));
const upload = vi.mocked(api.upload);

interface Call {
  name: string;
  meta: DocumentCreate;
  opts: UploadOptions;
  finish: () => void;
  fail: (e: unknown) => void;
}
let calls: Call[] = [];

const toMeta = (item: QueueItem): DocumentCreate => ({
  documentName: item.documentName,
  type: 'contract',
  tagNames: [],
});
const pdf = (name: string) => new File(['x'], name, { type: 'application/pdf' });
const sentNames = () => calls.map((c) => c.name);

function setup(...names: string[]) {
  const hook = renderHook(() => useUploadQueue());
  act(() => hook.result.current.add(names.map(pdf)));
  const kinds = () => hook.result.current.items.map((i) => i.state.kind);
  const start = () => act(() => void hook.result.current.start(toMeta));
  const settle = (fn: () => void) =>
    act(async () => {
      fn();
      await Promise.resolve();
    });
  return { hook, kinds, start, settle };
}

describe('useUploadQueue', () => {
  beforeEach(() => {
    calls = [];
    upload.mockReset();
    upload.mockImplementation(
      (file, meta, opts = {}) =>
        new Promise<DocumentDTO>((resolve, reject) => {
          calls.push({
            name: file.name,
            meta,
            opts,
            finish: () => resolve({ id: `id-${file.name}` } as DocumentDTO),
            fail: reject,
          });
          opts.signal?.addEventListener('abort', () => reject({ code: 'ABORTED' }));
        }),
    );
  });

  it('names each document after its file, and can change or remove it', () => {
    const { hook } = setup('Bill 1.pdf', `${'x'.repeat(250)}.pdf`);
    const [first, long] = hook.result.current.items;
    expect(first!.documentName).toBe('Bill 1');
    expect(long!.documentName).toHaveLength(200);
    act(() => hook.result.current.update(first!.key, { amountMajor: '5' }));
    act(() => hook.result.current.remove(long!.key));
    expect(hook.result.current.items).toEqual([{ ...first, amountMajor: '5' }]);
  });

  it('uploads one file at a time, in order', async () => {
    const { hook, kinds, start, settle } = setup('a.pdf', 'b.pdf');
    start();
    expect(kinds()).toEqual(['uploading', 'waiting']);
    expect(hook.result.current.isRunning).toBe(true);
    act(() => calls[0]!.opts.onProgress?.({ loaded: 4, total: 10, percent: 40 }));
    expect(hook.result.current.items[0]!.state).toEqual({ kind: 'uploading', percent: 40 });
    expect(sentNames()).toEqual(['a.pdf']);
    await settle(calls[0]!.finish);
    expect(hook.result.current.items[0]!.state).toEqual({ kind: 'done', documentId: 'id-a.pdf' });
    expect(sentNames()).toEqual(['a.pdf', 'b.pdf']);
    await settle(calls[1]!.finish);
    expect(kinds()).toEqual(['done', 'done']);
    expect(hook.result.current.isRunning).toBe(false);
  });

  it('goes on after a refused file, and a second start sends only what is left', async () => {
    const { hook, kinds, start, settle } = setup('a.pdf', 'b.pdf');
    start();
    await settle(() => calls[0]!.fail({ code: 'UNSUPPORTED_MEDIA_TYPE' }));
    await settle(calls[1]!.finish);
    expect(hook.result.current.items[0]!.state).toEqual({
      kind: 'failed',
      message: "This file type isn't supported.",
    });
    act(() => hook.result.current.add([pdf('c.pdf')]));
    start();
    await settle(calls[2]!.finish);
    await settle(calls[3]!.finish);
    expect(sentNames()).toEqual(['a.pdf', 'b.pdf', 'a.pdf', 'c.pdf']);
    expect(kinds()).toEqual(['done', 'done', 'done']);
  });

  it('cancel stops the current file and leaves the rest waiting', async () => {
    const { hook, kinds, start, settle } = setup('a.pdf', 'b.pdf', 'c.pdf');
    start();
    await settle(calls[0]!.finish);
    await settle(() => hook.result.current.cancel());
    expect(kinds()).toEqual(['done', 'waiting', 'waiting']);
    expect(hook.result.current.isRunning).toBe(false);
    expect(sentNames()).toEqual(['a.pdf', 'b.pdf']);
  });

  it('cancel lets a file finish that is already fully sent, so it is not sent twice', async () => {
    const { hook, kinds, start, settle } = setup('a.pdf', 'b.pdf');
    start();
    act(() => calls[0]!.opts.onProgress?.({ loaded: 10, total: 10, percent: 100 }));
    await settle(() => hook.result.current.cancel());
    expect(calls[0]!.opts.signal!.aborted).toBe(false);
    expect(hook.result.current.isCancelling).toBe(true);
    await settle(calls[0]!.finish);
    expect(kinds()).toEqual(['done', 'waiting']);
    expect(sentNames()).toEqual(['a.pdf']);
    expect(hook.result.current.isRunning).toBe(false);
  });

  describe('when the answer is lost after a file was fully sent', () => {
    const sendAll = () => calls[0]!.opts.onProgress?.({ loaded: 10, total: 10, percent: 100 });

    it.each([
      ['the connection dropped', { code: 'NETWORK' }],
      ['the proxy timed out', { code: 'INTERNAL', status: 504 }],
      ['the proxy lost the server', { code: 'INTERNAL', status: 502 }],
    ])('%s: not sent again until asked', async (_name, error) => {
      const { hook, kinds, start, settle } = setup('a.pdf', 'b.pdf');
      start();
      act(sendAll);
      await settle(() => calls[0]!.fail(error));
      await settle(calls[1]!.finish);
      expect(kinds()).toEqual(['unsure', 'done']);
      start();
      expect(sentNames()).toEqual(['a.pdf', 'b.pdf']);

      await settle(() => undefined);
      act(() => hook.result.current.sendAgain(hook.result.current.items[0]!.key));
      expect(kinds()).toEqual(['waiting', 'done']);
      start();
      expect(sentNames()).toEqual(['a.pdf', 'b.pdf', 'a.pdf']);
    });

    it('a proxy error counts even if the browser never reported the file as sent', async () => {
      const { kinds, start, settle } = setup('a.pdf');
      start();
      await settle(() => calls[0]!.fail({ code: 'INTERNAL', status: 504 }));
      expect(kinds()).toEqual(['unsure']);
    });

    it('an unreadable answer counts as lost too', async () => {
      upload.mockImplementationOnce((_f, _m, opts) => {
        opts?.onProgress?.({ loaded: 10, total: 10, percent: 100 });
        return Promise.resolve(null as unknown as DocumentDTO);
      });
      const { kinds, start, settle } = setup('a.pdf');
      start();
      await settle(() => undefined);
      expect(kinds()).toEqual(['unsure']);
    });

    it("the server's own errors are plain failures", async () => {
      const { kinds, start, settle } = setup('a.pdf');
      start();
      act(sendAll);
      await settle(() => calls[0]!.fail({ code: 'DB_BUSY', status: 503 }));
      expect(kinds()).toEqual(['failed']);
    });
  });

  describe('when a file is stored already', () => {
    const copy = { documentId: 'd1', documentName: 'Lease 2026' };
    const refusal = { code: 'DUPLICATE_FILE', status: 409, fields: copy };

    async function setupWithDuplicate() {
      const queue = setup('a.pdf', 'b.pdf', 'c.pdf');
      queue.start();
      await queue.settle(() => calls[0]!.fail(refusal));
      await queue.settle(() => calls[1]!.fail({ code: 'DB_BUSY', status: 503 }));
      await queue.settle(calls[2]!.finish);
      const keyOf = (index: number) => queue.hook.result.current.items[index]!.key;
      const uploadAnyway = (index = 0) =>
        queue.settle(() => void queue.hook.result.current.uploadAnyway(keyOf(index), toMeta));
      return { ...queue, uploadAnyway };
    }

    it('says which document has it and goes on with the next files', async () => {
      const { hook, kinds } = await setupWithDuplicate();
      expect(kinds()).toEqual(['duplicate', 'failed', 'done']);
      expect(hook.result.current.items[0]!.state).toEqual({ kind: 'duplicate', copy });
      expect(calls[0]!.meta).not.toHaveProperty('allowDuplicate');
    });

    it('a second start leaves it alone', async () => {
      const { start, settle } = await setupWithDuplicate();
      start();
      await settle(calls[3]!.finish);
      expect(sentNames()).toEqual(['a.pdf', 'b.pdf', 'c.pdf', 'b.pdf']);
    });

    it('uploadAnyway sends that file, and only that one', async () => {
      const { hook, kinds, settle, uploadAnyway } = await setupWithDuplicate();
      await uploadAnyway();
      expect(hook.result.current.isRunning).toBe(true);
      expect(calls[3]!.meta).toMatchObject({ documentName: 'a', allowDuplicate: true });
      await settle(calls[3]!.finish);
      expect(kinds()).toEqual(['done', 'failed', 'done']);
      expect(sentNames()).toEqual(['a.pdf', 'b.pdf', 'c.pdf', 'a.pdf']);
    });

    it('uploadAnyway does nothing for a file that was not refused, or during an upload', async () => {
      const { start, uploadAnyway } = await setupWithDuplicate();
      await uploadAnyway(1);
      expect(calls).toHaveLength(3);
      start();
      await uploadAnyway();
      expect(sentNames()).toEqual(['a.pdf', 'b.pdf', 'c.pdf', 'b.pdf']);
    });

    it('does not ask again when sending it anyway fails', async () => {
      const { start, settle, uploadAnyway } = await setupWithDuplicate();
      await uploadAnyway();
      await settle(() => calls[3]!.fail({ code: 'DB_BUSY', status: 503 }));
      start();
      expect(calls[4]!.meta).toMatchObject({ documentName: 'a', allowDuplicate: true });
    });

    it('asks again when the answer to that was lost, so it is not stored twice by mistake', async () => {
      const { hook, kinds, start, settle, uploadAnyway } = await setupWithDuplicate();
      await uploadAnyway();
      await settle(() => calls[3]!.fail({ code: 'INTERNAL', status: 504 }));
      expect(kinds()[0]).toBe('unsure');
      act(() => hook.result.current.sendAgain(hook.result.current.items[0]!.key));
      start();
      expect(calls[4]!.name).toBe('a.pdf');
      expect(calls[4]!.meta.allowDuplicate).toBeFalsy();
    });
  });

  it('a connection lost before that is a plain failure', async () => {
    const { kinds, start, settle } = setup('a.pdf');
    start();
    act(() => calls[0]!.opts.onProgress?.({ loaded: 5, total: 10, percent: 50 }));
    await settle(() => calls[0]!.fail({ code: 'NETWORK' }));
    expect(kinds()).toEqual(['failed']);
  });

  it('is never stuck as running, even if the details of a file cannot be built', async () => {
    const { hook, kinds, settle } = setup('a.pdf', 'b.pdf');
    const broken = (item: QueueItem) => {
      if (item.file.name === 'a.pdf') throw new Error('bad details');
      return toMeta(item);
    };
    await settle(() => void hook.result.current.start(broken));
    await settle(calls[0]!.finish);
    expect(kinds()).toEqual(['failed', 'done']);
    expect(hook.result.current.isRunning).toBe(false);
  });

  it('ignores a second start while running', () => {
    const { start } = setup('a.pdf');
    start();
    start();
    expect(sentNames()).toEqual(['a.pdf']);
  });

  it('stops when the page is left', async () => {
    const { hook, start } = setup('a.pdf', 'b.pdf');
    start();
    hook.unmount();
    await waitFor(() => expect(calls[0]!.opts.signal!.aborted).toBe(true));
    expect(sentNames()).toEqual(['a.pdf']);
  });
});
