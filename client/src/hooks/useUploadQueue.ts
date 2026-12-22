import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { stripExtension } from '../lib/acceptedFiles.js';
import { errorMessage } from '../lib/errors.js';
import { todayISO } from '../lib/format.js';
import type { DocumentCreate } from '../types.js';

const NAME_MAX = 200;

export type QueueState =
  | { kind: 'waiting' }
  | { kind: 'uploading'; percent: number | null }
  | { kind: 'done'; documentId: string }
  | { kind: 'failed'; message: string }
  /** Fully sent, but the answer was lost: the document may be stored already. */
  | { kind: 'unsure' };

export interface QueueItem {
  key: string;
  file: File;
  documentName: string;
  invoiceDate: string;
  amountMajor: string;
  state: QueueState;
}

export type QueuePatch = Partial<Pick<QueueItem, 'documentName' | 'invoiceDate' | 'amountMajor'>>;

type ToMeta = (item: QueueItem) => DocumentCreate;

export interface UploadQueue {
  items: QueueItem[];
  isRunning: boolean;
  /** Cancelled, but the current file is still being finished. */
  isCancelling: boolean;
  /** `details` fills in what is known about a file; the rest gets a default. */
  add: (files: File[], details?: (index: number) => QueuePatch) => void;
  update: (key: string, patch: QueuePatch) => void;
  remove: (key: string) => void;
  clear: () => void;
  /** Sends the waiting and failed files, one after another. Never the unsure ones. */
  start: (toMeta: ToMeta) => Promise<void>;
  /** Puts an unsure file back in line. */
  sendAgain: (key: string) => void;
  /** Stops after the current file, which is cut short unless it is already fully sent. */
  cancel: () => void;
}

export const isPending = (item: QueueItem): boolean =>
  item.state.kind === 'waiting' || item.state.kind === 'failed';

/**
 * True when the server may have stored the file but its answer never came: the connection
 * dropped after the last byte, or the proxy in front of the server gave up. (The server's own
 * errors are never INTERNAL with a status above 500.)
 */
function isAnswerLost(err: unknown, isSent: boolean): boolean {
  const { code, status } = err as { code?: string; status?: number };
  if (code === 'NETWORK') return isSent;
  return code === 'INTERNAL' && status !== undefined && status > 500;
}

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
  const [isCancelling, setIsCancelling] = useState(false);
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

  function add(files: File[], details: (index: number) => QueuePatch = () => ({})) {
    const added = files.map((file, index) => ({
      key: `upload-file-${nextKeyRef.current++}`,
      file,
      documentName: stripExtension(file.name).slice(0, NAME_MAX),
      invoiceDate: todayISO(),
      amountMajor: '',
      ...details(index),
      state: WAITING,
    }));
    setItems((list) => [...list, ...added]);
  }

  async function send(run: Run, item: QueueItem, toMeta: ToMeta): Promise<QueueState> {
    run.isSent = false;
    try {
      const dto = await api.upload(item.file, toMeta(item), {
        signal: run.controller.signal,
        onProgress: ({ percent }) => {
          run.isSent = percent === 100;
          patch(item.key, { state: { kind: 'uploading', percent } });
        },
      });
      return dto?.id ? { kind: 'done', documentId: dto.id } : { kind: 'unsure' };
    } catch (err) {
      if ((err as { code?: string }).code === 'ABORTED') return WAITING;
      if (isAnswerLost(err, run.isSent)) return { kind: 'unsure' };
      return { kind: 'failed', message: errorMessage(err) };
    }
  }

  async function start(toMeta: ToMeta) {
    if (runRef.current) return;
    const run: Run = { controller: new AbortController(), isStopped: false, isSent: false };
    runRef.current = run;
    setIsRunning(true);
    const pending = items.filter(isPending);
    try {
      for (const item of pending) patch(item.key, { state: WAITING });
      for (const item of pending) {
        if (run.isStopped) break;
        patch(item.key, { state: { kind: 'uploading', percent: null } });
        patch(item.key, { state: await send(run, item, toMeta) });
      }
    } finally {
      runRef.current = null;
      setIsRunning(false);
      setIsCancelling(false);
    }
  }

  function cancel() {
    const run = runRef.current;
    if (!run) return;
    run.isStopped = true;
    setIsCancelling(true);
    // Cutting it off now could leave it stored but marked as waiting, and send it twice.
    if (!run.isSent) run.controller.abort();
  }

  return {
    items,
    isRunning,
    isCancelling,
    add,
    update: patch,
    remove: (key) => setItems((list) => list.filter((i) => i.key !== key)),
    clear: () => setItems([]),
    start,
    sendAgain: (key) => patch(key, { state: WAITING }),
    cancel,
  };
}
