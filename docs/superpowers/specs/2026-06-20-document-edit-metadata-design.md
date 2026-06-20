# Edit Document Metadata + Change History — Design

**Date:** 2026-06-20
**Status:** Approved for planning
**Phase:** 3 (first item)

## Summary

Let users edit a document's metadata after upload, in place, on the existing
Document Detail page. Every save records an append-only, per-field audit trail
(`document_revisions`) so the history of changes is visible and recoverable by
inspection. The underlying file is never replaced — file replacement / file
revisions remain a separate, later Phase 3 item.

## Goals

- Edit all metadata fields after upload, including the document `type`.
- Keep an append-only per-field change log (old value → new value, timestamp).
- Surface the history on the Document Detail page.
- Reuse existing upload-form field components and existing validation rules.

## Non-goals (explicit)

- **File replacement / file revisions / restore-to-version.** Separate Phase 3
  item. This spec touches metadata only; the stored file is immutable here.
- **Who-changed-it attribution.** No auth until Phase 4. `changed_by` is stored
  as a nullable column now so Phase 4 can populate it without a migration.
- **Restore / revert from history.** History is read-only in this spec. (The
  per-field log makes a future "revert" feasible, but it is out of scope now.)
- **Concurrent-edit contention.** No auth/locking model yet (matches Phase 2).
- **Bulk edit.** Single-document edit only.

## Schema gate

The Phase 2 design (2026-05-19, risk note) gates Phase 3 edit work on the
Phase 2 schema being final, because **re-renaming columns later means another
heavy migration**. This design adds one new table and renames no existing
columns, so it respects that gate.

## Decisions (from brainstorming)

1. **Versioning meaning:** metadata edit history (audit), not file replacement.
2. **Editable fields:** all metadata including `type`. File-derived fields
   (`filename`, `original_name`, `mime_type`, `size_bytes`), `id`, and
   `created_at` stay locked.
3. **Audit shape:** per-field diff rows (one row per changed field per save).
4. **Type change + financial trio:** if `type` changes to a non-financial type
   while `amount`/`currency`/`invoiceDate` are still set, **reject** the save
   with a clear error (fail fast; do not silently drop data).
5. **Edit location:** existing Document Detail page (edit mode toggle), no new
   route.
6. **Write path:** server-side diff. Client sends the full intended metadata;
   the server loads the current row, computes the diff, and writes the document
   update + revision rows + tag/category relinking in one transaction.

## Data model

New migration `005_document_revisions.sql`:

```sql
CREATE TABLE document_revisions (
  id           TEXT PRIMARY KEY,
  document_id  TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  field        TEXT NOT NULL,   -- 'documentName','type','categoryId'->'category',
                                -- 'documentDate','invoiceDate','amount','currency',
                                -- 'shortNote','note','tags'
  old_value    TEXT,            -- stringified display value; NULL allowed
  new_value    TEXT,            -- stringified display value; NULL allowed
  changed_by   TEXT,            -- NULL for now; Phase 4 fills in
  changed_at   TEXT NOT NULL    -- ISO timestamp
);
CREATE INDEX idx_doc_revisions_doc ON document_revisions(document_id, changed_at);
```

- No existing columns renamed or dropped.
- `ON DELETE CASCADE`: deleting a document removes its history (consistent with
  the existing hard-delete model).

### Diff field semantics

Each changed scalar field produces one revision row. Two fields are compared as
single logical values:

- **`category`** — compared by category name (display value). A category change
  logs `old_value = <old name or NULL>`, `new_value = <new name or NULL>`.
- **`tags`** — compared as the sorted, comma-joined set of tag names. Any
  difference logs one `tags` row with old/new joined sets.

Money (`amount`) is stored in minor units (integer, as today); the revision
`old_value`/`new_value` store the stringified integer. Rendering to a decimal is
the UI's job (it already does this on the list/detail).

## Server

### Schema (`shared/schemas.ts`)

- `DocumentUpdateSchema`: partial update. Editable optional fields:
  `documentName, type, categoryId, documentDate, invoiceDate, amount, currency,
shortNote, note, tagNames`. Mirrors `DocumentCreateSchema` field rules
  (currency enum, amount ≥ 0, etc.) but every field optional.
- A field omitted from the patch means "unchanged"; an explicit `null` (for
  nullable fields) means "clear it".

### Validation reuse

Extract the inline type/category/financial checks from the POST handler
(`server/src/routes/documents.ts:49-81`) into a shared helper, e.g.
`assertTypeCategoryFinancial({ type, categoryId, invoiceDate, amount, currency },
deps)`. Both POST and PATCH call it.

- Unknown/disabled type → `UNKNOWN_OR_DISABLED_TYPE` (existing).
- Unknown/disabled category → `UNKNOWN_OR_DISABLED_CATEGORY` (existing).
- Financial type missing trio → `FINANCIAL_FIELDS_REQUIRED` (existing).
- **New:** non-financial type that still carries any of `amount`/`currency`/
  `invoiceDate` → `FINANCIAL_FIELDS_NOT_ALLOWED` (400). The effective
  post-merge values are checked (i.e., the merge of current row + patch).

### Repo

- `documentsRepo.update(id, patch): DocumentDTO | null`
  - Returns `null` if no document with `id`.
  - In one transaction: load current row + current tags/category; compute the
    effective merged values; `UPDATE documents`; re-link tags (reuse existing
    upsert/link machinery); insert one revision row per changed field; return the
    fresh DTO via the existing join path.
  - A save that changes nothing writes zero revision rows and still returns the
    DTO (200).
  - The existing `documents_au` FTS trigger keeps search in sync automatically
    (it fires on any `UPDATE documents`).
- `documentsRepo.getRevisions(id): RevisionDTO[]`
  - Newest-first (`ORDER BY changed_at DESC, rowid DESC`).

### Routes (`server/src/routes/documents.ts`)

- `PATCH /api/documents/:id` → validate body with `DocumentUpdateSchema`, run
  `assertTypeCategoryFinancial` on merged values, call `repo.update`; 404 if the
  id is unknown; 200 with the updated DTO.
- `GET /api/documents/:id/revisions` → `{ items: RevisionDTO[] }`; 404 if the
  document does not exist.

## Client

- `api.update(id, patch): Promise<DocumentDTO>` (PATCH).
- `api.revisions(id): Promise<{ items: RevisionDTO[] }>`.
- Document Detail page:
  - **Edit mode** toggle. Reuses the upload form's field components: the
    type-driven financial trio (shown only for financial types), category
    select, and tag chip input. Save calls `api.update`; cancel restores the
    read view.
  - **History panel** listing revision entries newest-first, each rendered as
    `<field>: <old> → <new>` with a timestamp. Empty state when there are no
    edits yet.

## Error handling

- 404 — unknown document id (PATCH and revisions).
- 400 — body validation (`VALIDATION`), plus the type/category/financial codes
  above.
- No-op save — 200, zero revision rows.
- UI surfaces the server error message inline on the edit form.

## Testing (TDD)

- **Repo** (`documentsRepo` tests): diff correctness for scalar fields; tags and
  category each logged as one field; no-op writes nothing; type→non-financial
  clearing rule (effective values); `getRevisions` ordering; cascade delete
  removes revisions.
- **Route** (`server/test`): PATCH happy path returns updated DTO; 404 unknown
  id; each validation failure (unknown type, disabled category, missing trio,
  `FINANCIAL_FIELDS_NOT_ALLOWED`); FTS reflects an edited name (search finds new,
  not old); `GET /:id/revisions` ordering + 404.
- **Client**: edit-mode submit calls `api.update` with the expected patch;
  History panel renders entries; financial trio shows/hides with type.
- **e2e**: upload → open detail → edit name + change type → save → browse + detail
  reflect the change and the History panel shows the field diffs.

## File structure

- Create: `migrations/005_document_revisions.sql`
- Modify: `shared/schemas.ts` (`DocumentUpdateSchema`, `RevisionDTO`)
- Modify: `server/src/routes/documents.ts` (extract validator; add PATCH + revisions)
- Modify: `server/src/db/documentsRepo.ts` (`update`, `getRevisions`)
- Modify: `client/src/api.ts` (`update`, `revisions`)
- Modify: `client/src/pages/DocumentDetailPage.tsx` (edit mode + history panel)
- Tests: extend repo/route/client suites; add an e2e edit spec.

## Risks

- **Type change is the sharp edge.** The merged-value validation must run on the
  effective (current + patch) values, not the patch alone, or a type change can
  slip past the financial checks. Covered explicitly by route tests.
- **Tag relinking churn.** Reuse the existing upsert/link path; the FTS refresh
  on tag changes already works via the `document_tags` triggers.
