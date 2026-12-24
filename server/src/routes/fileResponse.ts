import type { NextFunction, Response } from 'express';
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

/**
 * Streams a stored file, or throws 410 FILE_GONE when it is missing on disk. Read errors
 * after the check (file removed in between, permissions) go to `next` instead of being
 * left unhandled, which would crash the process.
 */
export function sendStoredFile(
  res: Response,
  store: FileStore,
  file: StoredFileRef,
  kind: 'inline' | 'attachment',
  next: NextFunction,
): void {
  const { stem, ext } = splitFilename(file.filename);
  if (!store.exists(stem, ext, file.createdAt)) {
    throw new ApiError(410, 'FILE_GONE', 'file is no longer in storage');
  }
  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('Content-Disposition', contentDisposition(kind, file.originalName));
  // Not everyone may see it, and replacing a file keeps the URL: only the person's own browser may
  // keep a copy, and it has to ask before using it.
  res.setHeader('Cache-Control', 'private, no-cache');
  const stream = store.openStream(stem, ext, file.createdAt);
  stream.on('error', (err: NodeJS.ErrnoException) => {
    if (res.headersSent) {
      res.destroy(err); // mid-transfer: all we can do is cut the connection
      return;
    }
    // Nothing was sent yet: drop the file headers so the error handler's JSON goes out as JSON.
    for (const h of ['Content-Type', 'Content-Disposition', 'Cache-Control']) res.removeHeader(h);
    next(
      err.code === 'ENOENT' ? new ApiError(410, 'FILE_GONE', 'file is no longer in storage') : err,
    );
  });
  stream.pipe(res);
}
