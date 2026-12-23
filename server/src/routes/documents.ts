import { Router, type Request } from 'express';
import { v4 as uuidv4 } from 'uuid';
import {
  DocumentCreateSchema,
  DocumentUpdateSchema,
  ListQuerySchema,
} from '../../../shared/schemas.js';
import { localISODate } from '../../../shared/dates.js';
import { requireUser } from '../auth/types.js';
import { ApiError } from '../middleware/errorHandler.js';
import { uploadMiddleware, sniffOrThrow, multerErrorAsApiError } from '../middleware/upload.js';
import { decodeOriginalName } from '../lib/fileNames.js';
import { hashBuffer } from '../storage/fileHash.js';
import { sendStoredFile } from './fileResponse.js';
import type { createDocumentsRepo, DocumentRowInput } from '../db/documentsRepo.js';
import type { createDocumentTypesRepo } from '../db/documentTypesRepo.js';
import type { createCategoriesRepo } from '../db/categoriesRepo.js';
import type { createTagsRepo } from '../db/tagsRepo.js';
import type { FileVersionsRepo } from '../db/fileVersionsRepo.js';
import type { FileStore } from '../storage/fileStore.js';

interface Deps {
  repo: ReturnType<typeof createDocumentsRepo>;
  documentTypesRepo: ReturnType<typeof createDocumentTypesRepo>;
  categoriesRepo: ReturnType<typeof createCategoriesRepo>;
  tagsRepo: ReturnType<typeof createTagsRepo>;
  fileVersionsRepo: FileVersionsRepo;
  store: FileStore;
}

function parseMetadata(raw: unknown): unknown {
  if (typeof raw !== 'string') {
    throw new ApiError(400, 'VALIDATION', 'metadata field is required');
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new ApiError(400, 'VALIDATION', 'metadata is not valid JSON');
  }
}

function loadValidType(typeId: string, deps: Deps) {
  const type = deps.documentTypesRepo.getById(typeId);
  if (!type || type.disabledAt) {
    throw new ApiError(400, 'UNKNOWN_OR_DISABLED_TYPE', `type '${typeId}' is not available`);
  }
  return type;
}

function assertValidCategory(categoryId: string | null, deps: Deps): void {
  if (!categoryId) return;
  const cat = deps.categoriesRepo.getById(categoryId);
  if (!cat || cat.disabledAt) {
    throw new ApiError(
      400,
      'UNKNOWN_OR_DISABLED_CATEGORY',
      `category '${categoryId}' is not available`,
    );
  }
}

function assertNotStoredYet(fileHash: string, deps: Deps): void {
  const copy = deps.repo.findByHash(fileHash);
  if (!copy) return;
  throw new ApiError(409, 'DUPLICATE_FILE', 'this file is already stored', {
    documentId: copy.id,
    documentName: copy.documentName,
  });
}

function assertOtherFile(id: string, fileHash: string, deps: Deps): void {
  if (!deps.repo.hasFile(id, fileHash)) return;
  throw new ApiError(409, 'SAME_FILE', 'the document already has this file');
}

export function documentsRouter(deps: Deps): Router {
  const { repo, store } = deps;
  const r = Router();

  r.post('/', (req, res, next) => {
    uploadMiddleware(req, res, async (err) => {
      try {
        const mapped = multerErrorAsApiError(err);
        if (mapped) throw mapped;
        if (err) throw err;

        const file = (req as Request & { file?: Express.Multer.File }).file;
        if (!file) throw new ApiError(400, 'VALIDATION', 'file is required');

        const rawMeta = parseMetadata((req.body as Record<string, unknown>).metadata);
        const meta = DocumentCreateSchema.parse(rawMeta);

        const type = loadValidType(meta.type, deps);
        assertValidCategory(meta.categoryId ?? null, deps);

        if (type.requiresFinancial) {
          if (
            meta.invoiceDate === undefined ||
            meta.amount === undefined ||
            meta.currency === undefined
          ) {
            throw new ApiError(
              400,
              'FINANCIAL_FIELDS_REQUIRED',
              `type '${type.id}' requires invoice_date, amount, currency`,
            );
          }
        }

        const { mime, ext } = await sniffOrThrow(file.buffer, file.originalname);

        const fileHash = await hashBuffer(file.buffer);
        if (!meta.allowDuplicate) assertNotStoredYet(fileHash, deps);

        const id = uuidv4();
        const uploadedAt = new Date();
        const now = uploadedAt.toISOString();
        const filename = `${id}.${ext}`;

        await store.write(id, ext, now, file.buffer);

        const rowInput: DocumentRowInput = {
          id,
          documentName: meta.documentName,
          type: meta.type,
          documentDate: localISODate(uploadedAt),
          invoiceDate: meta.invoiceDate ?? null,
          amount: meta.amount ?? null,
          currency: meta.currency ?? null,
          shortNote: meta.shortNote ?? null,
          note: meta.note ?? null,
          filename,
          originalName: decodeOriginalName(file.originalname),
          mimeType: mime,
          sizeBytes: file.size,
          fileHash,
          createdAt: now,
        };

        let dto;
        try {
          // Again, in case the same file arrived meanwhile. Nothing may be awaited before the insert.
          if (!meta.allowDuplicate) assertNotStoredYet(fileHash, deps);
          dto = repo.insertWithRelations({
            dto: rowInput,
            categoryId: meta.categoryId ?? null,
            tagNames: meta.tagNames ?? [],
          });
        } catch (e) {
          await store.unlink(id, ext, now);
          throw e;
        }

        res.status(201).json(dto);
      } catch (e) {
        next(e);
      }
    });
  });

  // Replace the file. The existence check runs before the upload middleware, so an
  // unknown id never buffers a (possibly 4 GB) body.
  r.post('/:id/file', (req, res, next) => {
    const id = req.params.id ?? '';
    const doc = repo.getById(id);
    if (!doc) {
      next(new ApiError(404, 'NOT_FOUND', 'document not found'));
      return;
    }
    uploadMiddleware(req, res, async (err) => {
      try {
        const mapped = multerErrorAsApiError(err);
        if (mapped) throw mapped;
        if (err) throw err;

        const file = (req as Request & { file?: Express.Multer.File }).file;
        if (!file) throw new ApiError(400, 'VALIDATION', 'file is required');
        const { mime, ext } = await sniffOrThrow(file.buffer, file.originalname);
        const fileHash = await hashBuffer(file.buffer);
        assertOtherFile(id, fileHash, deps);

        // New files go in the document's created_at folder, next to its other versions.
        const stem = uuidv4();
        await store.write(stem, ext, doc.createdAt, file.buffer);

        let replaced;
        try {
          // Again, in case the same file arrived meanwhile. Nothing may be awaited before the change.
          assertOtherFile(id, fileHash, deps);
          replaced = deps.fileVersionsRepo.replaceFile(
            id,
            {
              filename: `${stem}.${ext}`,
              originalName: decodeOriginalName(file.originalname),
              mimeType: mime,
              sizeBytes: file.size,
              fileHash,
            },
            new Date().toISOString(),
            requireUser(req).id,
          );
        } catch (e) {
          await store.unlink(stem, ext, doc.createdAt);
          throw e;
        }
        if (!replaced) {
          // Deleted while the upload was in flight.
          await store.unlink(stem, ext, doc.createdAt);
          throw new ApiError(404, 'NOT_FOUND', 'document not found');
        }
        res.json(repo.getById(id));
      } catch (e) {
        next(e);
      }
    });
  });

  r.get('/', (req, res, next) => {
    try {
      const raw: Record<string, unknown> = { ...req.query };
      if (raw.tagIds !== undefined && !Array.isArray(raw.tagIds)) {
        raw.tagIds = [raw.tagIds];
      }
      const q = ListQuerySchema.parse(raw);
      res.json(repo.list(q));
    } catch (e) {
      next(e);
    }
  });

  r.get('/:id', (req, res, next) => {
    try {
      const id = req.params.id ?? '';
      const dto = repo.getById(id);
      if (!dto) throw new ApiError(404, 'NOT_FOUND', 'document not found');
      res.json(dto);
    } catch (e) {
      next(e);
    }
  });

  r.get('/:id/file', (req, res, next) => {
    try {
      const dto = repo.getById(req.params.id ?? '');
      if (!dto) throw new ApiError(404, 'NOT_FOUND', 'document not found');
      sendStoredFile(res, store, dto, req.query.inline === '1' ? 'inline' : 'attachment', next);
    } catch (e) {
      next(e);
    }
  });

  r.get('/:id/versions', (req, res, next) => {
    try {
      const id = req.params.id ?? '';
      if (!repo.getById(id)) throw new ApiError(404, 'NOT_FOUND', 'document not found');
      res.json({ items: deps.fileVersionsRepo.listVersions(id) });
    } catch (e) {
      next(e);
    }
  });

  r.get('/:id/versions/:n/file', (req, res, next) => {
    try {
      const id = req.params.id ?? '';
      const dto = repo.getById(id);
      const n = /^\d+$/.test(req.params.n ?? '') ? Number(req.params.n) : 0;
      if (!dto || n < 1) throw new ApiError(404, 'NOT_FOUND', 'version not found');
      const inline = req.query.inline === '1';

      const currentNo = deps.fileVersionsRepo.listVersions(id)[0]?.versionNo;
      if (n === currentNo) {
        res.redirect(302, `/api/documents/${id}/file${inline ? '?inline=1' : ''}`);
        return;
      }
      const version = deps.fileVersionsRepo.getVersion(id, n);
      if (!version) throw new ApiError(404, 'NOT_FOUND', 'version not found');
      // Every version lives in the document's created_at folder.
      sendStoredFile(
        res,
        store,
        { ...version, createdAt: dto.createdAt },
        inline ? 'inline' : 'attachment',
        next,
      );
    } catch (e) {
      next(e);
    }
  });

  // Moves it to the recycle bin; routes/bin.ts restores it or removes it for good.
  r.delete('/:id', (req, res, next) => {
    try {
      const id = req.params.id ?? '';
      if (!repo.softDelete(id, requireUser(req).id, new Date().toISOString())) {
        throw new ApiError(404, 'NOT_FOUND', 'document not found');
      }
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  });

  r.patch('/:id', (req, res, next) => {
    try {
      const id = req.params.id ?? '';
      const current = repo.getById(id);
      if (!current) throw new ApiError(404, 'NOT_FOUND', 'document not found');

      const patch = DocumentUpdateSchema.parse(req.body);
      const type = loadValidType(patch.type ?? current.type, deps);

      const effCategoryId =
        'categoryId' in patch ? (patch.categoryId ?? null) : (current.category?.id ?? null);
      assertValidCategory(effCategoryId, deps);

      const effInvoice = 'invoiceDate' in patch ? (patch.invoiceDate ?? null) : current.invoiceDate;
      const effAmount = 'amount' in patch ? (patch.amount ?? null) : current.amount;
      const effCurrency = 'currency' in patch ? (patch.currency ?? null) : current.currency;

      if (type.requiresFinancial) {
        if (effInvoice == null || effAmount == null || effCurrency == null) {
          throw new ApiError(
            400,
            'FINANCIAL_FIELDS_REQUIRED',
            `type '${type.id}' requires invoice_date, amount, currency`,
          );
        }
      } else if (effInvoice != null || effAmount != null || effCurrency != null) {
        throw new ApiError(
          400,
          'FINANCIAL_FIELDS_NOT_ALLOWED',
          `type '${type.id}' must not carry invoice_date, amount, or currency`,
        );
      }

      const updated = repo.update(id, patch, requireUser(req).id);
      if (!updated) throw new ApiError(404, 'NOT_FOUND', 'document not found');
      res.json(updated);
    } catch (e) {
      next(e);
    }
  });

  r.get('/:id/revisions', (req, res, next) => {
    try {
      const id = req.params.id ?? '';
      if (!repo.getById(id)) throw new ApiError(404, 'NOT_FOUND', 'document not found');
      res.json({ items: repo.getRevisions(id) });
    } catch (e) {
      next(e);
    }
  });

  return r;
}
