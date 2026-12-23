import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase, type DB } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrations.js';
import { createDocumentsRepo, type DocumentRowInput } from '../src/db/documentsRepo.js';
import { findGarbledNames, applyNameRepairs } from '../src/db/fileNameRepair.js';

const garble = (s: string): string => Buffer.from(s, 'utf8').toString('latin1');

const DOC_A = '11111111-1111-4111-8111-111111111111';
const DOC_B = '22222222-2222-4222-8222-222222222222';
const T0 = '2026-01-20T10:00:00.000Z';
const THAI = 'ใบเสนอราคา.pdf';

const doc = (id: string, originalName: string): DocumentRowInput => ({
  id,
  documentName: 'Scan',
  type: 'contract',
  documentDate: '2026-01-20',
  invoiceDate: null,
  amount: null,
  currency: null,
  shortNote: null,
  note: null,
  filename: `${id}.pdf`,
  originalName,
  mimeType: 'application/pdf',
  sizeBytes: 100,
  fileHash: 'not-read',
  createdAt: T0,
});

describe('fileNameRepair', () => {
  let tmp: string;
  let db: DB;
  let docs: ReturnType<typeof createDocumentsRepo>;

  const addDoc = (id: string, originalName: string): void => {
    docs.insertWithRelations({ dto: doc(id, originalName), categoryId: null, tagNames: [] });
  };
  const addVersion = (id: string, documentId: string, originalName: string): void => {
    db.prepare(
      `INSERT INTO document_file_versions
         (id, document_id, version_no, filename, original_name, mime_type, size_bytes, replaced_at)
       VALUES (?, ?, 1, ?, ?, 'application/pdf', 1, ?)`,
    ).run(id, documentId, `${id}.pdf`, originalName, T0);
  };
  const addRevision = (
    id: string,
    documentId: string,
    field: string,
    oldValue: string | null,
    newValue: string | null,
  ): void => {
    db.prepare(
      `INSERT INTO document_revisions (id, document_id, field, old_value, new_value, changed_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(id, documentId, field, oldValue, newValue, T0);
  };
  const docName = (id: string): string =>
    (db.prepare('SELECT original_name AS n FROM documents WHERE id = ?').get(id) as { n: string })
      .n;

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'name-repair-'));
    db = openDatabase(path.join(tmp, 'test.db'));
    runMigrations(db);
    docs = createDocumentsRepo(db);
  });
  afterEach(() => {
    db.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('finds a garbled document name and leaves the database unchanged', () => {
    addDoc(DOC_A, garble(THAI));

    const { scanned, repairs } = findGarbledNames(db);

    expect(scanned).toBe(1);
    expect(repairs).toEqual([
      {
        table: 'documents',
        column: 'original_name',
        rowId: DOC_A,
        documentId: DOC_A,
        before: garble(THAI),
        after: THAI,
      },
    ]);
    expect(docName(DOC_A)).toBe(garble(THAI));
  });

  it('leaves a genuine Latin-1 name alone', () => {
    addDoc(DOC_A, 'café.pdf');
    expect(findGarbledNames(db).repairs).toEqual([]);
  });

  it('leaves a correct Thai name alone', () => {
    addDoc(DOC_A, THAI);
    expect(findGarbledNames(db).repairs).toEqual([]);
  });

  it('repairs a 4-byte character', () => {
    addDoc(DOC_A, garble('📄 scan.pdf'));
    expect(findGarbledNames(db).repairs.map((r) => r.after)).toEqual(['📄 scan.pdf']);
  });

  it('repairs archived version names', () => {
    addDoc(DOC_A, 'new.pdf');
    addVersion('v1', DOC_A, garble(THAI));

    expect(findGarbledNames(db).repairs).toEqual([
      {
        table: 'document_file_versions',
        column: 'original_name',
        rowId: 'v1',
        documentId: DOC_A,
        before: garble(THAI),
        after: THAI,
      },
    ]);
  });

  it('repairs only the garbled side of a file revision', () => {
    addDoc(DOC_A, 'new.pdf');
    addRevision('r1', DOC_A, 'file', garble(THAI), 'new.pdf');

    expect(findGarbledNames(db).repairs).toEqual([
      {
        table: 'document_revisions',
        column: 'old_value',
        rowId: 'r1',
        documentId: DOC_A,
        before: garble(THAI),
        after: THAI,
      },
    ]);
  });

  it('ignores revisions of other fields', () => {
    addDoc(DOC_A, 'a.pdf');
    addRevision('r1', DOC_A, 'name', garble('ทดสอบ'), 'x');
    addRevision('r2', DOC_A, 'note', null, garble('ทดสอบ'));

    expect(findGarbledNames(db).repairs).toEqual([]);
  });

  it('apply updates every listed value and a second apply finds nothing', () => {
    addDoc(DOC_A, garble(THAI));
    addDoc(DOC_B, 'plain.pdf');
    addVersion('v1', DOC_B, garble('📄.pdf'));
    addRevision('r1', DOC_B, 'file', garble('📄.pdf'), 'plain.pdf');

    const first = applyNameRepairs(db);

    expect(first.repairs).toHaveLength(3);
    expect(docName(DOC_A)).toBe(THAI);
    expect(
      db.prepare("SELECT original_name AS n FROM document_file_versions WHERE id = 'v1'").get(),
    ).toEqual({ n: '📄.pdf' });
    expect(
      db.prepare("SELECT old_value, new_value FROM document_revisions WHERE id = 'r1'").get(),
    ).toEqual({ old_value: '📄.pdf', new_value: 'plain.pdf' });
    expect(applyNameRepairs(db).repairs).toEqual([]);
  });

  it('apply rolls back if a later update fails', () => {
    addDoc(DOC_A, garble(THAI));
    addRevision('r1', DOC_A, 'file', garble(THAI), 'x.pdf');
    db.exec(
      `CREATE TRIGGER fail_revision_update BEFORE UPDATE ON document_revisions
       BEGIN SELECT RAISE(ABORT, 'x'); END`,
    );

    expect(() => applyNameRepairs(db)).toThrow('x');
    expect(docName(DOC_A)).toBe(garble(THAI));
  });
});
