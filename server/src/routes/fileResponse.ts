import type { Response } from 'express';
import { ApiError } from '../middleware/errorHandler.js';
import { splitFilename, type FileStore } from '../storage/fileStore.js';

/**
 * RFC 6266 Content-Disposition. Node rejects header characters above U+00FF, so the
 * quoted `filename` is an ASCII fallback and `filename*` carries the exact UTF-8 name.
 */
export function contentDisposition(kind: 'inline' | 'attachment', fileName: string): string {
  const fallback = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '');
  const extended = encodeURIComponent(fileName).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${kind}; filename="${fallback}"; filename*=UTF-8''${extended}`;
}

export interface StoredFileRef {
  filename: string;
  originalName: string;
  mimeType: string;
  /** The document's created_at: it picks the YYYY/MM folder for every version. */
  createdAt: string;
}

/** Streams a stored file, or throws 410 FILE_GONE when it is missing on disk. */
export function sendStoredFile(
  res: Response,
  store: FileStore,
  file: StoredFileRef,
  kind: 'inline' | 'attachment',
): void {
  const { stem, ext } = splitFilename(file.filename);
  if (!store.exists(stem, ext, file.createdAt)) {
    throw new ApiError(410, 'FILE_GONE', 'file is no longer in storage');
  }
  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('Content-Disposition', contentDisposition(kind, file.originalName));
  // Replacing a file keeps the URL, so caches must revalidate instead of reusing old bytes.
  res.setHeader('Cache-Control', 'no-cache');
  store.openStream(stem, ext, file.createdAt).pipe(res);
}
