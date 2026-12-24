import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase, type DB } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrations.js';
import { createDocumentsRepo, type DocumentRowInput } from '../src/db/documentsRepo.js';
import { createFileVersionsRepo, type NewFile } from '../src/db/fileVersionsRepo.js';

const ADMIN = { id: 'an-admin', isAdmin: true };

const DOC_ID = '11111111-1111-4111-8111-111111111111';
const T0 = '2026-01-20T10:00:00.000Z';
const T1 = '2026-02-01T09:00:00.000Z';
const T2 = '2026-03-05T12:30:00.000Z';

const baseDoc: DocumentRowInput = {
  id: DOC_ID,
  documentName: 'Scan',
  type: 'contract',
  documentDate: '2026-01-20',
  invoiceDate: null,
  amount: null,
  currency: null,
  shortNote: null,
  note: null,
  filename: `${DOC_ID}.jpg`,
  originalName: 'a.jpg',
  mimeType: 'image/jpeg',
  sizeBytes: 100,
  fileHash: 'hash-of-a',
  createdAt: T0,
};

const pdf = (stem: string, originalName = 'a.pdf'): NewFile => ({
  filename: `${stem}.pdf`,
  originalName,
  mimeType: 'application/pdf',
  sizeBytes: 9,
  fileHash: `hash-of-${stem}`,
});

describe('fileVersionsRepo', () => {
  let tmp: string;
  let db: DB;
  let docs: ReturnType<typeof createDocumentsRepo>;
  let versions: ReturnType<typeof createFileVersionsRepo>;

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'versions-'));
    db = openDatabase(path.join(tmp, 'test.db'));
    runMigrations(db);
    docs = createDocumentsRepo(db);
    versions = createFileVersionsRepo(db);
    docs.insertWithRelations({ dto: baseDoc, categoryId: null, tagNames: [] });
  });
  afterEach(() => {
    db.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('replaceFile archives the current file, updates the document and records a file revision', () => {
    expect(versions.replaceFile(DOC_ID, pdf('n1'), T1, ADMIN)).toEqual({ versionNo: 2 });

    const doc = docs.getById(DOC_ID, ADMIN);
    expect(doc).toMatchObject({
      filename: 'n1.pdf',
      originalName: 'a.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 9,
    });
    expect(versions.getVersion(DOC_ID, 1)).toEqual({
      versionNo: 1,
      filename: `${DOC_ID}.jpg`,
      originalName: 'a.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 100,
      replacedAt: T1,
    });
    expect(docs.getRevisions(DOC_ID)[0]).toMatchObject({
      field: 'file',
      oldValue: 'a.jpg',
      newValue: 'a.pdf',
      changedAt: T1,
      changedBy: ADMIN.id,
    });
  });

  it('replaceFile numbers versions v1 → v2 → v3', () => {
    expect(versions.replaceFile(DOC_ID, pdf('n1'), T1, ADMIN)).toEqual({ versionNo: 2 });
    expect(versions.replaceFile(DOC_ID, pdf('n2'), T2, ADMIN)).toEqual({ versionNo: 3 });
    expect(versions.getVersion(DOC_ID, 2)?.filename).toBe('n1.pdf');
  });

  it('replaceFile with the same original name still archives and records a revision', () => {
    versions.replaceFile(DOC_ID, { ...pdf('n1'), originalName: 'a.jpg' }, T1, ADMIN);
    expect(versions.getVersion(DOC_ID, 1)?.originalName).toBe('a.jpg');
    expect(docs.getRevisions(DOC_ID)).toHaveLength(1);
    expect(docs.getRevisions(DOC_ID)[0]).toMatchObject({ oldValue: 'a.jpg', newValue: 'a.jpg' });
  });

  it('replaceFile returns null for an unknown document and writes nothing', () => {
    const unknown = '99999999-9999-4999-8999-999999999999';
    expect(versions.replaceFile(unknown, pdf('n1'), T1, ADMIN)).toBeNull();
    const count = db.prepare('SELECT COUNT(*) AS c FROM document_file_versions').get() as {
      c: number;
    };
    expect(count.c).toBe(0);
  });

  it('replaceFile rolls back every step when the last one fails', () => {
    // The revision insert is the last step; with its table gone it throws after the
    // archive insert and the documents update have already run inside the transaction.
    db.exec('DROP TABLE document_revisions');
    expect(() => versions.replaceFile(DOC_ID, pdf('n1'), T1, ADMIN)).toThrow(/document_revisions/);

    expect(docs.getById(DOC_ID, ADMIN)?.filename).toBe(`${DOC_ID}.jpg`);
    const archived = db.prepare('SELECT COUNT(*) AS c FROM document_file_versions').get() as {
      c: number;
    };
    expect(archived.c).toBe(0);
  });

  it('listVersions returns newest first with isCurrent and derived uploadedAt', () => {
    versions.replaceFile(DOC_ID, pdf('n1', 'b.pdf'), T1, ADMIN);
    versions.replaceFile(DOC_ID, pdf('n2', 'c.pdf'), T2, ADMIN);

    expect(versions.listVersions(DOC_ID)).toEqual([
      {
        versionNo: 3,
        originalName: 'c.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 9,
        uploadedAt: T2,
        isCurrent: true,
      },
      {
        versionNo: 2,
        originalName: 'b.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 9,
        uploadedAt: T1,
        isCurrent: false,
      },
      {
        versionNo: 1,
        originalName: 'a.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 100,
        uploadedAt: T0,
        isCurrent: false,
      },
    ]);
  });

  it('listVersions of a never-replaced document is one current version', () => {
    expect(versions.listVersions(DOC_ID)).toEqual([
      {
        versionNo: 1,
        originalName: 'a.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 100,
        uploadedAt: T0,
        isCurrent: true,
      },
    ]);
  });

  it('listVersions of an unknown document is empty', () => {
    expect(versions.listVersions('99999999-9999-4999-8999-999999999999')).toEqual([]);
  });

  it('allFileStems includes archived stems', () => {
    versions.replaceFile(DOC_ID, pdf('n1'), T1, ADMIN);
    expect(versions.allFileStems().sort()).toEqual([DOC_ID, 'n1'].sort());
  });

  it('archivedFilenames lists only archive rows', () => {
    versions.replaceFile(DOC_ID, pdf('n1'), T1, ADMIN);
    versions.replaceFile(DOC_ID, pdf('n2'), T2, ADMIN);
    expect(versions.archivedFilenames(DOC_ID)).toEqual([`${DOC_ID}.jpg`, 'n1.pdf']);
  });
});
