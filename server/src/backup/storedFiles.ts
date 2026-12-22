import Database from 'better-sqlite3';
import { splitFilename } from '../storage/fileStore.js';

export interface StoredFileRef {
  stem: string;
  ext: string;
  /** The document's created_at, which decides the YYYY/MM folder. */
  createdAt: string;
  sizeBytes: number;
}

/** Every file a database copy refers to: current files plus archived versions. */
export function listStoredFiles(dbFile: string): StoredFileRef[] {
  const db = new Database(dbFile, { readonly: true, fileMustExist: true });
  try {
    const rows = db
      .prepare(
        `SELECT filename, size_bytes AS sizeBytes, created_at AS createdAt FROM documents
         UNION ALL
         SELECT v.filename, v.size_bytes, d.created_at
           FROM document_file_versions v JOIN documents d ON d.id = v.document_id`,
      )
      .all() as Array<{ filename: string; sizeBytes: number; createdAt: string }>;
    return rows.map(({ filename, ...rest }) => ({ ...splitFilename(filename), ...rest }));
  } finally {
    db.close();
  }
}
