import { useEffect, useRef, useState } from 'react';
import { listNames } from '../lib/acceptedFiles.js';
import { preparePage, UnreadablePhotoError, type ScanPage } from '../lib/scan/preparePage.js';

export const MAX_PAGES = 30;

export interface ScanPages {
  pages: ScanPage[];
  /** How many photos are still to be read. */
  waiting: number;
  isFull: boolean;
  /** Which of the photos added last were left out, and why. */
  problem: string | null;
  addPhotos: (photos: File[]) => void;
  /** Turns a page a quarter to the right. */
  turn: (key: string) => void;
  move: (key: string, by: -1 | 1) => void;
  remove: (key: string) => void;
  clear: () => void;
}

function leftOutMessage(count: number): string | null {
  if (count <= 0) return null;
  const photos = count === 1 ? '1 photo was' : `${count} photos were`;
  return `A scan can have ${MAX_PAGES} pages, so ${photos} left out.`;
}

function unreadableMessage(names: string[]): string {
  return `${listNames(names)} can't be read as ${names.length === 1 ? 'a photo' : 'photos'}.`;
}

function moved(pages: ScanPage[], key: string, by: -1 | 1): ScanPage[] {
  const from = pages.findIndex((p) => p.key === key);
  const to = from + by;
  if (from < 0 || to < 0 || to >= pages.length) return pages;
  const others = pages.filter((p) => p.key !== key);
  return [...others.slice(0, to), pages[from]!, ...others.slice(to)];
}

/** The photos that will become one PDF. */
export function useScanPages(): ScanPages {
  const [pages, setPages] = useState<ScanPage[]>([]);
  const [waiting, setWaiting] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const nextKeyRef = useRef(0);
  /** One photo is read at a time: at full size each takes about 50 MB. */
  const readingRef = useRef(Promise.resolve());
  /** Counts how often the pages were cleared, so that older photos are dropped. */
  const roundRef = useRef(0);

  useEffect(
    () => () => {
      roundRef.current += 1;
    },
    [],
  );

  async function read(photos: File[], round: number) {
    const isCurrent = () => round === roundRef.current;
    const unreadable: string[] = [];
    for (const photo of photos) {
      if (!isCurrent()) return;
      try {
        const page = await preparePage(photo);
        if (!isCurrent()) return;
        const key = `scan-page-${nextKeyRef.current++}`;
        setPages((list) => [...list, { ...page, key, turns: 0 }]);
      } catch (err) {
        if (!isCurrent()) return;
        unreadable.push(err instanceof UnreadablePhotoError ? err.fileName : photo.name);
      }
      setWaiting((n) => n - 1);
    }
    if (unreadable.length === 0) return;
    setProblem((other) => [other, unreadableMessage(unreadable)].filter(Boolean).join(' '));
  }

  function addPhotos(photos: File[]) {
    const taken = photos.slice(0, Math.max(0, MAX_PAGES - pages.length - waiting));
    const round = roundRef.current;
    setProblem(leftOutMessage(photos.length - taken.length));
    setWaiting((n) => n + taken.length);
    readingRef.current = readingRef.current.then(() => read(taken, round));
  }

  function clear() {
    roundRef.current += 1;
    setPages([]);
    setWaiting(0);
    setProblem(null);
  }

  return {
    pages,
    waiting,
    isFull: pages.length + waiting >= MAX_PAGES,
    problem,
    addPhotos,
    turn: (key) =>
      setPages((list) =>
        list.map((p) =>
          p.key === key ? { ...p, turns: ((p.turns + 1) % 4) as ScanPage['turns'] } : p,
        ),
      ),
    move: (key, by) => setPages((list) => moved(list, key, by)),
    remove: (key) => setPages((list) => list.filter((p) => p.key !== key)),
    clear,
  };
}
