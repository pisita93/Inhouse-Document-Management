import { v4 as uuidv4 } from 'uuid';
import path from 'node:path';
import { VISIBLE_TO, visibleTo } from './visibility.js';
import type { Viewer } from '../auth/types.js';
import type { DB } from './connection.js';
import type { FileVersionDTO } from '../../../shared/schemas.js';

/** The four columns that describe one stored file. */
export interface StoredFile {
  filename: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
}

/** A file that is about to become a document's current one. */
export interface NewFile extends StoredFile {
  /** SHA-256 (hex) of the file. */
  fileHash: string;
}

export interface ArchivedVersion extends StoredFile {
  versionNo: number;
  replacedAt: string;
}

interface CurrentFileRow {
  filename: string;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  created_at: string;
}

interface VersionRow {
  version_no: number;
  filename: string;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  replaced_at: string;
}

function toArchived(r: VersionRow): ArchivedVersion {
  return {
    versionNo: r.version_no,
    filename: r.filename,
    originalName: r.original_name,
    mimeType: r.mime_type,
    sizeBytes: r.size_bytes,
    replacedAt: r.replaced_at,
  };
}

const stemOf = (filename: string): string => path.basename(filename, path.extname(filename));

/**
 * Archived file versions. The documents row always describes the current file; each
 * row in document_file_versions is a file that was replaced (version_no from 1, oldest
 * first), so the current version number is the archive count plus 1.
 */
export function createFileVersionsRepo(db: DB) {
  const currentStmt = db.prepare(
    `SELECT filename, original_name, mime_type, size_bytes, created_at FROM documents
      WHERE id = ? AND deleted_at IS NULL`,
  );
  const canSeeStmt = db.prepare(`SELECT 1 FROM documents d WHERE d.id = ? AND ${VISIBLE_TO}`);
  const countStmt = db.prepare(
    `SELECT COUNT(*) AS c FROM document_file_versions WHERE document_id = ?`,
  );
  const insertVersionStmt = db.prepare(`
    INSERT INTO document_file_versions
      (id, document_id, version_no, filename, original_name, mime_type, size_bytes, replaced_at, replaced_by)
    VALUES (@id, @documentId, @versionNo, @filename, @originalName, @mimeType, @sizeBytes, @replacedAt, @replacedBy)
  `);
  const updateFileStmt = db.prepare(`
    UPDATE documents
       SET filename = @filename, original_name = @originalName, mime_type = @mimeType,
           size_bytes = @sizeBytes, file_hash = @fileHash
     WHERE id = @id
  `);
  const insertRevisionStmt = db.prepare(`
    INSERT INTO document_revisions (id, document_id, field, old_value, new_value, changed_by, changed_at)
    VALUES (?, ?, 'file', ?, ?, ?, ?)
  `);
  const versionsStmt = db.prepare(
    `SELECT version_no, filename, original_name, mime_type, size_bytes, replaced_at
       FROM document_file_versions WHERE document_id = ? ORDER BY version_no`,
  );
  const versionStmt = db.prepare(
    `SELECT version_no, filename, original_name, mime_type, size_bytes, replaced_at
       FROM document_file_versions WHERE document_id = ? AND version_no = ?`,
  );

  const replaceTxn = db.transaction(
    (
      documentId: string,
      next: NewFile,
      replacedAt: string,
      viewer: Viewer,
    ): { versionNo: number } | null => {
      if (!canSeeStmt.get(documentId, ...visibleTo(viewer))) return null;
      const current = currentStmt.get(documentId) as CurrentFileRow | undefined;
      if (!current) return null;
      const { c } = countStmt.get(documentId) as { c: number };
      insertVersionStmt.run({
        id: uuidv4(),
        documentId,
        versionNo: c + 1,
        filename: current.filename,
        originalName: current.original_name,
        mimeType: current.mime_type,
        sizeBytes: current.size_bytes,
        replacedAt,
        replacedBy: viewer.id,
      });
      updateFileStmt.run({ id: documentId, ...next });
      insertRevisionStmt.run(
        uuidv4(),
        documentId,
        current.original_name,
        next.originalName,
        viewer.id,
        replacedAt,
      );
      return { versionNo: c + 2 };
    },
  );

  return {
    /** Archives the current file and makes `next` current. Null if the viewer has no such document. */
    replaceFile(
      documentId: string,
      next: NewFile,
      replacedAt: string,
      viewer: Viewer,
    ): { versionNo: number } | null {
      return replaceTxn(documentId, next, replacedAt, viewer);
    },

    /** Every version, newest first, including the current one. */
    listVersions(documentId: string): FileVersionDTO[] {
      const current = currentStmt.get(documentId) as CurrentFileRow | undefined;
      if (!current) return [];
      const archived = (versionsStmt.all(documentId) as VersionRow[]).map(toArchived);
      // Version k was uploaded when k-1 was replaced; version 1 when the document was created.
      const uploadedAt = (index: number): string =>
        index === 0 ? current.created_at : archived[index - 1]!.replacedAt;
      const old: FileVersionDTO[] = archived.map((v, i) => ({
        versionNo: v.versionNo,
        originalName: v.originalName,
        mimeType: v.mimeType,
        sizeBytes: v.sizeBytes,
        uploadedAt: uploadedAt(i),
        isCurrent: false,
      }));
      const latest: FileVersionDTO = {
        versionNo: archived.length + 1,
        originalName: current.original_name,
        mimeType: current.mime_type,
        sizeBytes: current.size_bytes,
        uploadedAt: uploadedAt(archived.length),
        isCurrent: true,
      };
      return [latest, ...old.reverse()];
    },

    /** An archived (replaced) version, or null. The current version is not archived. */
    getVersion(documentId: string, versionNo: number): ArchivedVersion | null {
      const row = versionStmt.get(documentId, versionNo) as VersionRow | undefined;
      return row ? toArchived(row) : null;
    },

    archivedFilenames(documentId: string): string[] {
      return (versionsStmt.all(documentId) as VersionRow[]).map((r) => r.filename);
    },

    /** Stems of every stored file: current files plus archived versions, those of
     * documents in the recycle bin included. */
    allFileStems(): string[] {
      const rows = db
        .prepare(
          `SELECT filename FROM documents UNION ALL SELECT filename FROM document_file_versions`,
        )
        .all() as Array<{ filename: string }>;
      return rows.map((r) => stemOf(r.filename));
    },
  };
}

export type FileVersionsRepo = ReturnType<typeof createFileVersionsRepo>;
