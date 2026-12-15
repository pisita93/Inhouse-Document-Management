# File Versioning Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a user replace a document's file from the Detail page while every earlier file stays downloadable.

**Architecture:** The `documents` row keeps describing the current file. Replaced files are archived as rows in a
new `document_file_versions` table, and their bytes stay on disk under a new per-file **stem** (a UUID). The
version methods live in a new `fileVersionsRepo.ts`, because `documentsRepo.ts` is already 429 lines. On the client,
a `ReplaceFile` component (button, file picker and dialog) and a `FileVersions` panel are added to the Detail page.
Both reuse the UI-polish building blocks.

**Tech Stack:** Express, better-sqlite3, multer (memory storage), file-type, Zod, React 18, Vitest + supertest,
Testing Library, Playwright.

**Spec:** [`docs/superpowers/specs/2026-12-15-file-versioning-design.md`](../specs/2026-12-15-file-versioning-design.md)

## Global Constraints

- Keep every version. Nothing is deleted automatically, and a single version can never be deleted.
- A replacement goes through the same checks as a new upload: MIME allowlist, `sniffOrThrow`, 4 GB limit
  (`MAX_FILE_SIZE`).
- A replacement file is written as `<newUuid>.<ext>` in the **document's** `created_at` `YYYY/MM` folder. The file
  store is always addressed by the stem of `filename`, never by the document id.
- `replaced_by` stays `NULL` (there is no auth yet).
- Errors: `404 NOT_FOUND` (document or version), `400 VALIDATION` (no file), `415 UNSUPPORTED_MEDIA_TYPE`,
  `413 FILE_TOO_LARGE`, `410 FILE_GONE` (missing on disk, including archived files).
- File responses (current and archived) send `Cache-Control: no-cache`.
- Client: no inline styles (lint rule), Lucide icons, `--dms-*` tokens, copy exactly as quoted in the tasks.
- Every task ends with `npm run lint`, `npm run typecheck`, and the task's own tests passing. The final task runs the
  whole CI check list.

### Decisions this plan makes where the spec is silent or out of date

1. **`GET /:id/versions` returns `{ items: FileVersionDTO[] }`**, not a bare array. This matches `/revisions`,
   `/categories` and `/tags`.
2. **No overflow menu.** The spec says Replace file "moves into the same overflow menu as Delete" on narrow screens,
   but the UI polish shipped Delete as a danger-ghost button and no menu. The header actions already wrap, so
   Replace file is just one more header button.
3. **`v<n> ·` in the metadata File row only when there is more than one version**, the same rule that hides the
   Versions panel.
4. **No special response for concurrent replacements.** better-sqlite3 transactions are synchronous in one Node
   process, so two replacements can't interleave. `UNIQUE(document_id, version_no)` stays as a safety net, and any
   failure there takes the normal "DB failure after file write" path: unlink the new file, then `next(err)`.
5. **Downloads of non-ASCII file names are fixed here.** `Content-Disposition` currently embeds `originalName`
   directly. Node rejects any character above U+00FF (`ERR_INVALID_CHAR`), so **downloading a Thai-named file
   returns 500 today**. Task 3 replaces this with an RFC 6266 header that has an ASCII fallback and
   `filename*=UTF-8''…`.
6. **After a failed or cancelled upload, the dialog stays open.** Cancelling shows "Upload cancelled. Nothing was
   changed." in the dialog, and "Choose another file" re-opens the file picker.

## Review Focus

1. **Thai or other non-ASCII file names** must download, both current and archived. Today they return 500. Test in
   Task 3.
2. **A document uploaded in an earlier month.** The replacement must land in the document's `created_at` folder and
   still download after the month changes. Test in Task 4.
3. **An archived file deleted from disk by hand** returns `410 FILE_GONE` on download, while the versions list still
   loads. Test in Task 5.
4. **Replacing a file with one of the same name** (`invoice.pdf` → `invoice.pdf`) still archives v1, records a
   `file` revision, and the preview cache-busts by version number. Tests in Task 2 and Task 9.
5. **Picking an unsupported file** (`.exe`) in the Replace picker shows the shared "This file type isn't supported."
   message in the dialog without sending a request. Test in Task 9.

---

### Task 1: Migration 006

**Files:**

- Create: `migrations/006_document_file_versions.sql`
- Test: `server/test/migrations.test.ts`

**Interfaces:**

- Produces: table `document_file_versions` exactly as in the spec's "Data model" section, plus
  `CREATE INDEX idx_file_versions_doc ON document_file_versions(document_id, version_no);`

- [ ] **Step 1: Write the failing tests** in `migrations.test.ts`:
  - `'006 creates document_file_versions with a unique (document_id, version_no)'`: after `runMigrations`, insert a
    document and two archive rows with the same `(document_id, version_no)`. The second insert throws
    `/UNIQUE constraint failed/`.
  - `'006 applies to a database that already has documents and leaves them untouched'`: copy `001`–`005` into a temp
    folder and call `runMigrations(db, tempDir)`, insert a document, run all migrations, and the
    document row `toEqual` its previous value.
  - `'deleting a document cascades to its archived versions'`: insert a document and one archive row, delete the
    document, and `SELECT COUNT(*)` returns 0.
- [ ] **Step 2:** `npx vitest run server/test/migrations.test.ts`. Expect FAIL (`no such table`).
- [ ] **Step 3:** Write the migration SQL from the spec, plus the index.
- [ ] **Step 4:** Run the tests again. Expect PASS.
- [ ] **Step 5:** Commit `feat: add document_file_versions migration`.

### Task 2: `fileVersionsRepo` and the shared DTO

**Files:**

- Create: `server/src/db/fileVersionsRepo.ts`
- Modify: `shared/schemas.ts` (add after `RevisionDTOSchema`)
- Test: `server/test/fileVersionsRepo.test.ts` (use the setup pattern from `documentsRepo.test.ts`)

**Interfaces:**

- Consumes: `createDocumentsRepo(db).insertWithRelations` and `getById` (test setup only).
- Produces:

```ts
// shared/schemas.ts
export const FileVersionDTOSchema = z.object({
  versionNo: z.number().int().min(1),
  originalName: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  uploadedAt: z.string(),
  isCurrent: z.boolean(),
});
export type FileVersionDTO = z.infer<typeof FileVersionDTOSchema>;

// server/src/db/fileVersionsRepo.ts
export interface StoredFile {
  filename: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
}
export interface ArchivedVersion extends StoredFile {
  versionNo: number;
  replacedAt: string;
}
export function createFileVersionsRepo(db: DB): {
  /** Returns the new current version number, or null if the document doesn't exist. */
  replaceFile(
    documentId: string,
    next: StoredFile,
    replacedAt: string,
  ): { versionNo: number } | null;
  listVersions(documentId: string): FileVersionDTO[]; // newest first, current included
  getVersion(documentId: string, versionNo: number): ArchivedVersion | null; // archive rows only
  archivedFilenames(documentId: string): string[];
  allFileStems(): string[]; // documents.filename + document_file_versions.filename, extension stripped
};
export type FileVersionsRepo = ReturnType<typeof createFileVersionsRepo>;
```

- [ ] **Step 1: Write the failing tests:**
  - `'replaceFile archives the current file, updates the document and records a file revision'`: insert a doc with
    `originalName 'a.jpg'`, then `replaceFile(id, { filename: 'n1.pdf', originalName: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 9 }, T1)`
    returns `{ versionNo: 2 }`. `getById` shows the four new file columns. `getVersion(id, 1)` returns the old
    columns with `replacedAt: T1`. `documentsRepo.getRevisions(id)[0]` has `field: 'file'`, `oldValue: 'a.jpg'`,
    `newValue: 'a.pdf'`.
  - `'replaceFile numbers versions v1 → v2 → v3'`: the second replacement returns `{ versionNo: 3 }`.
  - `'replaceFile with the same original name still archives and records a revision'` (Review Focus 4).
  - `'replaceFile returns null for an unknown document and writes nothing'`.
  - `'replaceFile rolls back every step when one fails'`: insert an archive row with `version_no = 1` by hand first,
    so the archive insert hits the UNIQUE constraint. `replaceFile` throws, and the document columns and revision
    count are unchanged.
  - `'listVersions returns newest first with isCurrent and derived uploadedAt'`: with a doc created at T0 and
    replaced at T1 and T2, the result is `[v3 current uploadedAt T2, v2 uploadedAt T1, v1 uploadedAt T0]`.
  - `'listVersions of a never-replaced document is one current version'`.
  - `'allFileStems includes archived stems'` and `'archivedFilenames lists only archive rows'`.
- [ ] **Step 2:** `npx vitest run server/test/fileVersionsRepo.test.ts`. Expect FAIL (module not found).
- [ ] **Step 3:** Implement. Run `replaceFile` as one `db.transaction`: read the documents row, take `COUNT(*)` of
      the archive rows, insert the archive row with `version_no = count + 1`, `UPDATE documents SET filename, original_name, mime_type, size_bytes`,
      then insert the revision row the same way `documentsRepo.update` does (`changed_by` NULL, `changed_at = replacedAt`).
      `uploadedAt` for version _k_ is `documents.created_at` when _k_ = 1, otherwise the `replaced_at` of
      _k_ − 1.
- [ ] **Step 4:** Run the tests again, plus `npx vitest run shared`. Expect PASS.
- [ ] **Step 5:** Commit `feat: add file versions repository`.

### Task 3: Serve files by stem, with safe headers

**Files:**

- Modify: `server/src/storage/fileStore.ts` (rename the parameter `id` → `stem` in every function; add
  `splitFilename`)
- Create: `server/src/routes/fileResponse.ts`
- Modify: `server/src/routes/documents.ts` (`GET /:id/file`)
- Test: `server/test/fileStore.test.ts`, `server/test/fileResponse.test.ts`,
  `server/test/detail-and-download.test.ts`

**Interfaces:**

- Produces:

```ts
// fileStore.ts
export function splitFilename(filename: string): { stem: string; ext: string }; // 'ab.pdf' → { stem: 'ab', ext: 'pdf' }

// fileResponse.ts
export function contentDisposition(kind: 'inline' | 'attachment', fileName: string): string;
export interface StoredFileRef {
  filename: string;
  originalName: string;
  mimeType: string;
  createdAt: string;
}
/** Throws ApiError(410, 'FILE_GONE') if missing; otherwise sets headers and pipes the bytes. */
export function sendStoredFile(
  res: Response,
  store: FileStore,
  file: StoredFileRef,
  kind: 'inline' | 'attachment',
): void;
```

- [ ] **Step 1: Write the failing tests:**
  - `splitFilename('3f2a.pdf')` → `{ stem: '3f2a', ext: 'pdf' }`; `splitFilename('x.tar.gz')` →
    `{ stem: 'x.tar', ext: 'gz' }`.
  - `contentDisposition('attachment', 'a "b".pdf')` → `attachment; filename="a b.pdf"; filename*=UTF-8''a%20%22b%22.pdf`.
  - `contentDisposition('inline', 'ใบเสนอราคา.pdf')`: the plain `filename="…"` part is pure ASCII (non-ASCII
    becomes `_`), and `filename*=UTF-8''%E0%B9%83…` round-trips through `decodeURIComponent`.
  - Route test `'downloads a file with a Thai original name'` (Review Focus 1): upload with
    `originalname 'ใบเสนอราคา.pdf'`, `GET /:id/file`, expect 200 and the original bytes. **This fails with 500
    today.**
  - Route test `'serves the file by the stem of filename, not the document id'`: insert a row through the repo with
    `filename: '<otherUuid>.pdf'` and write the bytes with `store.write(otherUuid, 'pdf', createdAt, bytes)`, then
    `GET` returns those bytes.
  - Route test `'file responses send Cache-Control: no-cache'`.
- [ ] **Step 2:** Run the three test files. Expect FAIL.
- [ ] **Step 3:** Implement. Build the ASCII fallback with `name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '')`
      and the extended value with `encodeURIComponent`, also escaping `'()*`. `sendStoredFile` sets `Content-Type`,
      `Content-Disposition` and `Cache-Control: no-cache`, then pipes `store.openStream`. Rewrite `GET /:id/file`
      to use `splitFilename(dto.filename)` and `sendStoredFile`, keeping `?inline=1` → `'inline'`. Update the
      `POST /` unlink call to use names consistent with stems (no behaviour change).
- [ ] **Step 4:** Run the tests again, plus `npx vitest run server`. Expect PASS.
- [ ] **Step 5:** Commit `fix: serve files by stem and encode non-ASCII download names`.

### Task 4: `POST /api/documents/:id/file` (replace)

**Files:**

- Modify: `server/src/routes/documents.ts`, `server/src/app.ts` (add `fileVersionsRepo: FileVersionsRepo` to
  `AppDeps` and pass it to `documentsRouter` and `maintenanceRouter`), `server/src/index.ts`,
  `server/test/helpers.ts` (build it and return it from `makeTestEnv`)
- Test: `server/test/replaceFile.test.ts`

**Interfaces:**

- Consumes: `FileVersionsRepo.replaceFile` (Task 2), `splitFilename` (Task 3), `uploadMiddleware`, `sniffOrThrow`,
  `multerErrorAsApiError`.
- Produces: `POST /api/documents/:id/file` (multipart field `file`) → `200` with the updated `DocumentDTO`.

- [ ] **Step 1: Write the failing tests** (supertest through `makeTestEnv`):
  - `'replaces the file and returns the updated document'`: upload a PNG, replace it with `PDF_MIN` as `new.pdf`.
    Expect 200, `originalName 'new.pdf'`, `mimeType 'application/pdf'`, and `GET /:id/file` returns the PDF bytes.
  - `'keeps the old file on disk as version 1'`: after the replacement, the old stem's file still `exists`.
  - `'replacing with a different format is allowed'` (PNG → PDF is covered above; add WAV → MP3).
  - `'writes the replacement into the document's created_at folder'` (Review Focus 2): insert a doc through the
    repo with `createdAt '2025-01-10T…'` and its file under `2025/01`, replace it, and check that the new file's
    `store.derivePath(stem, ext, '2025-01-10…')` exists and the `GET` succeeds.
  - `'404 for an unknown document, without reading the body'`.
  - `'400 VALIDATION without a file'`, `'415 for an unsupported file'` (for example, a text body named `x.exe`).
  - `'unlinks the new file when the database update fails'`: replace `env.fileVersionsRepo.replaceFile` with a
    `vi.spyOn` that throws. Expect 500 and no new file left in the document's folder.
- [ ] **Step 2:** `npx vitest run server/test/replaceFile.test.ts`. Expect FAIL (404 route).
- [ ] **Step 3:** Implement the route following the spec's "replace flow" steps 1–5. The existence check uses
      `repo.getById` **before** calling `uploadMiddleware`. Use the new stem `uuidv4()`, and write to
      `doc.createdAt`'s folder with `new Date().toISOString()` as `replacedAt`. If `replaceFile` returns `null`
      (the document was deleted mid-upload), unlink the file and throw 404.
- [ ] **Step 4:** Run the tests again, plus `npx vitest run server`. Expect PASS.
- [ ] **Step 5:** Commit `feat: replace a document's file`.

### Task 5: Version list and archived download

**Files:**

- Modify: `server/src/routes/documents.ts`
- Test: `server/test/fileVersions.routes.test.ts`

**Interfaces:**

- Produces: `GET /api/documents/:id/versions` → `{ items: FileVersionDTO[] }`, and
  `GET /api/documents/:id/versions/:n/file` (optional `?inline=1`).

- [ ] **Step 1: Write the failing tests:**
  - `'lists versions newest first'`: after two replacements, `items.map(v => v.versionNo)` is `[3, 2, 1]` and only
    `items[0].isCurrent` is true.
  - `'downloads an archived version with its original bytes and name'`: `GET /versions/1/file` returns the first
    upload's bytes, `Content-Disposition` contains the v1 `originalName`, and the response has
    `Cache-Control: no-cache`.
  - `'redirects the current version to the current file URL'`: `GET /versions/3/file` → 302 with
    `Location: /api/documents/<id>/file`, keeping `?inline=1` when it was given.
  - `'404 for an unknown version, a non-numeric version, or an unknown document'` (`/versions/9/file`,
    `/versions/abc/file`, an unknown id).
  - `'410 FILE_GONE when an archived file is missing on disk, while the list still loads'` (Review Focus 3).
- [ ] **Step 2:** Run the tests. Expect FAIL.
- [ ] **Step 3:** Implement. Parse `n` with `/^\d+$/`, otherwise 404. Get the current version number from
      `listVersions(id)[0].versionNo`. Archived versions are served with `sendStoredFile` and the **document's**
      `createdAt`.
- [ ] **Step 4:** Run the tests again. Expect PASS.
- [ ] **Step 5:** Commit `feat: list and download file versions`.

### Task 6: Delete removes every version, and the sweep keeps them

**Files:**

- Modify: `server/src/routes/documents.ts` (`DELETE /:id`), `server/src/routes/maintenance.ts`,
  `server/src/db/documentsRepo.ts` (remove `allIds` once nothing uses it)
- Test: `server/test/delete.test.ts`, `server/test/maintenance.test.ts`

- [ ] **Step 1: Write the failing tests:**
  - `delete.test.ts`, `'deleting a document removes the current and every archived file'`: replace twice, then
    delete. None of the three stems `exists`.
  - `maintenance.test.ts`, `'sweep keeps archived version files'`: replace once, sweep with
    `ORPHAN_SWEEP_MIN_AGE_MS=0`. `removed` is 0 and the archived file still exists.
- [ ] **Step 2:** Run both test files. Expect FAIL.
- [ ] **Step 3:** In `DELETE`, read `archivedFilenames(id)` **before** `repo.delete`, then unlink the current file and
      every archived file with `splitFilename`. In the sweep, use `new Set(deps.fileVersionsRepo.allFileStems())`.
      Remove `allIds` and its tests if nothing else references it (check with grep).
- [ ] **Step 4:** Run `npx vitest run server`. Expect PASS.
- [ ] **Step 5:** Commit `feat: delete and sweep account for archived file versions`.

### Task 7: Client API

**Files:**

- Modify: `client/src/api.ts`, `client/src/types.ts` (re-export `FileVersionDTO`)
- Test: `client/src/api.test.ts`

**Interfaces:**

- Consumes: `xhrUpload<T>(url, FormData, { onProgress, signal })`.
- Produces, on the `api` object:

```ts
replaceFile(id: string, file: File, opts?: UploadOptions): Promise<DocumentDTO>; // POST /api/documents/:id/file, field 'file'
listVersions(id: string): Promise<{ items: FileVersionDTO[] }>;
versionFileUrl(id: string, versionNo: number, opts?: { inline?: boolean }): string; // /api/documents/:id/versions/:n/file[?inline=1]
```

- [ ] **Step 1: Write the failing tests:** `replaceFile` posts a FormData with `file` to the right URL through the
      mocked XHR (follow the existing `upload` tests). It forwards `onProgress` events and rejects with
      `code: 'ABORTED'` when the signal aborts. `listVersions` GETs `/api/documents/d1/versions`. `versionFileUrl`
      builds the URL with and without `inline`.
- [ ] **Step 2:** `npx vitest run client/src/api.test.ts`. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the tests again. Expect PASS.
- [ ] **Step 5:** Commit `feat(client): add file version API calls`.

### Task 8: `FileVersions` panel

**Files:**

- Create: `client/src/components/FileVersions.tsx`, `client/src/components/file-versions.css`
- Test: `client/src/components/FileVersions.test.tsx`

**Interfaces:**

- Consumes: `api.fileUrl`, `api.versionFileUrl`, `FileTypeIcon`, `formatBytes`, `formatDateTime`.
- Produces:
  `export function FileVersions(props: { documentId: string; versions: FileVersionDTO[] }): JSX.Element | null`

- [ ] **Step 1: Write the failing tests:**
  - `'renders nothing for a single version'`.
  - `'lists versions newest first with a Current badge'`: each row shows `v3`, the name, the size and the date. The
    current row contains the text `Current`.
  - `'download buttons have accessible names'`: `getByRole('link', { name: 'Download version 2 (invoice.jpg)' })`
    has `href` set to `versionFileUrl(id, 2)`, and the current version's link uses `fileUrl(id)`.
  - `'collapses after 5 versions'`: with 7 versions, 5 rows show and the button reads `Show all 7 versions`.
    Clicking it shows all 7.
  - `'long names keep the full name in a tooltip'`: the name element has `title` set to the full name.
- [ ] **Step 2:** Run the tests. Expect FAIL.
- [ ] **Step 3:** Implement. It's a `<section aria-labelledby>` with an `h2` "Versions" in `dms-section-title`, and
      a list of rows. The version number uses `dms-mono`, the badge is a `dms-chip`, and the download is an
      icon-only link with `Download` and `aria-label`. Truncate the name with CSS (`text-overflow: ellipsis`).
- [ ] **Step 4:** Run the tests again. Expect PASS.
- [ ] **Step 5:** Commit `feat(client): add file versions panel`.

### Task 9: Replace file on the Detail page

**Files:**

- Create: `client/src/pages/detail/ReplaceFile.tsx`
- Modify: `client/src/pages/DocumentDetailPage.tsx`, `client/src/pages/detail/MetadataList.tsx` (add an optional
  `versionNo?: number` prop), `client/src/pages/detail/detail.css`
- Test: `client/src/pages/detail/ReplaceFile.test.tsx`, `client/src/pages/DocumentDetailPage.test.tsx`

**Interfaces:**

- Consumes: `api.replaceFile`, `api.listVersions`, `FileVersions` (Task 8), `ConfirmDialog`, `UploadProgress`,
  `isAcceptedFileName`, `ACCEPT_ATTRIBUTE`, `errorMessage`, `formatBytes`, `FileTypeIcon`.
- Produces:
  `export function ReplaceFile(props: { doc: DocumentDTO; currentVersionNo: number; onReplaced: (updated: DocumentDTO) => void }): JSX.Element`.
  It renders the header button, the hidden `<input type="file" accept={ACCEPT_ATTRIBUTE}>` and the dialog.

Copy (exact):

| Where                                       | Text                                                            |
| ------------------------------------------- | --------------------------------------------------------------- |
| Header button                               | `Replace file` (secondary, `FileUp` icon)                       |
| Dialog title / confirm button               | `Replace file?` / `Replace`                                     |
| Dialog body sentence                        | `The current file is kept as version {n}.`                      |
| Format-change note (neutral, not a warning) | `The new file is a different format ({old kind} → {new kind}).` |
| After cancelling an upload                  | `Upload cancelled. Nothing was changed.`                        |
| Re-pick button inside the dialog            | `Choose another file`                                           |
| Live region on success                      | `File replaced. Version {n} is now current.`                    |

- [ ] **Step 1: Write the failing tests** (`ReplaceFile.test.tsx`; mock `api`):
  - `'choosing a file opens the dialog with the current and new file'`: the dialog
    (`getByRole('alertdialog', { name: 'Replace file?' })`) shows both names and sizes, `The current file is kept as version 1.`,
    and focus is on Cancel.
  - `'shows the format-change note only when the format differs'`.
  - `'rejects an unsupported file without calling the API'` (Review Focus 5): pick `x.exe`, the dialog shows
    `This file type isn't supported.`, and `api.replaceFile` was not called.
  - `'Replace uploads with progress and reports the result'`: `api.replaceFile` resolves. During the upload a
    `<progress>` is visible. Afterwards `onReplaced` is called with the DTO and the dialog closes.
  - `'Cancel upload aborts and keeps the dialog open with a notice'`: the passed `signal.aborted` is true, and
    `Upload cancelled. Nothing was changed.` is shown.
  - `'a server error shows inline and Choose another file re-opens the picker'`: reject with
    `code: 'FILE_TOO_LARGE'`. Expect the shared message in the dialog, and clicking `Choose another file` calls the
    input's `click`.
  - `'focus returns to Replace file when the dialog closes'`.
  - In `DocumentDetailPage.test.tsx`:
    - `'shows the Versions panel and v-number in the File row when there are several versions'`.
    - `'after a replacement it reloads versions and history, announces the new version, and cache-busts the preview'`
      (the preview `src` contains `v=2`) (Review Focus 4).
- [ ] **Step 2:** Run both test files. Expect FAIL.
- [ ] **Step 3:** Implement `ReplaceFile`. Its states are `idle | confirming | uploading | error`. The `AbortController`
      lives in a ref. While uploading, `ConfirmDialog` gets `busy`, and `UploadProgress` in its children provides
      Cancel upload. In the page: - load `api.listVersions(id)` alongside the revisions; - `currentVersionNo` is `versions.find(v => v.isCurrent)?.versionNo ?? 1`; - place `ReplaceFile` after Download in the header actions; - render `<FileVersions>` between Details and History; - pass `cacheKey={currentVersionNo}` to `DocumentPreview` and `versionNo` to `MetadataList`; - `onReplaced` sets the DTO, reloads versions and revisions, and sets the status message.

      `MetadataList` renders `v{n} · ` before the name when `versionNo > 1`.

- [ ] **Step 4:** Run the tests again, plus `npx vitest run client`. Expect PASS.
- [ ] **Step 5:** Commit `feat(client): replace a document's file from the Detail page`.

### Task 10: E2E, screenshots and docs

**Files:**

- Create: `e2e/file-versioning.spec.ts`
- Modify: `e2e/ui-quality.spec.ts` (add a replaced document to the axe and overflow routes),
  `e2e/visual.spec.ts-snapshots/*` (regenerate; the header gains a button), `docs/ROADMAP.md` (move the item to
  Shipped), `CLAUDE.md` (add a one-line note under Architecture: stored files are addressed by the stem of
  `filename`; archived versions are in `document_file_versions` / `fileVersionsRepo.ts`)

- [ ] **Step 1: Write the e2e tests:**
  - `'replace a file and download the original version'`: upload `sample.pdf` as "Versioned doc", then Replace file
    with a PNG fixture (create `e2e/fixtures/sample.png` if it doesn't exist). Confirm, and check that the preview
    shows an `img`, the Versions panel lists `v2` (Current) and `v1`, and downloading v1 gives
    `suggestedFilename() === 'sample.pdf'`. History contains `File replaced`.
  - `'replace a file using only the keyboard'`: Tab to Replace file, press Enter, set files on the `filechooser`,
    check focus is on Cancel, Tab to Replace, press Enter, and the status announces version 2.
- [ ] **Step 2:** Run `npm run build && npx playwright test e2e/file-versioning.spec.ts`. Expect PASS on chromium and
      firefox.
- [ ] **Step 3:** Run `npm run test:visual:update` (Docker). Review the changed PNGs: only the header should differ.
- [ ] **Step 4:** Update `ROADMAP.md` and `CLAUDE.md`. Run the full CI list: `npm run lint`, `format:check`,
      `typecheck`, `test:coverage` (≥ 80%), `build`, `test:e2e`.
- [ ] **Step 5:** Commit `test(e2e): cover file versioning; docs: mark versioning shipped`, then open the PR.
