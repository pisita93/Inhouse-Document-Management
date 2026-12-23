import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { stripExtension } from '../lib/acceptedFiles.js';
import { errorMessage } from '../lib/errors.js';
import { todayISO } from '../lib/format.js';
import { isAnswerLost, storedCopyFrom, type StoredCopy } from '../lib/uploadErrors.js';
import type { DocumentCreate } from '../types.js';

const NAME_MAX = 200;

export type QueueState =
  | { kind: 'waiting' }
  | { kind: 'uploading'; percent: number | null }
  | { kind: 'done'; documentId: string }
  | { kind: 'failed'; message: string }
  /** Fully sent, but the answer was lost: the document may be stored already. */
  | { kind: 'unsure' }
  /** Refused, because another document has this file. */
  | { kind: 'duplicate'; copy: StoredCopy };

export interface QueueItem {
  key: string;
  file: File;
  documentName: string;
  invoiceDate: string;
  amountMajor: string;
  state: QueueState;
  /** The user wants it stored although another document has it. */
  allowDuplicate?: boolean;
}

export type QueuePatch = Partial<Pick<QueueItem, 'documentName' | 'invoiceDate' | 'amountMajor'>>;

export type ToMeta = (item: QueueItem) => DocumentCreate;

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
  /** Sends the waiting and failed files, one after another. Never the unsure or duplicate ones. */
  start: (toMeta: ToMeta) => Promise<void>;
  /** Puts an unsure file back in line. */
  sendAgain: (key: string) => void;
  /** Sends one duplicate file, to be stored although another document has it. */
  uploadAnyway: (key: string, toMeta: ToMeta) => Promise<void>;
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
      const meta = toMeta(item);
      const dto = await api.upload(
        item.file,
        item.allowDuplicate ? { ...meta, allowDuplicate: true } : meta,
        {
          signal: run.controller.signal,
          onProgress: ({ percent }) => {
            run.isSent = percent === 100;
            patch(item.key, { state: { kind: 'uploading', percent } });
          },
        },
      );
      return dto?.id ? { kind: 'done', documentId: dto.id } : { kind: 'unsure' };
    } catch (err) {
      if ((err as { code?: string }).code === 'ABORTED') return WAITING;
      const copy = storedCopyFrom(err);
      if (copy) return { kind: 'duplicate', copy };
      if (isAnswerLost(err, run.isSent)) return { kind: 'unsure' };
      return { kind: 'failed', message: errorMessage(err) };
    }
  }

  async function sendAll(pending: QueueItem[], toMeta: ToMeta) {
    if (runRef.current) return;
    const run: Run = { controller: new AbortController(), isStopped: false, isSent: false };
    runRef.current = run;
    setIsRunning(true);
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

  async function uploadAnyway(key: string, toMeta: ToMeta) {
    const item = items.find((i) => i.key === key && i.state.kind === 'duplicate');
    if (!item || runRef.current) return;
    patch(key, { allowDuplicate: true });
    await sendAll([{ ...item, allowDuplicate: true }], toMeta);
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
    start: (toMeta) => sendAll(items.filter(isPending), toMeta),
    // Without allowDuplicate: if the file did arrive, the server says so.
    sendAgain: (key) => patch(key, { state: WAITING, allowDuplicate: false }),
    uploadAnyway,
    cancel,
  };
}
