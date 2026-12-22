import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { DocumentCreate, DocumentDTO } from '../types.js';
import { api, type UploadOptions } from '../api.js';
import { useUploadQueue, type QueueItem } from './useUploadQueue.js';

vi.mock('../api.js', () => ({ api: { upload: vi.fn() } }));
const upload = vi.mocked(api.upload);

interface Call {
  name: string;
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
      (file, _meta, opts = {}) =>
        new Promise<DocumentDTO>((resolve, reject) => {
          calls.push({
            name: file.name,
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
    await settle(calls[0]!.finish);
    expect(kinds()).toEqual(['done', 'waiting']);
    expect(sentNames()).toEqual(['a.pdf']);
    expect(hook.result.current.isRunning).toBe(false);
  });

  it('warns when the connection drops after a file was fully sent', async () => {
    const { hook, start, settle } = setup('a.pdf');
    start();
    act(() => calls[0]!.opts.onProgress?.({ loaded: 10, total: 10, percent: 100 }));
    await settle(() => calls[0]!.fail({ code: 'NETWORK' }));
    expect(hook.result.current.items[0]!.state).toEqual({
      kind: 'failed',
      message: 'The connection was lost at the end. Check Documents before you try again.',
    });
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
