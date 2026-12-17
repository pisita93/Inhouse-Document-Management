import type { NameRepairDTO } from '../../../shared/schemas.js';
import { decodeOriginalName } from '../lib/fileNames.js';
import type { DB } from './connection.js';

export interface NameRepairScan {
  scanned: number;
  repairs: NameRepairDTO[];
}

type Table = NameRepairDTO['table'];
type Column = NameRepairDTO['column'];

interface Source {
  table: Table;
  columns: readonly Column[];
  where: string;
}

// File names live in these columns. Only `file` revisions hold file names; other fields'
// values are user text and are never touched. File names are not in the search index.
const SOURCES: readonly Source[] = [
  { table: 'documents', columns: ['original_name'], where: '' },
  { table: 'document_file_versions', columns: ['original_name'], where: '' },
  {
    table: 'document_revisions',
    columns: ['old_value', 'new_value'],
    where: "WHERE field = 'file'",
  },
];

function documentIdExpr(table: Table): string {
  return table === 'documents' ? 'id' : 'document_id';
}

/** Lists every stored file name that `decodeOriginalName` would change. Writes nothing. */
export function findGarbledNames(db: DB): NameRepairScan {
  let scanned = 0;
  const repairs: NameRepairDTO[] = [];
  for (const { table, columns, where } of SOURCES) {
    const rows = db
      .prepare(
        `SELECT id, ${documentIdExpr(table)} AS documentId, ${columns.join(', ')}
         FROM ${table} ${where} ORDER BY rowid`,
      )
      .all() as Array<Record<string, string | null>>;
    for (const row of rows) {
      for (const column of columns) {
        const before = row[column];
        if (before == null) continue;
        scanned += 1;
        const after = decodeOriginalName(before);
        if (after !== before) {
          repairs.push({
            table,
            column,
            rowId: row.id as string,
            documentId: row.documentId as string,
            before,
            after,
          });
        }
      }
    }
  }
  return { scanned, repairs };
}

/** Re-scans and applies every repair in one transaction; returns what it changed. */
export function applyNameRepairs(db: DB): NameRepairScan {
  return db.transaction((): NameRepairScan => {
    const scan = findGarbledNames(db);
    for (const { table, column, rowId, after } of scan.repairs) {
      db.prepare(`UPDATE ${table} SET ${column} = ? WHERE id = ?`).run(after, rowId);
    }
    return scan;
  })();
}
