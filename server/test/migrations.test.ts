import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase, type DB } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrations.js';

describe('migrations', () => {
  let tmp: string;
  let db: DB;

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mig-'));
    db = openDatabase(path.join(tmp, 'test.db'));
  });
  afterEach(() => {
    db.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  /** Brings the database to the state it had before migration `prefix` existed. */
  function runMigrationsBefore(prefix: string): void {
    const partialDir = path.join(tmp, `migrations-before-${prefix}`);
    fs.mkdirSync(partialDir);
    const allDir = path.resolve(process.cwd(), 'migrations');
    for (const f of fs.readdirSync(allDir).filter((name) => name < prefix)) {
      fs.copyFileSync(path.join(allDir, f), path.join(partialDir, f));
    }
    runMigrations(db, partialDir);
  }

  it('fresh DB has documents table with FK on type + both date indexes', () => {
    runMigrations(db);

    const cols = db.prepare(`PRAGMA table_info(documents)`).all() as Array<{
      name: string;
      notnull: number;
    }>;
    const colNames = cols.map((c) => c.name);
    expect(colNames).toEqual(
      expect.arrayContaining([
        'id',
        'document_name',
        'type',
        'document_date',
        'invoice_date',
        'amount',
        'currency',
        'note',
        'filename',
        'original_name',
        'mime_type',
        'size_bytes',
        'created_at',
      ]),
    );

    const docDate = cols.find((c) => c.name === 'document_date');
    const invDate = cols.find((c) => c.name === 'invoice_date');
    expect(docDate?.notnull).toBe(1);
    expect(invDate?.notnull).toBe(0);

    const indexes = db
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'documents'`)
      .all() as Array<{ name: string }>;
    const indexNames = indexes.map((i) => i.name);
    expect(indexNames).toEqual(
      expect.arrayContaining([
        'idx_documents_document_date',
        'idx_documents_invoice_date',
        'idx_documents_type',
        'idx_documents_created_at',
      ]),
    );

    expect(() =>
      db
        .prepare(
          `INSERT INTO documents (
             id, document_name, type, document_date, invoice_date, amount, currency,
             filename, original_name, mime_type, size_bytes, created_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(
          '11111111-1111-4111-8111-111111111111',
          'X',
          'bogus_type',
          '2026-01-01',
          null,
          null,
          null,
          'x.pdf',
          'x.pdf',
          'application/pdf',
          1,
          '2026-01-01T00:00:00.000Z',
        ),
    ).toThrow(/FOREIGN KEY constraint failed/);
  });

  it('migrating populated receipts → documents backfills document_date from created_at', () => {
    db.exec(`
      CREATE TABLE receipts (
        id TEXT PRIMARY KEY, document_name TEXT, type TEXT, invoice_date TEXT,
        amount INTEGER, currency TEXT, note TEXT, filename TEXT, original_name TEXT,
        mime_type TEXT, size_bytes INTEGER, created_at TEXT);
      INSERT INTO receipts VALUES (
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'AWS Jan', 'invoice', '2026-01-15',
        12500, 'THB', null, 'a.pdf', 'aws.pdf', 'application/pdf', 1024,
        '2026-01-20T10:00:00.000Z');
    `);

    runMigrations(db);

    const row = db
      .prepare(`SELECT document_date, invoice_date FROM documents WHERE id = ?`)
      .get('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') as {
      document_date: string;
      invoice_date: string;
    };
    expect(row.document_date).toBe('2026-01-20');
    expect(row.invoice_date).toBe('2026-01-15');
  });

  it('reconciles ledger when schema drift leaves a non-idempotent migration unrecorded', () => {
    runMigrations(db);
    db.prepare(`DELETE FROM _migrations WHERE filename = '003_short_note.sql'`).run();

    expect(() => runMigrations(db)).not.toThrow();

    const ledger = db.prepare(`SELECT filename FROM _migrations`).all() as Array<{
      filename: string;
    }>;
    expect(ledger.map((r) => r.filename)).toContain('003_short_note.sql');
  });

  it('is idempotent: running twice produces no duplicate FTS rows', () => {
    runMigrations(db);
    db.prepare(
      `INSERT INTO documents (
         id, document_name, type, document_date, invoice_date, amount, currency, note,
         filename, original_name, mime_type, size_bytes, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      'Doc',
      'contract',
      '2026-02-01',
      null,
      null,
      null,
      null,
      'b.pdf',
      'b.pdf',
      'application/pdf',
      1,
      '2026-02-01T00:00:00.000Z',
    );

    runMigrations(db);

    const docs = (db.prepare(`SELECT COUNT(*) AS c FROM documents`).get() as { c: number }).c;
    const fts = (db.prepare(`SELECT COUNT(*) AS c FROM documents_fts`).get() as { c: number }).c;
    expect(fts).toBe(docs);
  });

  describe('migration 004', () => {
    it('creates document_types, categories, tags, document_tags and rebuilds documents without CHECK', () => {
      runMigrations(db);

      const tables = db
        .prepare(`SELECT name FROM sqlite_master WHERE type='table' ORDER BY name`)
        .all()
        .map((r) => (r as { name: string }).name);
      expect(tables).toEqual(
        expect.arrayContaining([
          '_migrations',
          'categories',
          'document_tags',
          'document_types',
          'documents',
          'tags',
        ]),
      );

      const typeCount = (
        db.prepare(`SELECT COUNT(*) AS c FROM document_types`).get() as { c: number }
      ).c;
      expect(typeCount).toBe(10);

      const flags = db
        .prepare(`SELECT id, requires_financial FROM document_types ORDER BY id`)
        .all() as Array<{ id: string; requires_financial: number }>;
      expect(flags.find((r) => r.id === 'invoice')?.requires_financial).toBe(1);
      expect(flags.find((r) => r.id === 'receipt')?.requires_financial).toBe(1);
      expect(flags.find((r) => r.id === 'other')?.requires_financial).toBe(0);

      const cols = db.prepare(`PRAGMA table_info(documents)`).all() as Array<{
        name: string;
        notnull: number;
      }>;
      expect(cols.find((c) => c.name === 'category_id')).toBeTruthy();
      const fks = db.prepare(`PRAGMA foreign_key_list(documents)`).all() as Array<{
        table: string;
        from: string;
        to: string;
      }>;
      expect(fks.some((f) => f.table === 'document_types' && f.from === 'type')).toBe(true);
      expect(fks.some((f) => f.table === 'categories' && f.from === 'category_id')).toBe(true);

      const ftsCols = db
        .prepare(`SELECT name FROM pragma_table_info('documents_fts')`)
        .all() as Array<{ name: string }>;
      expect(ftsCols.map((c) => c.name)).toEqual(
        expect.arrayContaining([
          'document_name',
          'note',
          'short_note',
          'tag_names',
          'category_name',
        ]),
      );
    });

    it('accepts a row of every seeded type under the new schema', () => {
      runMigrations(db);
      const insert = db.prepare(`
        INSERT INTO documents (id, document_name, type, category_id, document_date,
          invoice_date, amount, currency, note, short_note, filename, original_name,
          mime_type, size_bytes, created_at)
        VALUES (?, ?, ?, NULL, '2026-05-21', NULL, NULL, NULL, NULL, NULL,
          'f.pdf', 'f.pdf', 'application/pdf', 1, datetime('now'))
      `);
      const types = [
        'invoice',
        'receipt',
        'quotation',
        'contract',
        'policy',
        'hr_document',
        'meeting_minutes',
        'report',
        'certificate',
        'other',
      ];
      types.forEach((t, i) => {
        insert.run(`doc-${i}`, `name-${t}`, t);
      });

      const count = (db.prepare(`SELECT COUNT(*) AS c FROM documents`).get() as { c: number }).c;
      expect(count).toBe(10);

      const ftsCount = (
        db.prepare(`SELECT COUNT(*) AS c FROM documents_fts`).get() as { c: number }
      ).c;
      expect(ftsCount).toBe(10);
    });

    it('is idempotent — re-running 004 is a no-op for document_types', () => {
      runMigrations(db);
      const before = (db.prepare(`SELECT COUNT(*) AS c FROM document_types`).get() as { c: number })
        .c;
      runMigrations(db);
      const after = (db.prepare(`SELECT COUNT(*) AS c FROM document_types`).get() as { c: number })
        .c;
      expect(after).toBe(before);
    });
  });

  describe('migration 006', () => {
    const DOC_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

    function insertDocument(): void {
      db.prepare(
        `INSERT INTO documents (id, document_name, type, document_date, filename, original_name,
           mime_type, size_bytes, created_at)
         VALUES (?, 'Doc', 'contract', '2026-01-01', ?, 'a.pdf', 'application/pdf', 10,
           '2026-01-01T00:00:00.000Z')`,
      ).run(DOC_ID, `${DOC_ID}.pdf`);
    }

    function insertVersion(id: string, versionNo: number): void {
      db.prepare(
        `INSERT INTO document_file_versions (id, document_id, version_no, filename, original_name,
           mime_type, size_bytes, replaced_at)
         VALUES (?, ?, ?, 'x.pdf', 'x.pdf', 'application/pdf', 1, '2026-02-01T00:00:00.000Z')`,
      ).run(id, DOC_ID, versionNo);
    }

    it('006 creates document_file_versions with a unique (document_id, version_no)', () => {
      runMigrations(db);
      insertDocument();
      insertVersion('v-1', 1);
      expect(() => insertVersion('v-2', 1)).toThrow(/UNIQUE constraint failed/);
    });

    it('006 applies to a database that already has documents and leaves them untouched', () => {
      runMigrationsBefore('006');
      insertDocument();
      const before = db.prepare('SELECT * FROM documents WHERE id = ?').get(DOC_ID);

      runMigrations(db);

      expect(db.prepare('SELECT * FROM documents WHERE id = ?').get(DOC_ID)).toEqual({
        ...(before as object),
        deleted_at: null,
        deleted_by: null,
        file_hash: null,
      });
      const versions = db.prepare('SELECT COUNT(*) AS c FROM document_file_versions').get() as {
        c: number;
      };
      expect(versions.c).toBe(0);
    });

    it('deleting a document cascades to its archived versions', () => {
      runMigrations(db);
      insertDocument();
      insertVersion('v-1', 1);
      db.prepare('DELETE FROM documents WHERE id = ?').run(DOC_ID);
      const left = db.prepare('SELECT COUNT(*) AS c FROM document_file_versions').get() as {
        c: number;
      };
      expect(left.c).toBe(0);
    });
  });

  it('011 makes everyone who has an account an admin, and new accounts members', () => {
    runMigrationsBefore('011');
    const insert = db.prepare(
      `INSERT INTO users (id, username, password_hash, created_at) VALUES (?, ?, 'h', '2026-12-17')`,
    );
    insert.run('u-1', 'amy');
    runMigrations(db);
    insert.run('u-2', 'zed');
    expect(db.prepare('SELECT username, role FROM users ORDER BY username').all()).toEqual([
      { username: 'amy', role: 'admin' },
      { username: 'zed', role: 'member' },
    ]);
  });

  describe('migration 009', () => {
    const DOC_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
    const EARLY_MORNING = '2026-12-21T23:30:00.000Z'; // 06:30 on the 22nd in Thailand

    interface DocumentRow {
      document_date: string;
      [column: string]: unknown;
    }

    function readDocument(): DocumentRow {
      return db.prepare('SELECT * FROM documents WHERE id = ?').get(DOC_ID) as DocumentRow;
    }

    function insertDocument(
      createdAt: string,
      documentDate: string,
      deletedAt: string | null = null,
    ): void {
      db.prepare(
        `INSERT INTO documents (id, document_name, type, document_date, invoice_date, note, filename,
           original_name, mime_type, size_bytes, created_at, deleted_at)
         VALUES (?, 'Doc', 'contract', ?, '2026-12-21', 'a note', ?, 'a.pdf', 'application/pdf', 10,
           ?, ?)`,
      ).run(DOC_ID, documentDate, `${DOC_ID}.pdf`, createdAt, deletedAt);
    }

    function insertRevision(field: string): void {
      db.prepare(
        `INSERT INTO document_revisions (id, document_id, field, old_value, new_value, changed_at)
         VALUES ('r-1', ?, ?, 'old', 'new', '2026-12-22T03:00:00.000Z')`,
      ).run(DOC_ID, field);
    }

    /** Runs the rest of the migrations, and checks that at most the document date changed. */
    function migrateAndReadDate(): string {
      const before = readDocument();
      runMigrations(db);
      const after = readDocument();
      // file_hash comes with migration 010.
      expect(after).toEqual({ ...before, document_date: after.document_date, file_hash: null });
      return after.document_date;
    }

    beforeEach(() => runMigrationsBefore('009'));

    it.each([
      ['uploaded before 07:00', EARLY_MORNING, '2026-12-21', '2026-12-22'],
      ['uploaded at midnight on New Year', '2026-12-31T17:00:00.000Z', '2026-12-31', '2027-01-01'],
    ])('009 corrects the date of a document %s', (_name, createdAt, before, after) => {
      insertDocument(createdAt, before);
      expect(migrateAndReadDate()).toBe(after);
    });

    it.each([
      ['uploaded just before midnight', '2026-12-21T16:59:59.999Z', '2026-12-21'],
      ['that is already right', EARLY_MORNING, '2026-12-22'],
      ['typed by a user', EARLY_MORNING, '2026-05-01'],
    ])('009 leaves a date alone %s', (_name, createdAt, date) => {
      insertDocument(createdAt, date);
      expect(migrateAndReadDate()).toBe(date);
    });

    it('009 leaves a date alone that a user changed', () => {
      insertDocument(EARLY_MORNING, '2026-12-21');
      insertRevision('documentDate');
      expect(migrateAndReadDate()).toBe('2026-12-21');
    });

    it('009 corrects the date when only another field was changed', () => {
      insertDocument(EARLY_MORNING, '2026-12-21');
      insertRevision('documentName');
      expect(migrateAndReadDate()).toBe('2026-12-22');
    });

    it('009 corrects the date of a document with archived versions, and keeps those', () => {
      insertDocument(EARLY_MORNING, '2026-12-21');
      db.prepare(
        `INSERT INTO document_file_versions (id, document_id, version_no, filename, original_name,
           mime_type, size_bytes, replaced_at)
         VALUES ('v-1', ?, 1, 'x.pdf', 'x.pdf', 'application/pdf', 1, '2026-12-22T04:00:00.000Z')`,
      ).run(DOC_ID);
      const readVersions = () => db.prepare('SELECT * FROM document_file_versions').all();
      const before = readVersions();
      expect(migrateAndReadDate()).toBe('2026-12-22');
      expect(readVersions()).toEqual(before);
    });

    it('009 corrects the date of a document in the recycle bin', () => {
      insertDocument(EARLY_MORNING, '2026-12-21', '2026-12-22T04:00:00.000Z');
      expect(migrateAndReadDate()).toBe('2026-12-22');
    });
  });
});
