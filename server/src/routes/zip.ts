import type { Readable } from 'node:stream';
import { Router, type Response } from 'express';
import { ZipFile } from 'yazl';
import { BulkIdsSchema, type DocumentDTO } from '../../../shared/schemas.js';
import { requireUser } from '../auth/types.js';
import { localStamp } from '../backup/names.js';
import { logger } from '../logger.js';
import { zipNames } from '../lib/zipNames.js';
import { ApiError } from '../middleware/errorHandler.js';
import { splitFilename, type FileStore } from '../storage/fileStore.js';
import { contentDisposition } from './fileResponse.js';
import type { createDocumentsRepo } from '../db/documentsRepo.js';

interface Deps {
  repo: ReturnType<typeof createDocumentsRepo>;
  store: FileStore;
}

interface ZipFileEntry {
  name: string;
  /** Null when the file is missing on disk. */
  size: number | null;
  uploadedAt: Date;
  open: () => Readable;
}

const MISSING_LIST = { documentName: 'Missing files', ext: 'txt' };
// PDFs and photos don't get smaller, and the NAS has better things to do.
const STORED = { compress: false } as const;

function toEntries(docs: DocumentDTO[], names: string[], store: FileStore): ZipFileEntry[] {
  return docs.map((doc, i) => {
    const { stem, ext } = splitFilename(doc.filename);
    return {
      name: names[i]!,
      size: store.size(stem, ext, doc.createdAt),
      uploadedAt: new Date(doc.createdAt),
      open: () => store.openStream(stem, ext, doc.createdAt),
    };
  });
}

/** Sends the files one after the other, as they are read. */
function sendZip(res: Response, entries: ZipFileEntry[], missingListName: string): void {
  const zip = new ZipFile();
  let current: Readable | null = null;
  const onError = (err: unknown) => {
    // The answer has begun, so all we can do is cut the connection.
    logger.error({ err }, 'ZIP download failed');
    res.destroy();
  };
  zip.on('error', onError);
  res.on('close', () => {
    // Also when the browser went away: nobody would close the file otherwise.
    current?.destroy();
    zip.outputStream.unpipe(res);
  });

  for (const { name, size, uploadedAt, open } of entries) {
    if (size === null) continue;
    zip.addReadStreamLazy(name, { ...STORED, size, mtime: uploadedAt }, (done) => {
      if (res.destroyed) return;
      current = open().on('error', onError);
      done(null, current);
    });
  }
  const missing = entries.filter((e) => e.size === null).map((e) => e.name);
  if (missing.length > 0) {
    const lines = ['These files are missing on the server:', '', ...missing, ''];
    zip.addBuffer(Buffer.from(lines.join('\r\n')), missingListName, STORED);
  }
  const onSize = (totalSize: number) => {
    if (totalSize >= 0) res.setHeader('Content-Length', totalSize);
  };
  zip.end(undefined, onSize as () => void); // its types leave out the size
  zip.outputStream.pipe(res);
}

export function zipRouter({ repo, store }: Deps): Router {
  const r = Router();

  r.get('/', (req, res, next) => {
    try {
      const { ids: raw } = req.query;
      const ids = BulkIdsSchema.parse(typeof raw === 'string' ? raw.split(',') : raw);
      const viewer = requireUser(req);
      const docs = [...new Set(ids)].flatMap((id) => repo.getById(id, viewer) ?? []);
      if (docs.length === 0) throw new ApiError(404, 'NOT_FOUND', 'documents not found');

      const names = zipNames([
        ...docs.map((d) => ({
          documentName: d.documentName,
          ext: splitFilename(d.filename).ext,
        })),
        MISSING_LIST,
      ]);
      const entries = toEntries(docs, names, store);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        contentDisposition('attachment', `documents-${localStamp(new Date())}.zip`),
      );
      res.setHeader('Cache-Control', 'no-store');
      sendZip(res, entries, names[docs.length]!);
    } catch (e) {
      next(e);
    }
  });

  return r;
}
