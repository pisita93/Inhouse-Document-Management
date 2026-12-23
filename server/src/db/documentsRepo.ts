import { v4 as uuidv4 } from 'uuid';
import { hasSearchWords, matchesSearch } from '../lib/searchMatch.js';
import { expiresAt } from '../bin/retention.js';
import type { DB } from './connection.js';
import type {
  DeletedDocumentDTO,
  DocumentDTO,
  Currency,
  ListQuery,
  RevisionDTO,
  DocumentUpdate,
} from '../../../shared/schemas.js';

interface DocumentRow {
  id: string;
  document_name: string;
  type: string;
  category_id: string | null;
  document_date: string;
  invoice_date: string | null;
  amount: number | null;
  currency: Currency | null;
  short_note: string | null;
  note: string | null;
  filename: string;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  created_at: string;
}

export interface DocumentRowInput {
  id: string;
  documentName: string;
  type: string;
  documentDate: string;
  invoiceDate: string | null;
  amount: number | null;
  currency: Currency | null;
  shortNote: string | null;
  note: string | null;
  filename: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  /** SHA-256 (hex) of the file. */
  fileHash: string;
  createdAt: string;
}

/** A document that has a certain file already. */
export interface StoredCopy {
  id: string;
  documentName: string;
}

/** A document whose file hasn't been read for the duplicate check yet. */
export interface UnhashedDocument {
  rowid: number;
  id: string;
  filename: string;
  createdAt: string;
}

interface Joins {
  category: { id: string; name: string } | null;
  tags: Array<{ id: string; name: string }>;
}

function rowToDTO(r: DocumentRow, joins: Joins): DocumentDTO {
  return {
    id: r.id,
    documentName: r.document_name,
    type: r.type,
    category: joins.category,
    tags: joins.tags,
    documentDate: r.document_date,
    invoiceDate: r.invoice_date,
    amount: r.amount,
    currency: r.currency,
    shortNote: r.short_note ?? undefined,
    note: r.note ?? undefined,
    filename: r.filename,
    originalName: r.original_name,
    mimeType: r.mime_type,
    sizeBytes: r.size_bytes,
    createdAt: r.created_at,
  };
}

export interface ListResult {
  items: DocumentDTO[];
  total: number;
  page: number;
  pageSize: number;
}

function shortNoteToLike(pattern: string): string {
  const escaped = pattern.replace(/[\\%_]/g, (ch) => `\\${ch}`);
  const withWildcards = escaped.replace(/\*/g, '%');
  return withWildcards.includes('%') ? withWildcards : `%${withWildcards}%`;
}

/**
 * Everything a search looks in. Read from the tables themselves, not from documents_fts, whose
 * copy of the tag names isn't updated when a tag is renamed.
 */
const SEARCH_FIELDS = `d.document_name, d.note, d.short_note, d.original_name,
  (SELECT c.name FROM categories c WHERE c.id = d.category_id),
  (SELECT GROUP_CONCAT(t.name, char(10)) FROM tags t
   JOIN document_tags dt ON dt.tag_id = t.id WHERE dt.document_id = d.id)`;

function str(v: unknown): string | null {
  return v === null || v === undefined ? null : String(v);
}

function joinTagNames(names: string[]): string | null {
  return names.length === 0 ? null : [...names].sort().join(', ');
}

export function createDocumentsRepo(db: DB) {
  db.function('matches_search', { varargs: true, deterministic: true }, (q, ...fields) =>
    matchesSearch(q as string, ...(fields as Array<string | null>)) ? 1 : 0,
  );

  const insertStmt = db.prepare(`
    INSERT INTO documents (
      id, document_name, type, category_id, document_date, invoice_date, amount, currency,
      short_note, note,
      filename, original_name, mime_type, size_bytes, file_hash, created_at
    ) VALUES (
      @id, @documentName, @type, @categoryId, @documentDate, @invoiceDate, @amount, @currency,
      @shortNote, @note,
      @filename, @originalName, @mimeType, @sizeBytes, @fileHash, @createdAt
    )
  `);

  const getStmt = db.prepare(`SELECT * FROM documents WHERE id = ? AND deleted_at IS NULL`);
  const findByHashStmt = db.prepare(
    `SELECT id, document_name AS documentName FROM documents
      WHERE file_hash = ? AND deleted_at IS NULL ORDER BY created_at, rowid LIMIT 1`,
  );
  const hasFileStmt = db.prepare(
    `SELECT 1 FROM documents WHERE id = ? AND file_hash = ? AND deleted_at IS NULL`,
  );
  const nextUnhashedStmt = db.prepare(
    `SELECT rowid, id, filename, created_at AS createdAt FROM documents
      WHERE file_hash IS NULL AND rowid > ? ORDER BY rowid LIMIT 1`,
  );
  const setHashStmt = db.prepare(
    `UPDATE documents SET file_hash = ? WHERE id = ? AND filename = ?`,
  );
  const softDeleteStmt = db.prepare(
    `UPDATE documents SET deleted_at = ?, deleted_by = ? WHERE id = ? AND deleted_at IS NULL`,
  );
  const restoreStmt = db.prepare(
    `UPDATE documents SET deleted_at = NULL, deleted_by = NULL
      WHERE id = ? AND deleted_at IS NOT NULL`,
  );
  const listDeletedStmt = db.prepare(
    `SELECT d.id, d.document_name AS documentName, d.mime_type AS mimeType,
            d.deleted_at AS deletedAt, u.username AS deletedByName
       FROM documents d LEFT JOIN users u ON u.id = d.deleted_by
      WHERE d.deleted_at IS NOT NULL ORDER BY d.deleted_at DESC, d.rowid DESC`,
  );
  const getDeletedStmt = db.prepare(
    `SELECT filename, created_at AS createdAt FROM documents
      WHERE id = ? AND deleted_at IS NOT NULL`,
  );
  const expiredStmt = db.prepare(`SELECT id FROM documents WHERE deleted_at <= ?`).pluck();
  const deleteForeverStmt = db.prepare(
    `DELETE FROM documents WHERE id = @id AND deleted_at IS NOT NULL
        AND (@before IS NULL OR deleted_at <= @before)`,
  );
  const getCategoryStmt = db.prepare(`SELECT id, name FROM categories WHERE id = ?`);

  const upsertTagStmt = db.prepare(
    `INSERT OR IGNORE INTO tags (id, name, created_at) VALUES (@id, @name, @created_at)`,
  );
  const selectTagByNameStmt = db.prepare(`SELECT id, name FROM tags WHERE name = ? COLLATE NOCASE`);
  const linkTagStmt = db.prepare(
    `INSERT OR IGNORE INTO document_tags (document_id, tag_id) VALUES (?, ?)`,
  );

  const updateStmt = db.prepare(`
    UPDATE documents SET
      document_name = @documentName, type = @type, category_id = @categoryId,
      document_date = @documentDate, invoice_date = @invoiceDate, amount = @amount,
      currency = @currency, short_note = @shortNote, note = @note
    WHERE id = @id
  `);
  const deleteTagLinksStmt = db.prepare(`DELETE FROM document_tags WHERE document_id = ?`);
  const selectTagNamesByDocStmt = db.prepare(
    `SELECT t.name FROM document_tags dt JOIN tags t ON t.id = dt.tag_id WHERE dt.document_id = ? ORDER BY t.name`,
  );
  const insertRevisionStmt = db.prepare(`
    INSERT INTO document_revisions (id, document_id, field, old_value, new_value, changed_by, changed_at)
    VALUES (@id, @documentId, @field, @oldValue, @newValue, @changedBy, @changedAt)
  `);
  const selectRevisionsStmt = db.prepare(
    `SELECT r.*, u.username AS changed_by_name
       FROM document_revisions r LEFT JOIN users u ON u.id = r.changed_by
      WHERE r.document_id = ? ORDER BY r.changed_at DESC, r.rowid DESC`,
  );

  function buildListSQL(q: ListQuery): {
    sql: string;
    countSQL: string;
    params: unknown[];
    orderParams: unknown[];
  } {
    const where: string[] = ['d.deleted_at IS NULL'];
    const params: unknown[] = [];
    const orderParams: unknown[] = [];
    let orderBy = 'ORDER BY d.document_date DESC, d.created_at DESC';

    if (q.q && hasSearchWords(q.q)) {
      where.push(`matches_search(?, ${SEARCH_FIELDS})`);
      params.push(q.q);
      // Documents with every word in the name come first.
      orderBy =
        'ORDER BY matches_search(?, d.document_name) DESC, d.document_date DESC, d.created_at DESC';
      orderParams.push(q.q);
    }
    if (q.type) {
      where.push('d.type = ?');
      params.push(q.type);
    }
    if (q.categoryId) {
      where.push('d.category_id = ?');
      params.push(q.categoryId);
    }
    if (q.tagIds && q.tagIds.length > 0) {
      const placeholders = q.tagIds.map(() => '?').join(',');
      if (q.tagMatch === 'any') {
        where.push(
          `d.id IN (SELECT document_id FROM document_tags WHERE tag_id IN (${placeholders}))`,
        );
        params.push(...q.tagIds);
      } else {
        where.push(
          `d.id IN (SELECT document_id FROM document_tags WHERE tag_id IN (${placeholders})` +
            ` GROUP BY document_id HAVING COUNT(DISTINCT tag_id) = ?)`,
        );
        params.push(...q.tagIds, q.tagIds.length);
      }
    }
    if (q.invoiceDateFrom) {
      where.push('d.invoice_date >= ?');
      params.push(q.invoiceDateFrom);
    }
    if (q.invoiceDateTo) {
      where.push('d.invoice_date <= ?');
      params.push(q.invoiceDateTo);
    }
    if (q.uploadDateFrom) {
      where.push('d.document_date >= ?');
      params.push(q.uploadDateFrom);
    }
    if (q.uploadDateTo) {
      where.push('d.document_date <= ?');
      params.push(q.uploadDateTo);
    }
    if (q.shortNote) {
      where.push("d.short_note LIKE ? ESCAPE '\\'");
      params.push(shortNoteToLike(q.shortNote));
    }

    const whereClause = `WHERE ${where.join(' AND ')}`;
    const sql = `SELECT d.* FROM documents d ${whereClause} ${orderBy} LIMIT ? OFFSET ?`;
    const countSQL = `SELECT COUNT(*) AS c FROM documents d ${whereClause}`;
    return { sql, countSQL, params, orderParams };
  }

  function attachJoins(rows: DocumentRow[]): DocumentDTO[] {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const tagPlaceholders = ids.map(() => '?').join(',');
    const tagRows = db
      .prepare(
        `SELECT dt.document_id, t.id, t.name
         FROM document_tags dt JOIN tags t ON t.id = dt.tag_id
         WHERE dt.document_id IN (${tagPlaceholders})
         ORDER BY t.name`,
      )
      .all(...ids) as Array<{ document_id: string; id: string; name: string }>;

    const tagsByDoc = new Map<string, Array<{ id: string; name: string }>>();
    for (const tr of tagRows) {
      const arr = tagsByDoc.get(tr.document_id) ?? [];
      arr.push({ id: tr.id, name: tr.name });
      tagsByDoc.set(tr.document_id, arr);
    }

    const categoryIds = rows.map((r) => r.category_id).filter((x): x is string => x !== null);
    const catRows =
      categoryIds.length === 0
        ? []
        : (db
            .prepare(
              `SELECT id, name FROM categories WHERE id IN (${categoryIds.map(() => '?').join(',')})`,
            )
            .all(...categoryIds) as Array<{ id: string; name: string }>);
    const catById = new Map(catRows.map((c) => [c.id, c]));

    return rows.map((r) =>
      rowToDTO(r, {
        category: r.category_id ? (catById.get(r.category_id) ?? null) : null,
        tags: tagsByDoc.get(r.id) ?? [],
      }),
    );
  }

  function resolveCategoryById(categoryId: string | null): { id: string; name: string } | null {
    if (!categoryId) return null;
    const row = getCategoryStmt.get(categoryId) as { id: string; name: string } | undefined;
    return row ?? null;
  }

  return {
    insertWithRelations(input: {
      dto: DocumentRowInput;
      categoryId: string | null;
      tagNames: string[];
    }): DocumentDTO {
      let resolvedCategory: { id: string; name: string } | null = null;
      const resolvedTags: Array<{ id: string; name: string }> = [];
      const seenTagNames = new Set<string>();

      const txn = db.transaction(() => {
        insertStmt.run({
          id: input.dto.id,
          documentName: input.dto.documentName,
          type: input.dto.type,
          categoryId: input.categoryId,
          documentDate: input.dto.documentDate,
          invoiceDate: input.dto.invoiceDate,
          amount: input.dto.amount,
          currency: input.dto.currency,
          shortNote: input.dto.shortNote,
          note: input.dto.note,
          filename: input.dto.filename,
          originalName: input.dto.originalName,
          mimeType: input.dto.mimeType,
          sizeBytes: input.dto.sizeBytes,
          fileHash: input.dto.fileHash,
          createdAt: input.dto.createdAt,
        });

        resolvedCategory = resolveCategoryById(input.categoryId);

        for (const rawName of input.tagNames) {
          const name = rawName.trim().toLowerCase();
          if (!name || seenTagNames.has(name)) continue;
          seenTagNames.add(name);
          upsertTagStmt.run({
            id: uuidv4(),
            name,
            created_at: new Date().toISOString(),
          });
          const tagRow = selectTagByNameStmt.get(name) as { id: string; name: string } | undefined;
          if (!tagRow) {
            throw new Error(`tag upsert failed for name=${name}`);
          }
          linkTagStmt.run(input.dto.id, tagRow.id);
          resolvedTags.push({ id: tagRow.id, name: tagRow.name });
        }
      });
      txn();

      const row = getStmt.get(input.dto.id) as DocumentRow;
      return rowToDTO(row, { category: resolvedCategory, tags: resolvedTags });
    },

    getById(id: string): DocumentDTO | null {
      const row = getStmt.get(id) as DocumentRow | undefined;
      if (!row) return null;
      return attachJoins([row])[0] ?? null;
    },

    /** The oldest document whose current file has this hash, those in the recycle bin left out. */
    findByHash(hash: string): StoredCopy | null {
      return (findByHashStmt.get(hash) as StoredCopy | undefined) ?? null;
    },

    /** Whether this is the document's current file. */
    hasFile(id: string, hash: string): boolean {
      return hasFileStmt.get(id, hash) !== undefined;
    },

    /** The next document without a hash, those in the recycle bin included: they can come back. */
    nextUnhashed(afterRowid: number): UnhashedDocument | null {
      return (nextUnhashedStmt.get(afterRowid) as UnhashedDocument | undefined) ?? null;
    },

    /** Saves the hash of `filename`. False if that isn't the document's current file any more. */
    setHash(id: string, filename: string, hash: string): boolean {
      return setHashStmt.run(hash, id, filename).changes > 0;
    },

    list(q: ListQuery): ListResult {
      const { sql, countSQL, params, orderParams } = buildListSQL(q);
      const offset = (q.page - 1) * q.pageSize;
      const rows = db
        .prepare(sql)
        .all(...params, ...orderParams, q.pageSize, offset) as DocumentRow[];
      const total = (db.prepare(countSQL).get(...params) as { c: number }).c;
      return {
        items: attachJoins(rows),
        total,
        page: q.page,
        pageSize: q.pageSize,
      };
    },

    /** Moves a document to the recycle bin. False if it doesn't exist or is there already. */
    softDelete(id: string, by: string, at: string): boolean {
      return softDeleteStmt.run(at, by, id).changes > 0;
    },

    /** Takes a document out of the recycle bin, exactly as it was. False if it isn't there. */
    restore(id: string): boolean {
      return restoreStmt.run(id).changes > 0;
    },

    /** The recycle bin, last deleted first. */
    listDeleted(): DeletedDocumentDTO[] {
      const rows = listDeletedStmt.all() as Array<Omit<DeletedDocumentDTO, 'expiresAt'>>;
      return rows.map((r) => ({ ...r, expiresAt: expiresAt(r.deletedAt) }));
    },

    getDeleted(id: string): { filename: string; createdAt: string } | null {
      const row = getDeletedStmt.get(id) as { filename: string; createdAt: string } | undefined;
      return row ?? null;
    },

    /** Documents deleted at or before `before`. */
    expiredIds(before: string): string[] {
      return expiredStmt.all(before) as string[];
    },

    /**
     * Removes a document that is in the recycle bin, and was put there no later than
     * `deletedBefore` if given. Its files are the caller's to remove.
     */
    deleteForever(id: string, deletedBefore?: string): boolean {
      return deleteForeverStmt.run({ id, before: deletedBefore ?? null }).changes > 0;
    },

    reset(): void {
      db.prepare('DELETE FROM documents').run();
    },

    update(id: string, patch: DocumentUpdate, changedBy: string | null): DocumentDTO | null {
      const cur = getStmt.get(id) as DocumentRow | undefined;
      if (!cur) return null;

      const curTags = (selectTagNamesByDocStmt.all(id) as Array<{ name: string }>).map(
        (r) => r.name,
      );
      const curCatName = cur.category_id
        ? ((getCategoryStmt.get(cur.category_id) as { name: string } | undefined)?.name ?? null)
        : null;

      const next = {
        id,
        documentName: patch.documentName ?? cur.document_name,
        type: patch.type ?? cur.type,
        categoryId: 'categoryId' in patch ? (patch.categoryId ?? null) : cur.category_id,
        documentDate: patch.documentDate ?? cur.document_date,
        invoiceDate: 'invoiceDate' in patch ? (patch.invoiceDate ?? null) : cur.invoice_date,
        amount: 'amount' in patch ? (patch.amount ?? null) : cur.amount,
        currency: 'currency' in patch ? (patch.currency ?? null) : cur.currency,
        shortNote: 'shortNote' in patch ? (patch.shortNote ?? null) : cur.short_note,
        note: 'note' in patch ? (patch.note ?? null) : cur.note,
      };

      const nextTags =
        'tagNames' in patch && patch.tagNames
          ? [...new Set(patch.tagNames.map((t) => t.trim().toLowerCase()).filter(Boolean))]
          : curTags;
      const nextCatName = next.categoryId
        ? ((getCategoryStmt.get(next.categoryId) as { name: string } | undefined)?.name ?? null)
        : null;

      const changedAt = new Date().toISOString();
      const revisions: Array<{ field: string; oldValue: string | null; newValue: string | null }> =
        [];
      const log = (field: string, oldV: string | null, newV: string | null) => {
        if (oldV !== newV) revisions.push({ field, oldValue: oldV, newValue: newV });
      };
      log('documentName', cur.document_name, next.documentName);
      log('type', cur.type, next.type);
      log('documentDate', cur.document_date, next.documentDate);
      log('invoiceDate', str(cur.invoice_date), str(next.invoiceDate));
      log('amount', str(cur.amount), str(next.amount));
      log('currency', str(cur.currency), str(next.currency));
      log('shortNote', str(cur.short_note), str(next.shortNote));
      log('note', str(cur.note), str(next.note));
      log('category', curCatName, nextCatName);
      log('tags', joinTagNames(curTags), joinTagNames(nextTags));

      const txn = db.transaction(() => {
        updateStmt.run(next);
        if ('tagNames' in patch && patch.tagNames) {
          deleteTagLinksStmt.run(id);
          for (const name of nextTags) {
            upsertTagStmt.run({ id: uuidv4(), name, created_at: changedAt });
            const tagRow = selectTagByNameStmt.get(name) as { id: string } | undefined;
            if (tagRow) linkTagStmt.run(id, tagRow.id);
          }
        }
        for (const rev of revisions) {
          insertRevisionStmt.run({
            id: uuidv4(),
            documentId: id,
            field: rev.field,
            oldValue: rev.oldValue,
            newValue: rev.newValue,
            changedBy,
            changedAt,
          });
        }
      });
      txn();

      const row = getStmt.get(id) as DocumentRow;
      return attachJoins([row])[0] ?? null;
    },

    getRevisions(id: string): RevisionDTO[] {
      const rows = selectRevisionsStmt.all(id) as Array<{
        id: string;
        document_id: string;
        field: string;
        old_value: string | null;
        new_value: string | null;
        changed_by: string | null;
        changed_by_name: string | null;
        changed_at: string;
      }>;
      return rows.map((r) => ({
        id: r.id,
        documentId: r.document_id,
        field: r.field,
        oldValue: r.old_value,
        newValue: r.new_value,
        changedBy: r.changed_by,
        changedByName: r.changed_by_name,
        changedAt: r.changed_at,
      }));
    },
  };
}
