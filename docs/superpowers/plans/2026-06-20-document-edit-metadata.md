# Edit Document Metadata + Change History Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let users edit a document's metadata after upload on the Document Detail page, recording an append-only per-field change history.

**Architecture:** A new `document_revisions` table (migration 005) stores one row per changed field per save. The server computes the diff: `PATCH /api/documents/:id` merges the patch onto the current row, validates type/category/financial rules on the merged values, then writes the document update, tag/category relinking, and revision rows in one transaction. The existing `documents_au` FTS trigger keeps search in sync automatically. `GET /api/documents/:id/revisions` returns the timeline. The client adds an edit mode and a history panel to the existing Document Detail page.

**Tech Stack:** TypeScript, Express, better-sqlite3, Zod, React, Vitest, Supertest, Playwright.

## Global Constraints

- `npm test`, `npm run typecheck`, and `npm run format:check` must pass before each commit.
- TypeScript: no `any`; explicit types on exported functions; immutable updates (spread, no in-place mutation).
- ESM imports use `.js` extensions on relative paths (e.g. `'./api.js'`).
- Functions < 50 lines; files focused; named constants instead of magic numbers.
- Conventional-commit messages (`feat:`, `test:`, `refactor:`, `docs:`).
- Commit after every green test cycle.
- **No existing DB columns are renamed or dropped** (respects the Phase 2 schema gate).
- POST `/api/documents` behavior must remain unchanged (the validation extraction is byte-for-byte equivalent for the create path).

---

## File Structure

**Migration**

- Create: `migrations/005_document_revisions.sql` — the revisions table + index.

**Shared**

- Modify: `shared/schemas.ts` — `DocumentUpdateSchema`, `DocumentUpdate`, `RevisionDTOSchema`, `RevisionDTO`.

**Server**

- Modify: `server/src/db/documentsRepo.ts` — `update(id, patch)`, `getRevisions(id)`, plus the prepared statements they need.
- Modify: `server/src/routes/documents.ts` — extract `loadValidType` / `assertValidCategory`; add `PATCH /:id` and `GET /:id/revisions`.
- Test: `server/test/revisions.test.ts` (migration + repo), `server/test/update.test.ts` (route).

**Client**

- Modify: `client/src/api.ts` — `api.update`, `api.revisions`.
- Modify: `client/src/pages/DocumentDetailPage.tsx` — edit mode + history panel.
- Test: `client/src/api.test.ts`, `client/src/pages/DocumentDetailPage.test.tsx`.

**e2e / docs**

- Create: `e2e/edit.spec.ts`.
- Modify: `docs/ROADMAP.md` — move "Edit document metadata" to Shipped.

---

## Task 1: Migration — `document_revisions` table

**Files:**

- Create: `migrations/005_document_revisions.sql`
- Test: `server/test/revisions.test.ts`

**Interfaces:**

- Produces: a `document_revisions` table with columns `id, document_id, field, old_value, new_value, changed_by, changed_at`.

- [ ] **Step 1: Write the failing test**

Create `server/test/revisions.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { makeTestEnv } from './helpers.js';

describe('document_revisions migration', () => {
  it('creates the table with the expected columns', () => {
    const env = makeTestEnv();
    try {
      const cols = (
        env.db.prepare(`PRAGMA table_info(document_revisions)`).all() as Array<{ name: string }>
      ).map((c) => c.name);
      expect(cols).toEqual([
        'id',
        'document_id',
        'field',
        'old_value',
        'new_value',
        'changed_by',
        'changed_at',
      ]);
    } finally {
      env.cleanup();
    }
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run server/test/revisions.test.ts`
Expected: FAIL (no such table: `document_revisions`).

- [ ] **Step 3: Write the migration**

Create `migrations/005_document_revisions.sql`:

```sql
-- Phase 3: append-only per-field metadata change history.

CREATE TABLE document_revisions (
  id           TEXT PRIMARY KEY,
  document_id  TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  field        TEXT NOT NULL,
  old_value    TEXT,
  new_value    TEXT,
  changed_by   TEXT,
  changed_at   TEXT NOT NULL
);

CREATE INDEX idx_doc_revisions_doc ON document_revisions(document_id, changed_at);
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run server/test/revisions.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add migrations/005_document_revisions.sql server/test/revisions.test.ts
git commit -m "feat: migration 005 — document_revisions change-history table"
```

---

## Task 2: Shared schemas — `DocumentUpdateSchema` + `RevisionDTO`

**Files:**

- Modify: `shared/schemas.ts` (after `DocumentCreateSchema`, ~line 45; and near `DocumentDTOSchema`)
- Test: `shared/schemas.test.ts` is not required for this task; types are exercised by Tasks 3–5.

**Interfaces:**

- Produces:
  - `DocumentUpdate` — all fields optional; nullable (clearable) fields: `categoryId, invoiceDate, amount, currency, shortNote, note`.
  - `RevisionDTO = { id: string; documentId: string; field: string; oldValue: string | null; newValue: string | null; changedBy: string | null; changedAt: string }`.

- [ ] **Step 1: Write the failing test**

Add to `shared/schemas.test.ts` (the existing schema test file):

```ts
import { DocumentUpdateSchema } from './schemas.js';

describe('DocumentUpdateSchema', () => {
  it('accepts a partial patch and allows clearing nullable fields', () => {
    const parsed = DocumentUpdateSchema.parse({ documentName: 'New', amount: null, note: null });
    expect(parsed.documentName).toBe('New');
    expect(parsed.amount).toBeNull();
    expect('shortNote' in parsed).toBe(false);
  });

  it('rejects a negative amount', () => {
    expect(() => DocumentUpdateSchema.parse({ amount: -1 })).toThrow();
  });
});
```

(The existing file already imports `describe/it/expect` from vitest and other schemas — add the `DocumentUpdateSchema` name to the existing import line rather than duplicating imports.)

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run shared/schemas.test.ts`
Expected: FAIL (`DocumentUpdateSchema` is not exported).

- [ ] **Step 3: Add the schemas**

In `shared/schemas.ts`, after the `DocumentCreate` type (line 45), add:

```ts
export const DocumentUpdateSchema = z.object({
  documentName: z.string().min(1).max(200).optional(),
  type: DocumentTypeIdSchema.optional(),
  categoryId: z.string().uuid().nullish(),
  tagNames: z.array(TagNameSchema).max(20).optional(),
  documentDate: isoDate.optional(),
  invoiceDate: isoDate.nullish(),
  amount: z.number().int().nonnegative().nullish(),
  currency: z.enum(CURRENCIES).nullish(),
  shortNote: z.string().max(30).nullish(),
  note: z.string().max(2000).nullish(),
});
export type DocumentUpdate = z.infer<typeof DocumentUpdateSchema>;
```

After `DocumentDTO` (line 65), add:

```ts
export const RevisionDTOSchema = z.object({
  id: z.string(),
  documentId: z.string().uuid(),
  field: z.string(),
  oldValue: z.string().nullable(),
  newValue: z.string().nullable(),
  changedBy: z.string().nullable(),
  changedAt: z.string(),
});
export type RevisionDTO = z.infer<typeof RevisionDTOSchema>;
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run shared/schemas.test.ts`
Expected: PASS.

- [ ] **Step 5: Typecheck and commit**

Run: `npm run typecheck`
Expected: no errors.

```bash
git add shared/schemas.ts shared/schemas.test.ts
git commit -m "feat: DocumentUpdateSchema and RevisionDTO shared schemas"
```

---

## Task 3: Repo — `update()` + `getRevisions()` with per-field diff

**Files:**

- Modify: `server/src/db/documentsRepo.ts`
- Test: `server/test/revisions.test.ts` (extend)

**Interfaces:**

- Consumes: `DocumentUpdate` (Task 2), the existing `DocumentDTO`, the `document_revisions` table (Task 1).
- Produces:
  - `update(id: string, patch: DocumentUpdate): DocumentDTO | null` — returns `null` if the id is unknown; merges patch onto current; writes the document update, relinks tags, and inserts one revision row per changed field, all in one transaction.
  - `getRevisions(id: string): RevisionDTO[]` — newest-first.

- [ ] **Step 1: Write the failing tests**

Append to `server/test/revisions.test.ts`:

```ts
import type { DocumentRowInput } from '../src/db/documentsRepo.js';

function dto(id: string, name: string): DocumentRowInput {
  return {
    id,
    documentName: name,
    type: 'invoice',
    documentDate: '2026-01-01',
    invoiceDate: '2026-01-01',
    amount: 1000,
    currency: 'THB',
    shortNote: null,
    note: null,
    filename: `${id}.pdf`,
    originalName: 'x.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 10,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('documentsRepo.update', () => {
  it('updates fields, logs one revision row per changed field, and returns the DTO', () => {
    const env = makeTestEnv();
    try {
      env.repo.insertWithRelations({ dto: dto('id1', 'Old'), categoryId: null, tagNames: ['a'] });

      const updated = env.repo.update('id1', { documentName: 'New', amount: 2000 });
      expect(updated?.documentName).toBe('New');
      expect(updated?.amount).toBe(2000);

      const revs = env.repo.getRevisions('id1');
      const byField = new Map(revs.map((r) => [r.field, r]));
      expect(byField.get('documentName')?.oldValue).toBe('Old');
      expect(byField.get('documentName')?.newValue).toBe('New');
      expect(byField.get('amount')?.oldValue).toBe('1000');
      expect(byField.get('amount')?.newValue).toBe('2000');
      expect(revs.length).toBe(2);
    } finally {
      env.cleanup();
    }
  });

  it('logs tag changes as a single tags field and category by name', () => {
    const env = makeTestEnv();
    try {
      const cat = env.categoriesRepo.create({ name: 'Finance', sortOrder: 0 });
      env.repo.insertWithRelations({ dto: dto('id1', 'Doc'), categoryId: null, tagNames: ['a'] });

      env.repo.update('id1', { tagNames: ['a', 'b'], categoryId: cat.id });

      const revs = env.repo.getRevisions('id1');
      const byField = new Map(revs.map((r) => [r.field, r]));
      expect(byField.get('tags')?.oldValue).toBe('a');
      expect(byField.get('tags')?.newValue).toBe('a, b');
      expect(byField.get('category')?.oldValue).toBeNull();
      expect(byField.get('category')?.newValue).toBe('Finance');
    } finally {
      env.cleanup();
    }
  });

  it('writes no revision rows for a no-op save and returns the DTO', () => {
    const env = makeTestEnv();
    try {
      env.repo.insertWithRelations({ dto: dto('id1', 'Doc'), categoryId: null, tagNames: [] });
      const updated = env.repo.update('id1', { documentName: 'Doc' });
      expect(updated?.documentName).toBe('Doc');
      expect(env.repo.getRevisions('id1').length).toBe(0);
    } finally {
      env.cleanup();
    }
  });

  it('returns null for an unknown id', () => {
    const env = makeTestEnv();
    try {
      expect(env.repo.update('nope', { documentName: 'X' })).toBeNull();
    } finally {
      env.cleanup();
    }
  });

  it('cascade-deletes revisions when the document is deleted', () => {
    const env = makeTestEnv();
    try {
      env.repo.insertWithRelations({ dto: dto('id1', 'Old'), categoryId: null, tagNames: [] });
      env.repo.update('id1', { documentName: 'New' });
      env.repo.delete('id1');
      expect(env.repo.getRevisions('id1').length).toBe(0);
    } finally {
      env.cleanup();
    }
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run server/test/revisions.test.ts`
Expected: FAIL (`repo.update` / `repo.getRevisions` are not functions).

- [ ] **Step 3: Add prepared statements and the revision DTO import**

In `server/src/db/documentsRepo.ts`, add `RevisionDTO` to the type import on line 3:

```ts
import type { DocumentDTO, Currency, ListQuery, RevisionDTO } from '../../../shared/schemas.js';
```

Inside `createDocumentsRepo`, after `linkTagStmt` (line 102), add:

```ts
const updateStmt = db.prepare(`
    UPDATE documents SET
      document_name = @documentName, type = @type, category_id = @categoryId,
      document_date = @documentDate, invoice_date = @invoiceDate, amount = @amount,
      currency = @currency, short_note = @shortNote, note = @note
    WHERE id = @id
  `);
const deleteTagLinksStmt = db.prepare(`DELETE FROM document_tags WHERE document_id = ?`);
const insertRevisionStmt = db.prepare(`
    INSERT INTO document_revisions (id, document_id, field, old_value, new_value, changed_by, changed_at)
    VALUES (@id, @documentId, @field, @oldValue, @newValue, @changedBy, @changedAt)
  `);
const selectRevisionsStmt = db.prepare(
  `SELECT * FROM document_revisions WHERE document_id = ? ORDER BY changed_at DESC, rowid DESC`,
);
```

- [ ] **Step 4: Add the diff helpers (module scope, above `createDocumentsRepo`)**

In `server/src/db/documentsRepo.ts`, add near the top (after `shortNoteToLike`, ~line 77):

```ts
function str(v: unknown): string | null {
  return v === null || v === undefined ? null : String(v);
}

function joinTagNames(names: string[]): string | null {
  return names.length === 0 ? null : [...names].sort().join(', ');
}
```

- [ ] **Step 5: Implement `update` and `getRevisions` in the returned object**

In `server/src/db/documentsRepo.ts`, inside the returned object, after `allIds()` (line 295), add:

```ts
    update(id: string, patch: import('../../../shared/schemas.js').DocumentUpdate): DocumentDTO | null {
      const cur = getStmt.get(id) as DocumentRow | undefined;
      if (!cur) return null;

      const curTags = (
        db
          .prepare(
            `SELECT t.name FROM document_tags dt JOIN tags t ON t.id = dt.tag_id WHERE dt.document_id = ?`,
          )
          .all(id) as Array<{ name: string }>
      ).map((r) => r.name);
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
          const seen = new Set<string>();
          for (const name of nextTags) {
            if (seen.has(name)) continue;
            seen.add(name);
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
            changedBy: null,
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
        changed_at: string;
      }>;
      return rows.map((r) => ({
        id: r.id,
        documentId: r.document_id,
        field: r.field,
        oldValue: r.old_value,
        newValue: r.new_value,
        changedBy: r.changed_by,
        changedAt: r.changed_at,
      }));
    },
```

Note: `update` references the `DocumentUpdate` type via inline `import('...')` to avoid changing more of the import block; alternatively add `DocumentUpdate` to the line-3 import and use the bare name. Either is fine — pick one and keep it consistent.

- [ ] **Step 6: Run tests to verify they pass**

Run: `npx vitest run server/test/revisions.test.ts`
Expected: PASS (migration test + 5 update/getRevisions tests).

- [ ] **Step 7: Typecheck and commit**

Run: `npm run typecheck`
Expected: no errors.

```bash
git add server/src/db/documentsRepo.ts server/test/revisions.test.ts
git commit -m "feat: documentsRepo.update with per-field revision logging"
```

---

## Task 4: Routes — extract validators, add PATCH + revisions

**Files:**

- Modify: `server/src/routes/documents.ts`
- Test: `server/test/update.test.ts`

**Interfaces:**

- Consumes: `repo.update`, `repo.getRevisions` (Task 3); `DocumentUpdateSchema` (Task 2).
- Produces:
  - `PATCH /api/documents/:id` → 200 with updated `DocumentDTO`; 404 unknown id; 400 validation.
  - `GET /api/documents/:id/revisions` → `{ items: RevisionDTO[] }`; 404 unknown id.

- [ ] **Step 1: Write the failing tests**

Create `server/test/update.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { makeTestEnv } from './helpers.js';

async function uploadInvoice(env: ReturnType<typeof makeTestEnv>, name: string) {
  const res = await request(env.app)
    .post('/api/documents')
    .field(
      'metadata',
      JSON.stringify({
        documentName: name,
        type: 'invoice',
        invoiceDate: '2026-01-01',
        amount: 1000,
        currency: 'THB',
        tagNames: ['a'],
      }),
    )
    .attach('file', env.fixtures.PDF_MIN, 'x.pdf');
  expect(res.status).toBe(201);
  return res.body.id as string;
}

describe('PATCH /api/documents/:id', () => {
  it('updates metadata and returns the new DTO', async () => {
    const env = makeTestEnv();
    try {
      const id = await uploadInvoice(env, 'Old');
      const res = await request(env.app)
        .patch(`/api/documents/${id}`)
        .send({ documentName: 'New' });
      expect(res.status).toBe(200);
      expect(res.body.documentName).toBe('New');
      const revs = await request(env.app).get(`/api/documents/${id}/revisions`);
      expect(revs.body.items[0].field).toBe('documentName');
    } finally {
      env.cleanup();
    }
  });

  it('404s for an unknown id', async () => {
    const env = makeTestEnv();
    try {
      const res = await request(env.app)
        .patch('/api/documents/11111111-1111-4111-8111-111111111111')
        .send({ documentName: 'X' });
      expect(res.status).toBe(404);
    } finally {
      env.cleanup();
    }
  });

  it('rejects switching to a non-financial type while financial fields remain', async () => {
    const env = makeTestEnv();
    try {
      const id = await uploadInvoice(env, 'Doc');
      const res = await request(env.app).patch(`/api/documents/${id}`).send({ type: 'report' });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('FINANCIAL_FIELDS_NOT_ALLOWED');
    } finally {
      env.cleanup();
    }
  });

  it('allows switching to a non-financial type when financial fields are cleared', async () => {
    const env = makeTestEnv();
    try {
      const id = await uploadInvoice(env, 'Doc');
      const res = await request(env.app)
        .patch(`/api/documents/${id}`)
        .send({ type: 'report', invoiceDate: null, amount: null, currency: null });
      expect(res.status).toBe(200);
      expect(res.body.type).toBe('report');
      expect(res.body.amount).toBeNull();
    } finally {
      env.cleanup();
    }
  });

  it('reflects an edited name in full-text search', async () => {
    const env = makeTestEnv();
    try {
      const id = await uploadInvoice(env, 'Alpha');
      await request(env.app).patch(`/api/documents/${id}`).send({ documentName: 'Zeta' });
      const found = await request(env.app).get('/api/documents?q=Zeta');
      expect(found.body.items.map((d: { id: string }) => d.id)).toContain(id);
      const gone = await request(env.app).get('/api/documents?q=Alpha');
      expect(gone.body.items.map((d: { id: string }) => d.id)).not.toContain(id);
    } finally {
      env.cleanup();
    }
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run server/test/update.test.ts`
Expected: FAIL (PATCH route returns 404 for all — route not defined).

- [ ] **Step 3: Add the schema import and extract validators**

In `server/src/routes/documents.ts`, line 4, add `DocumentUpdateSchema`:

```ts
import {
  DocumentCreateSchema,
  DocumentUpdateSchema,
  ListQuerySchema,
} from '../../../shared/schemas.js';
```

Add these module-scope helpers after `parseMetadata` (line 30):

```ts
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
```

Refactor the POST handler to use them (replace lines 49-67, the inline type + category checks) with:

```ts
const type = loadValidType(meta.type, deps);
assertValidCategory(meta.categoryId ?? null, deps);
```

(Leave the existing `if (type.requiresFinancial) { ... FINANCIAL_FIELDS_REQUIRED ... }` block below unchanged — it still reads `type.requiresFinancial`.)

- [ ] **Step 4: Add the PATCH and revisions routes**

In `server/src/routes/documents.ts`, before `return r;` (line 187), add:

```ts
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

    const updated = repo.update(id, patch);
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
```

Note: `loadValidType` / `assertValidCategory` take the whole `deps` object; the POST handler currently destructures `const { repo, documentTypesRepo, categoriesRepo, store } = deps;` (line 33). Keep that destructure for `repo`/`store`, and pass `deps` to the two helpers.

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run server/test/update.test.ts`
Expected: PASS (5 tests).

- [ ] **Step 6: Run the existing documents suites (no POST regression)**

Run: `npx vitest run server/test/upload.test.ts server/test/list.test.ts server/test/detail-and-download.test.ts`
Expected: PASS (POST behavior unchanged by the validator extraction).

- [ ] **Step 7: Typecheck and commit**

Run: `npm run typecheck`
Expected: no errors.

```bash
git add server/src/routes/documents.ts server/test/update.test.ts
git commit -m "feat: PATCH /api/documents/:id and revisions endpoint"
```

---

## Task 5: Client API — `update` + `revisions`

**Files:**

- Modify: `client/src/api.ts`
- Test: `client/src/api.test.ts`

**Interfaces:**

- Consumes: `PATCH /api/documents/:id`, `GET /api/documents/:id/revisions` (Task 4).
- Produces: `api.update(id, patch: DocumentUpdate): Promise<DocumentDTO>`, `api.revisions(id): Promise<{ items: RevisionDTO[] }>`.

- [ ] **Step 1: Write the failing test**

Add to `client/src/api.test.ts`:

```ts
it('PATCHes a metadata update', async () => {
  const fetchMock = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(
      new Response(JSON.stringify({ id: 'd1', documentName: 'New' }), { status: 200 }),
    );
  await api.update('d1', { documentName: 'New' });
  const [url, init] = fetchMock.mock.calls[0];
  expect(String(url)).toBe('/api/documents/d1');
  expect(init?.method).toBe('PATCH');
  expect(JSON.parse(String(init?.body))).toEqual({ documentName: 'New' });
  fetchMock.mockRestore();
});

it('fetches revisions', async () => {
  const fetchMock = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(new Response(JSON.stringify({ items: [] }), { status: 200 }));
  await api.revisions('d1');
  expect(String(fetchMock.mock.calls[0][0])).toBe('/api/documents/d1/revisions');
  fetchMock.mockRestore();
});
```

(`api` and `vi` are already imported at the top of `client/src/api.test.ts`.)

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run client/src/api.test.ts`
Expected: FAIL (`api.update` is not a function).

- [ ] **Step 3: Implement the methods**

In `client/src/api.ts`, add `DocumentUpdate` and `RevisionDTO` to the type import block (lines 1-8):

```ts
import type {
  CategoryDTO,
  DocumentCreate,
  DocumentDTO,
  DocumentTypeDTO,
  DocumentUpdate,
  ListQuery,
  RevisionDTO,
  TagDTO,
} from './types.js';
```

In the `api` object, after `getById` (line 107), add:

```ts
  async update(id: string, patch: DocumentUpdate): Promise<DocumentDTO> {
    return request<DocumentDTO>(`/api/documents/${id}`, {
      method: 'PATCH',
      headers: JSON_HEADERS,
      body: JSON.stringify(patch),
    });
  },

  async revisions(id: string): Promise<{ items: RevisionDTO[] }> {
    return request<{ items: RevisionDTO[] }>(`/api/documents/${id}/revisions`);
  },
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run client/src/api.test.ts`
Expected: PASS.

- [ ] **Step 5: Typecheck and commit**

Run: `npm run typecheck`
Expected: no errors.

```bash
git add client/src/api.ts client/src/api.test.ts
git commit -m "feat: client api.update and api.revisions"
```

---

## Task 6: Document Detail — edit mode + history panel

**Files:**

- Modify: `client/src/pages/DocumentDetailPage.tsx`
- Test: `client/src/pages/DocumentDetailPage.test.tsx`

**Interfaces:**

- Consumes: `api.update`, `api.revisions` (Task 5), `categoriesApi.list`, `documentTypesApi.list`, `TagChipInput`.

- [ ] **Step 1: Write the failing test**

Create `client/src/pages/DocumentDetailPage.test.tsx`:

```tsx
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import type { DocumentDTO } from '../types.js';
import { DocumentDetailPage } from './DocumentDetailPage.js';
import { api, categoriesApi, documentTypesApi } from '../api.js';

vi.mock('../api.js', () => ({
  api: {
    getById: vi.fn(),
    update: vi.fn(),
    revisions: vi.fn(),
    remove: vi.fn(),
    fileUrl: (id: string) => `/api/documents/${id}/file`,
  },
  categoriesApi: { list: vi.fn() },
  documentTypesApi: { list: vi.fn() },
}));

const mockApi = vi.mocked(api);
const mockCategories = vi.mocked(categoriesApi);
const mockTypes = vi.mocked(documentTypesApi);

const DOC: DocumentDTO = {
  id: 'd1',
  documentName: 'Old Name',
  type: 'report',
  category: null,
  tags: [],
  documentDate: '2026-05-01',
  invoiceDate: null,
  amount: null,
  currency: null,
  filename: 'f.pdf',
  originalName: 'f.pdf',
  mimeType: 'application/pdf',
  sizeBytes: 1024,
  createdAt: '2026-05-01T00:00:00.000Z',
};

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/documents/d1']}>
      <Routes>
        <Route path="/documents/:id" element={<DocumentDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('DocumentDetailPage edit', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockApi.getById.mockResolvedValue(DOC);
    mockApi.update.mockResolvedValue({ ...DOC, documentName: 'New Name' });
    mockApi.revisions.mockResolvedValue({ items: [] });
    mockCategories.list.mockResolvedValue({ items: [] });
    mockTypes.list.mockResolvedValue({
      items: [
        {
          id: 'report',
          label: 'Report',
          requiresFinancial: false,
          sortOrder: 0,
          disabledAt: null,
          createdAt: '',
        },
        {
          id: 'invoice',
          label: 'Invoice',
          requiresFinancial: true,
          sortOrder: 0,
          disabledAt: null,
          createdAt: '',
        },
      ],
    });
  });

  it('saves an edited name via api.update', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /edit/i }));
    fireEvent.change(screen.getByLabelText('Document Name'), { target: { value: 'New Name' } });
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    await waitFor(() =>
      expect(mockApi.update).toHaveBeenCalledWith(
        'd1',
        expect.objectContaining({ documentName: 'New Name' }),
      ),
    );
  });

  it('renders the history panel from api.revisions', async () => {
    mockApi.revisions.mockResolvedValue({
      items: [
        {
          id: 'r1',
          documentId: 'd1',
          field: 'documentName',
          oldValue: 'Old Name',
          newValue: 'New Name',
          changedBy: null,
          changedAt: '2026-06-20T00:00:00.000Z',
        },
      ],
    });
    renderPage();
    expect(await screen.findByText(/documentName/)).toBeTruthy();
    expect(screen.getByText(/Old Name/)).toBeTruthy();
    expect(screen.getByText(/New Name/)).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run client/src/pages/DocumentDetailPage.test.tsx`
Expected: FAIL (no Edit button).

- [ ] **Step 3: Rewrite `DocumentDetailPage.tsx` with edit mode + history**

Replace the contents of `client/src/pages/DocumentDetailPage.tsx`:

```tsx
import { useEffect, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { api, categoriesApi, documentTypesApi } from '../api.js';
import { SubBar } from '../components/SubBar.js';
import { TypeChip } from '../components/TypeChip.js';
import { TagChipInput } from '../components/TagChipInput.js';
import { DocumentPreview } from '../components/DocumentPreview.js';
import {
  CURRENCIES,
  type CategoryDTO,
  type Currency,
  type DocumentDTO,
  type DocumentType,
  type DocumentTypeDTO,
  type DocumentUpdate,
  type RevisionDTO,
} from '../types.js';

function errorText(e: unknown): string {
  return (e as { message?: string }).message ?? 'Request failed';
}

export function DocumentDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [dto, setDto] = useState<DocumentDTO | null>(null);
  const [revisions, setRevisions] = useState<RevisionDTO[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [types, setTypes] = useState<DocumentTypeDTO[]>([]);
  const [categories, setCategories] = useState<CategoryDTO[]>([]);

  function refresh() {
    api
      .getById(id)
      .then((d) => setDto(d))
      .catch((e) => setError(errorText(e)))
      .finally(() => setLoading(false));
    api
      .revisions(id)
      .then((r) => setRevisions(r.items))
      .catch(() => {});
  }

  useEffect(() => {
    setLoading(true);
    refresh();
    documentTypesApi
      .list()
      .then((r) => setTypes(r.items))
      .catch(() => {});
    categoriesApi
      .list()
      .then((r) => setCategories(r.items))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function onDelete() {
    if (!confirm('Delete this document? This cannot be undone.')) return;
    try {
      await api.remove(id);
      navigate('/browse');
    } catch (e) {
      setError(errorText(e));
    }
  }

  if (loading) return <p style={{ padding: 16 }}>Loading…</p>;
  if (error)
    return (
      <p style={{ padding: 16, color: '#c00' }}>
        {error} (<Link to="/browse">back</Link>)
      </p>
    );
  if (!dto) return null;

  const showFinancials = dto.invoiceDate != null || dto.amount != null || dto.currency != null;

  return (
    <>
      <SubBar
        title={
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Link to="/browse">Browse</Link>
            <span>/</span>
            <span>{dto.documentName}</span>
          </span>
        }
      />
      <div
        style={{
          padding: 16,
          maxWidth: 720,
          margin: '24px auto',
          background: 'var(--fi-surface)',
          border: '1px solid var(--fi-line)',
          borderRadius: 'var(--fi-radius)',
        }}
      >
        <h2 style={{ marginTop: 0 }}>
          {dto.documentName} <TypeChip type={dto.type as DocumentType} />
        </h2>
        <DocumentPreview doc={dto} />

        {editing ? (
          <EditForm
            dto={dto}
            types={types}
            categories={categories}
            onCancel={() => setEditing(false)}
            onSaved={(updated) => {
              setDto(updated);
              setEditing(false);
              api
                .revisions(id)
                .then((r) => setRevisions(r.items))
                .catch(() => {});
            }}
          />
        ) : (
          <>
            <dl>
              <dt>Type</dt>
              <dd>{dto.type}</dd>
              <dt>Document Date</dt>
              <dd>{dto.documentDate}</dd>
              {showFinancials && (
                <>
                  <dt>Invoice Date</dt>
                  <dd>{dto.invoiceDate}</dd>
                  <dt>Amount</dt>
                  <dd>
                    {dto.amount != null && dto.currency
                      ? `${(dto.amount / 100).toFixed(2)} ${dto.currency}`
                      : '—'}
                  </dd>
                </>
              )}
              {dto.note && (
                <>
                  <dt>Note</dt>
                  <dd>{dto.note}</dd>
                </>
              )}
              <dt>Original file</dt>
              <dd>
                {dto.originalName} ({Math.round(dto.sizeBytes / 1024)} KB)
              </dd>
              <dt>Uploaded</dt>
              <dd>{new Date(dto.createdAt).toLocaleString()}</dd>
            </dl>
            <div style={{ display: 'flex', gap: 12 }}>
              <button className="fi-primary" onClick={() => setEditing(true)}>
                Edit
              </button>
              <a href={api.fileUrl(dto.id)}>Download original</a>
              <button onClick={onDelete} style={{ color: '#c00' }}>
                Delete
              </button>
              <Link to="/browse">Back to list</Link>
            </div>
          </>
        )}

        <HistoryPanel revisions={revisions} />
      </div>
    </>
  );
}

interface EditFormProps {
  dto: DocumentDTO;
  types: DocumentTypeDTO[];
  categories: CategoryDTO[];
  onCancel: () => void;
  onSaved: (updated: DocumentDTO) => void;
}

function EditForm({ dto, types, categories, onCancel, onSaved }: EditFormProps) {
  const [documentName, setDocumentName] = useState(dto.documentName);
  const [type, setType] = useState(dto.type);
  const [categoryId, setCategoryId] = useState(dto.category?.id ?? '');
  const [tagNames, setTagNames] = useState(dto.tags.map((t) => t.name));
  const [invoiceDate, setInvoiceDate] = useState(dto.invoiceDate ?? '');
  const [amountMajor, setAmountMajor] = useState(
    dto.amount != null ? String(dto.amount / 100) : '',
  );
  const [currency, setCurrency] = useState<Currency>((dto.currency as Currency) ?? 'THB');
  const [shortNote, setShortNote] = useState(dto.shortNote ?? '');
  const [note, setNote] = useState(dto.note ?? '');
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const requiresFinancial = types.find((t) => t.id === type)?.requiresFinancial ?? false;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setServerError(null);
    const patch: DocumentUpdate = {
      documentName,
      type,
      categoryId: categoryId || null,
      tagNames,
      shortNote: shortNote || null,
      note: note || null,
    };
    if (requiresFinancial) {
      patch.invoiceDate = invoiceDate;
      patch.amount = Math.round(Number(amountMajor) * 100);
      patch.currency = currency;
    } else {
      patch.invoiceDate = null;
      patch.amount = null;
      patch.currency = null;
    }
    setSaving(true);
    try {
      onSaved(await api.update(dto.id, patch));
    } catch (err) {
      setServerError(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={onSubmit}>
      <label htmlFor="edit-document-name">Document Name</label>
      <input
        id="edit-document-name"
        aria-label="Document Name"
        value={documentName}
        onChange={(e) => setDocumentName(e.target.value)}
        required
        style={{ width: '100%' }}
      />

      <label htmlFor="edit-type">Type</label>
      <select
        id="edit-type"
        aria-label="Type"
        value={type}
        onChange={(e) => setType(e.target.value)}
        style={{ width: '100%' }}
      >
        {types.map((t) => (
          <option key={t.id} value={t.id}>
            {t.label}
          </option>
        ))}
      </select>

      <label htmlFor="edit-category">Category</label>
      <select
        id="edit-category"
        aria-label="Category"
        value={categoryId}
        onChange={(e) => setCategoryId(e.target.value)}
        style={{ width: '100%' }}
      >
        <option value="">— None —</option>
        {categories.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>

      {requiresFinancial && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: 12,
            marginTop: 12,
          }}
        >
          <div>
            <label htmlFor="edit-invoice-date">Invoice Date</label>
            <input
              id="edit-invoice-date"
              type="date"
              value={invoiceDate}
              onChange={(e) => setInvoiceDate(e.target.value)}
              required
            />
          </div>
          <div>
            <label htmlFor="edit-amount">Amount</label>
            <input
              id="edit-amount"
              value={amountMajor}
              onChange={(e) => setAmountMajor(e.target.value)}
              placeholder="0.00"
              required
            />
          </div>
          <div>
            <label htmlFor="edit-currency">Currency</label>
            <select
              id="edit-currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value as Currency)}
            >
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      <label>Tags</label>
      <TagChipInput value={tagNames} onChange={setTagNames} />

      <label htmlFor="edit-short-note">Short Note</label>
      <input
        id="edit-short-note"
        value={shortNote}
        onChange={(e) => setShortNote(e.target.value.slice(0, 30))}
        maxLength={30}
        style={{ width: '100%' }}
      />

      <label htmlFor="edit-note">Note</label>
      <textarea
        id="edit-note"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={3}
        style={{ width: '100%' }}
      />

      {serverError && <p style={{ color: '#c00' }}>{serverError}</p>}

      <div style={{ display: 'flex', gap: 12, marginTop: 16 }}>
        <button className="fi-primary" type="submit" disabled={saving}>
          {saving ? 'Saving…' : 'Save'}
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function HistoryPanel({ revisions }: { revisions: RevisionDTO[] }) {
  return (
    <section style={{ marginTop: 24, borderTop: '1px solid var(--fi-line)', paddingTop: 12 }}>
      <h3 style={{ fontSize: 13, textTransform: 'uppercase', color: 'var(--fi-ink-soft)' }}>
        History
      </h3>
      {revisions.length === 0 ? (
        <p style={{ color: 'var(--fi-ink-soft)' }}>No edits yet.</p>
      ) : (
        <ul style={{ listStyle: 'none', padding: 0 }}>
          {revisions.map((r) => (
            <li key={r.id} style={{ padding: '4px 0' }}>
              <strong>{r.field}</strong>: {r.oldValue ?? '(none)'} → {r.newValue ?? '(none)'}{' '}
              <span style={{ color: 'var(--fi-ink-soft)', fontSize: 12 }}>
                {new Date(r.changedAt).toLocaleString()}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run client/src/pages/DocumentDetailPage.test.tsx`
Expected: PASS (2 tests).

- [ ] **Step 5: Typecheck and commit**

Run: `npm run typecheck`
Expected: no errors.

```bash
git add client/src/pages/DocumentDetailPage.tsx client/src/pages/DocumentDetailPage.test.tsx
git commit -m "feat: edit mode and change-history panel on Document Detail"
```

---

## Task 7: e2e + final verification + roadmap

**Files:**

- Create: `e2e/edit.spec.ts`
- Modify: `docs/ROADMAP.md`

**Interfaces:**

- Consumes: the full feature (Tasks 1-6).

- [ ] **Step 1: Write the e2e spec**

Create `e2e/edit.spec.ts`:

```ts
import { test, expect } from '@playwright/test';
import path from 'node:path';

test('edit a document name and see it in history', async ({ page }) => {
  await page.goto('/');
  await page.setInputFiles('input[type=file]', path.resolve('e2e/fixtures/sample.pdf'));
  await page.getByLabel('Document Name').fill('Before Edit');
  await page.getByLabel('Type').selectOption('report');
  await page.getByRole('button', { name: /^Upload$/ }).click();

  await expect(page.locator('h2', { hasText: 'Before Edit' })).toBeVisible();

  await page.getByRole('button', { name: /^Edit$/ }).click();
  await page.getByLabel('Document Name').fill('After Edit');
  await page.getByRole('button', { name: /^Save$/ }).click();

  await expect(page.locator('h2', { hasText: 'After Edit' })).toBeVisible();
  await expect(page.locator('text=documentName')).toBeVisible();
  await expect(page.locator('text=Before Edit')).toBeVisible();
});
```

(`report` is non-financial, so no trio is involved — the simplest edit path.)

- [ ] **Step 2: Build and run the e2e spec**

Run: `npm run build && npx playwright test e2e/edit.spec.ts --project=chromium`
Expected: PASS. (Playwright serves the compiled `server/dist`; the build step is required.)

- [ ] **Step 3: Full verification**

Run: `npm run typecheck && npm test && npm run format:check`
Expected: typecheck clean, all unit/integration tests pass, formatting clean. If `format:check` flags anything, run `npm run format` and re-stage.

- [ ] **Step 4: Run the full e2e suite**

Run: `npx playwright test --project=chromium`
Expected: all specs pass (existing + the new edit spec).

- [ ] **Step 5: Update the roadmap**

In `docs/ROADMAP.md`, under `## Phase 3 — Planned`, remove the "Edit document metadata after upload" bullet and add to `## Shipped`:

```md
- **Edit document metadata + change history.** Edit any metadata field after
  upload (including type) on the Document Detail page, with an append-only
  per-field history. File replacement remains a later Phase 3 item.
  ([spec](./superpowers/specs/2026-06-20-document-edit-metadata-design.md),
  [plan](./superpowers/plans/2026-06-20-document-edit-metadata.md))
```

- [ ] **Step 6: Commit**

```bash
git add e2e/edit.spec.ts docs/ROADMAP.md
git commit -m "test: e2e edit spec; docs: mark edit-metadata shipped"
```

---

## Final verification (after all tasks)

- [ ] `npm run typecheck` — no errors.
- [ ] `npm test` — all unit/integration tests pass.
- [ ] `npm run build && npx playwright test --project=chromium` — e2e green.
- [ ] `npm run format:check` — clean.
- [ ] Manual smoke: upload an invoice → edit → switch type to a non-financial type without clearing the trio → confirm the inline `FINANCIAL_FIELDS_NOT_ALLOWED` error; clear the trio → save succeeds; History shows the field diffs.
