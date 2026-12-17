# File Name Repair Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Repair, once and on request, the Thai and other non-ASCII file names that were stored garbled before the
file versioning release fixed how upload names are decoded.

**Architecture:** A repair module in `server/src/db/` finds every stored file name that `decodeOriginalName` would
change, and applies the changes in one transaction, after a backup copy of the database has been written. The
existing Settings → Maintenance page gets a "check, then fix" section, the same pattern as the orphan sweep. Nothing
runs at startup. The owner decides when to run it and sees the list of changes first.

**Tech Stack:** Express, better-sqlite3 (`db.backup`, `db.transaction`), Zod, React 18, Vitest + supertest, Testing
Library.

**Spec:** None separately. This plan is the design. It follows from the file versioning review (PR #7, the "garbled
Thai names already stored stay garbled" follow-up). The background is in the `decodeOriginalName` doc comment in
`server/src/middleware/upload.ts`.

## Background

Busboy (via multer) decodes multipart file names as Latin-1, while browsers send UTF-8. So `ใบเสนอราคา.pdf` was
stored as `à¹\u0083à¸\u009aà¹\u0080...pdf`. Since PR #7, new uploads and replacements go through
`decodeOriginalName`, which re-reads the string's bytes as UTF-8 only when every character is ≤ U+00FF, at least one
is ≥ U+0080, and the result is valid UTF-8. Rows saved before that keep the mojibake in three places:

| Table                    | Column(s)                | Rows that can be garbled                          |
| ------------------------ | ------------------------ | ------------------------------------------------- |
| `documents`              | `original_name`          | any document uploaded before PR #7                |
| `document_file_versions` | `original_name`          | an archived v1 copied from a garbled current name |
| `document_revisions`     | `old_value`, `new_value` | `field = 'file'` rows whose old name was garbled  |

The search index does not include file names (migration 004 indexes name, note, short note, tags and category), so
no FTS rows change. Stored files on disk are named by UUID stem and are not touched.

## Global Constraints

- The repair runs only when someone asks for it: never automatically at startup or in a migration.
- The only transformation is `decodeOriginalName(value)`. A row is changed only when the result differs from the
  stored value. Running the repair twice changes nothing the second time.
- A preview (dry run) never writes anything, including the backup.
- Applying first writes a backup with `db.backup()` to `DATA_DIR/db/backups/receipts-<YYYYMMDD-HHmmss>.db`. If the
  backup fails, no row is changed and the request fails with `500 INTERNAL`.
- All row updates happen in one `db.transaction`. Apply re-scans inside the transaction instead of trusting the
  preview, and returns what it actually changed.
- Responses name the backup by file name only (`receipts-20261215-204800.db`), never by full path.
- The repair adds no `document_revisions` rows: it corrects a storage bug, not a user edit.
- Endpoint: `POST /api/maintenance/file-names/repair`, with `?dryRun=1` for the preview. It returns
  `NameRepairReportDTO`.
- Client copy, exactly:
  - section heading: "Garbled file names";
  - description: "Thai and other non-English file names uploaded before December 2026 may show as scrambled
    characters. Check first to see what would change.";
  - buttons: "Check file names", then "Fix {n} file names";
  - nothing found: "No garbled file names found.";
  - dialog: title "Fix {n} file names?", body "A backup of the database is saved first.", confirm "Fix names";
  - result: "Fixed {n} file names. Backup saved as {backupFile}.".
- No inline styles (lint rule), Lucide icons, `--dms-*` tokens, `ConfirmDialog` for the destructive step.

## Review Focus

1. A name that is genuinely Latin-1, such as `café.pdf` (stored correctly as `café.pdf`), must stay unchanged,
   because its bytes are not valid UTF-8.
2. An already-correct Thai name (characters above U+00FF) must stay unchanged, and a second apply must report 0.
3. A garbled name with a 4-byte character (an emoji, `ð\u009f\u0093\u0084`) must repair to the emoji.
4. A `file` revision where only one side is garbled must repair only that side. Revisions of other fields (`name`,
   `note`) must never be touched, even if their text looks like Latin-1.
5. If the backup cannot be written (backups folder not writable), no row may change and the page must show the
   error.

---

### Task 1: Move `decodeOriginalName` to a shared server helper

**Files:**

- Create: `server/src/lib/fileNames.ts` (new folder)
- Modify: `server/src/middleware/upload.ts` (import it from the new file and stop defining it there)
- Modify: `server/test/sniff.test.ts` (import `decodeOriginalName` from `../src/lib/fileNames.js`)

**Interfaces:**

- Produces: `decodeOriginalName(name: string): string`, with the same body and the same doc comment.

- [ ] **Step 1:** Move the function and its doc comment. Update both imports.
- [ ] **Step 2:** Run `npx vitest run server/test/sniff.test.ts server/test/detail-and-download.test.ts`.
      Expected: PASS, unchanged counts.
- [ ] **Step 3:** Commit `refactor: move decodeOriginalName to a shared server helper`.

Reason: the repair lives in `db/`, which must not import from `middleware/` (that would pull in multer).

### Task 2: Repair module

**Files:**

- Create: `server/src/db/fileNameRepair.ts`
- Modify: `shared/schemas.ts` (the DTOs below)
- Test: `server/test/fileNameRepair.test.ts`

**Interfaces:**

- Consumes: `decodeOriginalName` (Task 1).
- Produces:

```ts
// shared/schemas.ts
export const NameRepairDTOSchema = z.object({
  table: z.enum(['documents', 'document_file_versions', 'document_revisions']),
  column: z.enum(['original_name', 'old_value', 'new_value']),
  rowId: z.string(),
  documentId: z.string(),
  before: z.string(),
  after: z.string(),
});
export const NameRepairReportDTOSchema = z.object({
  scanned: z.number().int().nonnegative(), // values examined
  repairs: z.array(NameRepairDTOSchema),
  applied: z.boolean(),
  backupFile: z.string().nullable(),
});
export type NameRepairDTO = z.infer<typeof NameRepairDTOSchema>;
export type NameRepairReportDTO = z.infer<typeof NameRepairReportDTOSchema>;

// server/src/db/fileNameRepair.ts
export function findGarbledNames(db: DB): { scanned: number; repairs: NameRepairDTO[] };
export function applyNameRepairs(db: DB): { scanned: number; repairs: NameRepairDTO[] }; // one transaction
```

`findGarbledNames` reads the three tables (for `document_revisions`, only `WHERE field = 'file'`), runs
`decodeOriginalName` on each value, and keeps those that change. Order: documents, then versions, then revisions, each
by `rowid`. `applyNameRepairs` runs `findGarbledNames` inside `db.transaction` and updates each value by primary key
and column.

- [ ] **Step 1: Write the failing tests** (seed rows with direct `INSERT`s; the helper
      `garble = (s) => Buffer.from(s, 'utf8').toString('latin1')` makes the mojibake):
  - `finds a garbled document name and leaves the database unchanged`: `repairs[0]` is
    `{ table: 'documents', column: 'original_name', before: garble('ใบเสนอราคา.pdf'), after: 'ใบเสนอราคา.pdf' }`, and
    the row still holds the garbled value.
  - `leaves a genuine Latin-1 name alone`: `café.pdf` gives no repair.
  - `leaves a correct Thai name alone`.
  - `repairs a 4-byte character`: `garble('📄 scan.pdf')` → `'📄 scan.pdf'`.
  - `repairs archived version names`.
  - `repairs only the garbled side of a file revision`: old value garbled, new value ASCII → exactly one repair,
    `column: 'old_value'`.
  - `ignores revisions of other fields`: a `name` revision whose value is `garble('ทดสอบ')` gives no repair.
  - `apply updates every listed value and a second apply finds nothing`.
  - `apply rolls back if a later update fails`: drop `document_revisions` after seeding garbled documents and
    revisions, expect the throw, and check the `documents` value is still garbled. If a dropped table makes the scan
    fail before any update, instead make the update fail with a `BEFORE UPDATE` trigger on `document_revisions` that
    calls `RAISE(ABORT, 'x')`.
- [ ] **Step 2:** Run `npx vitest run server/test/fileNameRepair.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3:** Implement as above.
- [ ] **Step 4:** Run the same command. Expected: PASS (9).
- [ ] **Step 5:** Commit `feat: find and repair garbled stored file names`.

### Task 3: Maintenance route with backup

**Files:**

- Modify: `server/src/routes/maintenance.ts`, `server/src/app.ts`, `server/src/index.ts`, `server/test/helpers.ts`
- Test: `server/test/maintenance.test.ts` (a new `describe('file name repair')`)

**Interfaces:**

- Consumes: `findGarbledNames`, `applyNameRepairs` (Task 2).
- Produces: the maintenance router's deps gain `db: DB` and `backupDir: string` (`path.join(DATA_DIR, 'db',
'backups')`; the test env uses its temp dir). The route is
  `POST /api/maintenance/file-names/repair[?dryRun=1]` → `NameRepairReportDTO`.

Apply order: `mkdirSync(backupDir, { recursive: true })`, then `await db.backup(path.join(backupDir, name))`, then
`applyNameRepairs(db)`. The timestamp comes from `new Date()` in local time, `YYYYMMDD-HHmmss`. If there is nothing to
repair, apply returns `{ applied: true, repairs: [], backupFile: null }` without writing a backup.

- [ ] **Step 1: Write the failing tests:**
  - `dry run lists repairs and writes nothing`: status 200, `applied: false`, `backupFile: null`, the row is
    unchanged, and no `backups` folder exists.
  - `apply writes a backup first, then repairs`: `backupFile` matches `/^receipts-\d{8}-\d{6}\.db$/`, the file exists
    and opens with better-sqlite3 holding the **garbled** value, and the live row is repaired.
    `GET /api/documents/:id` returns the Thai name.
  - `apply with nothing to repair skips the backup`.
  - `a failed backup changes nothing`: `backupDir` points at an existing **file** (so `mkdirSync` fails) → 500
    `INTERNAL`, and the row is still garbled.
  - `the response never contains the data directory path`: `JSON.stringify(body)` does not include the temp dir.
- [ ] **Step 2:** Run `npx vitest run server/test/maintenance.test.ts`. Expected: FAIL (404 on the new route).
- [ ] **Step 3:** Implement and wire the deps through `buildApp`, `index.ts` and `makeTestEnv`.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit `feat: add a maintenance endpoint to repair garbled file names`.

### Task 4: Maintenance tab: check, then fix

**Files:**

- Modify: `client/src/api.ts` (`maintenanceApi.checkFileNames()` → dry run, `maintenanceApi.repairFileNames()` →
  apply; both return `NameRepairReportDTO`)
- Create: `client/src/pages/settings/FileNameRepair.tsx` (rendered as a second section in `MaintenanceTab.tsx`)
- Test: `client/src/pages/settings/FileNameRepair.test.tsx`, `client/src/api.test.ts`

**Interfaces:**

- Consumes: the route from Task 3.

Behaviour:

- "Check file names" (secondary, `ScanSearch` icon) calls `checkFileNames`.
- With 0 repairs, show "No garbled file names found." in a `role="status"` paragraph.
- With repairs, list up to 10 as `<before> → <after>`. The before text is muted and struck through; the after text is
  normal. Both truncate with a `title` tooltip. When there are more, add "and {n} more". Then show the primary button
  "Fix {n} file names".
- That button opens `ConfirmDialog` (copy from Global Constraints). Confirm calls `repairFileNames`, shows the result
  sentence in the status paragraph, and clears the list. An error shows inside the dialog through `errorMessage`.

- [ ] **Step 1: Write the failing tests** (plain assertions, no jest-dom):
  - `api: checkFileNames posts with dryRun=1; repairFileNames posts without it`.
  - `shows "No garbled file names found." when nothing would change`.
  - `lists the first 10 repairs and "and 2 more" for 12`.
  - `Fix asks for confirmation, then reports the backup file`: the status reads
    "Fixed 12 file names. Backup saved as receipts-20261215-204800.db.".
  - `a failed fix shows the error in the dialog and keeps the list`.
- [ ] **Step 2:** Run `npx vitest run client/src/pages/settings client/src/api.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit `feat(client): check and fix garbled file names from Settings`.

### Task 5: Docs and full CI

**Files:**

- Modify: `docs/ROADMAP.md`, `e2e/ui-quality.spec.ts` (move "Repair garbled file names" from Backlog to Shipped)
- Modify: `CLAUDE.md` (one line under Architecture: backups of `receipts.db` go to `DATA_DIR/db/backups/`, and the
  repair is a manual maintenance action)

- [ ] **Step 1:** Add `['settings maintenance', '/settings/maintenance']` to the route list in
      `e2e/ui-quality.spec.ts` (today it covers `/settings` and `/settings/categories` only). Run
      `npm run build && npx playwright test e2e/ui-quality.spec.ts`. Expected: PASS. No new e2e spec: a garbled name
      can't be created through the UI any more, so the route tests carry the behaviour.
- [ ] **Step 2:** Regenerate the visual baselines with `npm run test:visual:update` only if a settings snapshot
      changed (the visual spec captures `/settings/maintenance`). Review the PNGs.
- [ ] **Step 3:** Run the full CI list: `npm run lint`, `npm run format:check`, `npm run typecheck`,
      `npm run test:coverage`, `npm run build`, `npm run test:e2e`. Expected: all green, coverage ≥ 80%.
- [ ] **Step 4:** Commit `docs: note file name repair and database backups`.

## After merge: running it on the NAS

1. Deploy, then open Settings → Maintenance → **Check file names** and read the list.
2. **Fix {n} file names.** Note the backup file name it reports.
3. To undo: stop the container, delete `DATA_DIR/db/receipts.db-wal` and `DATA_DIR/db/receipts.db-shm` if they exist
   (the database runs in WAL mode, and stale WAL frames would be replayed into the restored file), copy
   `DATA_DIR/db/backups/<backup>.db` over `DATA_DIR/db/receipts.db`, and start it again. This also undoes anything
   edited after the fix, so do it straight away if at all.
4. Delete old backups by hand once you're satisfied; nothing removes them automatically.
