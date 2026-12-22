import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { stripExtension } from '../lib/acceptedFiles.js';
import { errorMessage } from '../lib/errors.js';
import { todayISO } from '../lib/format.js';
import type { DocumentCreate } from '../types.js';

const NAME_MAX = 200;
const LOST_AT_THE_END = 'The connection was lost at the end. Check Documents before you try again.';

export type QueueState =
  | { kind: 'waiting' }
  | { kind: 'uploading'; percent: number | null }
  | { kind: 'done'; documentId: string }
  | { kind: 'failed'; message: string };

export interface QueueItem {
  key: string;
  file: File;
  documentName: string;
  invoiceDate: string;
  amountMajor: string;
  state: QueueState;
}

export type QueuePatch = Partial<Pick<QueueItem, 'documentName' | 'invoiceDate' | 'amountMajor'>>;

export interface UploadQueue {
  items: QueueItem[];
  isRunning: boolean;
  add: (files: File[]) => void;
  update: (key: string, patch: QueuePatch) => void;
  remove: (key: string) => void;
  clear: () => void;
  /** Sends the waiting and failed files, one after another. */
  start: (toMeta: (item: QueueItem) => DocumentCreate) => Promise<void>;
  /** Stops after the current file, which is cut short unless it is already fully sent. */
  cancel: () => void;
}

export const isPending = (item: QueueItem): boolean =>
  item.state.kind === 'waiting' || item.state.kind === 'failed';

const WAITING: QueueState = { kind: 'waiting' };

/** One run of the queue. `isSent`: the server has the whole file, so it may already be stored. */
interface Run {
  controller: AbortController;
  isStopped: boolean;
  isSent: boolean;
}

export function useUploadQueue(): UploadQueue {
  const [items, setItems] = useState<QueueItem[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const runRef = useRef<Run | null>(null);
  const nextKeyRef = useRef(0);

  useEffect(
    () => () => {
      if (!runRef.current) return;
      runRef.current.isStopped = true;
      runRef.current.controller.abort();
    },
    [],
  );

  const patch = (key: string, change: Partial<QueueItem>) =>
    setItems((list) => list.map((i) => (i.key === key ? { ...i, ...change } : i)));

  function add(files: File[]) {
    const added = files.map((file) => ({
      key: `upload-file-${nextKeyRef.current++}`,
      file,
      documentName: stripExtension(file.name).slice(0, NAME_MAX),
      invoiceDate: todayISO(),
      amountMajor: '',
      state: WAITING,
    }));
    setItems((list) => [...list, ...added]);
  }

  async function send(run: Run, item: QueueItem, meta: DocumentCreate): Promise<QueueState> {
    run.isSent = false;
    try {
      const dto = await api.upload(item.file, meta, {
        signal: run.controller.signal,
        onProgress: ({ percent }) => {
          run.isSent = percent === 100;
          patch(item.key, { state: { kind: 'uploading', percent } });
        },
      });
      return { kind: 'done', documentId: dto.id };
    } catch (err) {
      const { code } = err as { code?: string };
      if (code === 'ABORTED') return WAITING;
      const isLost = code === 'NETWORK' && run.isSent;
      return { kind: 'failed', message: isLost ? LOST_AT_THE_END : errorMessage(err) };
    }
  }

  async function start(toMeta: (item: QueueItem) => DocumentCreate) {
    if (runRef.current) return;
    const run: Run = { controller: new AbortController(), isStopped: false, isSent: false };
    runRef.current = run;
    setIsRunning(true);
    const pending = items.filter(isPending);
    for (const item of pending) patch(item.key, { state: WAITING });
    for (const item of pending) {
      if (run.isStopped) break;
      patch(item.key, { state: { kind: 'uploading', percent: null } });
      patch(item.key, { state: await send(run, item, toMeta(item)) });
    }
    runRef.current = null;
    setIsRunning(false);
  }

  function cancel() {
    const run = runRef.current;
    if (!run) return;
    run.isStopped = true;
    // Cutting it off now could leave it stored but marked as waiting, and send it twice.
    if (!run.isSent) run.controller.abort();
  }

  return {
    items,
    isRunning,
    add,
    update: patch,
    remove: (key) => setItems((list) => list.filter((i) => i.key !== key)),
    clear: () => setItems([]),
    start,
    cancel,
  };
}
