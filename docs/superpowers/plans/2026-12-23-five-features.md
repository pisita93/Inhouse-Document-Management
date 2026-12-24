# Duplicates, Office Files, Several Documents, Phone Scans, Permissions — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Warn about files stored already, accept Office files, change or download many documents at once, scan papers with a phone, and limit who sees what.

**Architecture:** Five parts, each its own branch, PR and release. Part 1 stores a SHA-256 for each current file. Part 2 widens the file check. Part 3 adds two routes and a selection on the Documents page. Part 4 is client only: photos become one PDF that enters the existing upload. Part 5 adds a role and restricted categories; every read of documents then needs a `Viewer`, so the compiler finds a forgotten one.

**Tech Stack:** Express, better-sqlite3, Zod, React 18, Vitest, Playwright. New: `yazl` 3.3 (Part 3, server) and `@cantoo/pdf-lib` 2.11 (Part 4, client, loaded only when a PDF is made; the original `pdf-lib` has had no release since 2021).

**Spec:** `docs/superpowers/specs/2026-12-23-five-features-design.md`

## Global Constraints

- No other new runtime dependencies. Check both libraries' current documentation before using them.
- 100 documents per selection; 30 pages per scan, 2,400 px on the long side, JPEG quality 0.8; 20 tags per document.
- Migrations take the next free number when they are built. The names below assume this order: 010, then 011.
- Client: `--dms-*` tokens, no inline styles, Lucide icons, `ConfirmDialog` for destructive actions, `lib/format.ts`, `lib/errors.ts`. Buttons without text name the document.
- Every query that shows documents leaves out rows with `deleted_at`.
- This PC blue-screens under full CPU load: every vitest command includes `--maxWorkers=4 --minWorkers=1`. A run counts only if every test file is reported.
- Each part ends with ("finish the part"): lint, format:check, typecheck, coverage (≥ 80%), build, Playwright on both browsers, updated screenshots if a page changed, new pages and states in `e2e/ui-quality.spec.ts`, README, CLAUDE.md and ROADMAP, and one independent review. Ask the owner before each push and merge.

## Review Focus

1. The same file sent twice at the same moment, or sent again after a lost answer. One document, not two. Test in Task 1.
2. A file over 2 GB: Node refuses to hash it in one call, and hashing must not freeze the server. Test in Task 1, and one real 2.5 GB upload at the end of Part 1.
3. A photo taken sideways: phones store the turn separately, and the PDF must show it upright. Test in Task 9.
4. A restricted document reached by a way nobody thought of (old link, file address, version, history, ZIP, tag counts, duplicate warning). Test in Task 12.
5. A restricted category deleted while it has documents, some of them only in the recycle bin. They must not become visible. Test in Task 11.
6. Access taken away while a large file is still being uploaded or replaced. Refused, and no file is left behind. Test in Task 12.

---

## Part 1 — Files stored already (branch `feat/duplicate-files`)

### Task 1: Refuse a duplicate

**Files:** Create `migrations/010_file_hash.sql`, `server/src/storage/fileHash.ts`. Modify `server/src/db/documentsRepo.ts`, `server/src/db/fileVersionsRepo.ts`, `server/src/routes/documents.ts`, `shared/schemas.ts`. Test: `server/test/duplicates.test.ts`, `server/test/fileHash.test.ts`.

**Interfaces:**

```sql
ALTER TABLE documents ADD COLUMN file_hash TEXT; -- SHA-256 (hex) of the current file; NULL = not read yet
CREATE INDEX idx_documents_file_hash ON documents(file_hash);
```

```ts
// fileHash.ts: 64 MB at a time, with a turn for other requests between chunks
export async function hashBuffer(bytes: Buffer, chunkBytes?: number): Promise<string>;
export async function hashStream(stream: NodeJS.ReadableStream): Promise<string>;
// documentsRepo: DocumentRowInput gains fileHash: string
findByHash(hash: string): { id: string; documentName: string } | null; // oldest, not deleted
// fileVersionsRepo.replaceFile: `next` becomes StoredFile & { fileHash: string }
// DocumentCreateSchema gains allowDuplicate: z.boolean().optional() (never stored)
```

- `POST /api/documents`: 409 `DUPLICATE_FILE` with `fields: { documentId, documentName }`, unless `allowDuplicate`.
- `POST /api/documents/:id/file`: 409 `SAME_FILE` when the document already has this file. Another document's file is accepted.

- [x] **Step 1: Failing tests:**
  - The second upload of the same bytes under another name: 409 with the first document's id and name, one row, one file on disk. With `allowDuplicate: true`: 201.
  - Two identical uploads sent together (`Promise.all`): one 201, one 409, one file on disk.
  - Not a duplicate: the first document is in the recycle bin; the bytes match only an older version; one byte differs.
  - After a replacement the new bytes are a duplicate and the old ones aren't. Replacing with the same bytes: 409, no new version, no history row, no new file. Two identical replacements sent together make one new version.
  - `hashBuffer(bytes, 3)` equals `crypto`'s hash of the whole for 0, 1, 3 and 10 bytes; a `setImmediate` callback runs before a hash of several chunks ends. `hashStream` gives the same.
- [x] **Step 2:** Run `npx vitest run server/test/duplicates.test.ts server/test/fileHash.test.ts --maxWorkers=4 --minWorkers=1`. Expected: FAIL.
- [x] **Step 3: Implement.** Hash before writing, and look for a duplicate then. Look again after `store.write`, directly before the insert with no `await` between, and unlink the new file if there is one now.
- [x] **Step 4:** Expected: PASS. Then run all of `server`. Tests that store the same fixture twice on purpose send `allowDuplicate: true`; no assertion is weakened.
- [x] **Step 5:** Commit `feat(server): refuse a file that is stored already`.

### Task 2: Read the files stored earlier

**Files:** Create `server/src/storage/hashBackfill.ts`. Modify `server/src/db/documentsRepo.ts`, `server/src/start.ts`. Test: `server/test/hashBackfill.test.ts`, `server/test/start.test.ts`.

**Interfaces:**

```ts
// documentsRepo, documents in the recycle bin included
nextUnhashed(afterRowid: number): { rowid: number; id: string; filename: string; createdAt: string } | null;
setHash(id: string, filename: string, hash: string): boolean; // only if it is still the current file
// hashBackfill.ts
export function startHashBackfill(deps: { repo: DocumentsRepo; store: FileStore }): {
  stop(): void;
  done: Promise<number>; // how many were read; never rejects
};
```

- [x] **Step 1: Failing tests:** every document without a hash gets one, one file at a time; a missing file is logged, skipped and doesn't end the run; a file replaced while it is read keeps the new file's hash; after `stop()` nothing is written; `startServer` starts it, and `stop()` ends it before the database closes.
- [x] **Step 2–4:** FAIL, implement, PASS.
- [x] **Step 5:** Commit `feat(server): read earlier files for the duplicate check`.

### Task 3: Say so on the upload page

**Files:** Create `client/src/lib/uploadErrors.ts`, `client/src/pages/upload/DuplicateNotice.tsx`. Modify `client/src/hooks/useUploadQueue.ts`, `client/src/pages/UploadPage.tsx`, `client/src/pages/upload/FileList.tsx`, `QueueActions.tsx`, `client/src/lib/errors.ts`. Tests beside each, and `e2e/duplicates.spec.ts`.

**Interfaces:**

```ts
export interface StoredCopy {
  documentId: string;
  documentName: string;
}
export function storedCopyFrom(err: unknown): StoredCopy | null; // from a DUPLICATE_FILE error
export function isAnswerLost(err: unknown, isSent: boolean): boolean; // moves here from useUploadQueue
// QueueState gains { kind: 'duplicate'; copy: StoredCopy }; QueueItem gains allowDuplicate?: boolean
// UploadQueue gains uploadAnyway(key: string, toMeta: ToMeta): Promise<void> — sends that file, and only that one
```

- [x] **Step 1: Failing tests:**
  - One file: "This file is already stored as “Lease 2026”." with a link to it (new tab) and **Upload anyway**, which sends `allowDuplicate: true` and opens the new document.
  - One file, answer lost: "The file may have arrived. Press Upload again to check: a file that is stored already isn't stored twice." The next press shows the notice above.
  - A list: the row shows the notice, the next files go on, "Try again" doesn't send it, **Upload anyway** sends only that row. "3 of 4 uploaded, 1 already stored" is announced, and the link to Documents appears.
  - `SAME_FILE` on the document's page shows "This is the file the document already has."
- [x] **Step 2–4:** FAIL, implement, PASS. e2e: upload, upload again, follow the link, upload anyway.
- [x] **Step 5:** Finish the part, with one upload of a 2.5 GB file while another page is used. Commit `feat(client): show where a file is stored already`.

---

## Part 2 — Office files (branch `feat/office-files`)

### Task 4: Accept Word, Excel and PowerPoint

**Files:** Create `server/src/lib/officeFiles.ts`, `shared/fileTypes.ts`. Modify `server/src/middleware/upload.ts`, `client/src/lib/acceptedFiles.ts`, `client/src/components/Dropzone.tsx` (hint), `client/src/components/ui/FileTypeIcon.tsx`, `client/src/lib/errors.ts`. Test: `server/test/sniff.test.ts`, `acceptedFiles.test.ts`, `DocumentPreview.test.tsx`, `e2e/office-files.spec.ts`; small made-up fixtures in `e2e/fixtures/`.

**Interfaces:**

```ts
// shared/fileTypes.ts: extension → MIME type, used by server and client
export const OFFICE_MIME = {
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
} as const;
// officeFiles.ts
export function officeType(
  detectedMime: string | undefined,
  originalName: string,
): { mime: string; ext: string } | null;
```

Checked on 2026-12-23 with `file-type` 19.6: it names `.docx`, `.xlsx` and `.pptx` correctly in every ZIP layout tried, reports the old formats as `application/x-cfb`, and calls `.docm` a `.docx`. So the name decides the rest:

| Contents         | Name ends in                                                | Result                                 |
| ---------------- | ----------------------------------------------------------- | -------------------------------------- |
| docx, xlsx, pptx | the new or old ending of the same program (`.docx`, `.doc`) | the type of the contents               |
| x-cfb            | `.doc`, `.xls`, `.ppt`                                      | that old format                        |
| x-cfb            | `.docx`, `.xlsx`, `.pptx`                                   | that format (it is password-protected) |
| any of these     | anything else, `.xlsm` included                             | 415                                    |

- [x] **Step 1: Failing tests:** each row of the table; a plain ZIP and a program renamed to `.xlsx`: 415; a web page named `.xls`: 415 with code `OFFICE_WEB_PAGE` and the message "This .xls file is really a web page. Open it in Excel and save it as .xlsx."; a Thai name comes back exactly in the download, with the right type; a PDF can be replaced by a `.docx`; `Report.DOCX` is accepted; the client's list and message name Word, Excel and PowerPoint and refuse `.xlsm`; the icon and label are "Word document", "Excel workbook" and "PowerPoint presentation"; the document's page offers the download.
- [x] **Step 2:** Run `npx vitest run server/test/sniff.test.ts client/src/lib/acceptedFiles.test.ts client/src/components/DocumentPreview.test.tsx --maxWorkers=4 --minWorkers=1`. Expected: FAIL.
- [x] **Step 3–4:** Implement. Expected: PASS. e2e: upload a `.docx`, find it, download it, compare the bytes.
- [x] **Step 5:** Finish the part. Ask the owner to open one real Word and one real Excel file after downloading. Commit `feat: accept Word, Excel and PowerPoint files`.

---

## Part 3 — Several documents at once (branch `feat/bulk-actions`)

### Task 5: Change several documents

**Files:** Create `server/src/routes/bulk.ts`, `server/src/db/bulkChange.ts`. Modify `server/src/app.ts` (mounted at `/api/bulk`), `shared/schemas.ts`, `client/src/api.ts`. Test: `server/test/bulk.test.ts`.

**Interfaces:**

```ts
export const BULK_MAX = 100;
export const BulkIdsSchema = z.array(z.string().uuid()).min(1).max(BULK_MAX);
export const BulkChangeSchema = z.object({
  ids: BulkIdsSchema,
  change: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('category'), categoryId: z.string().uuid().nullable() }),
    z.object({ kind: z.literal('addTags'), tagNames: z.array(TagNameSchema).min(1).max(20) }),
    z.object({ kind: z.literal('delete') }),
  ]),
});
export const BulkResultDTOSchema = z.object({
  done: z.number().int(),
  skipped: z.array(
    z.object({
      id: z.string(), // no name: the document may be one this person can't see (Part 5)
      reason: z.enum(['GONE', 'TOO_MANY_TAGS']),
    }),
  ),
});
// bulkChange.ts
export function applyBulkChange(
  deps: { db: DB; repo: DocumentsRepo },
  input: BulkChange,
  userId: string,
  at: string,
): BulkResultDTO; // one transaction
```

- [x] **Step 1: Failing tests** for `POST /api/bulk`: category set and cleared, tags added to the ones already there, delete to the recycle bin; one history row per changed document with the user's name, and none for a document that already had the value; a deleted or unknown id is skipped as `GONE` and the rest are done; a document that would pass 20 tags is skipped, unchanged; the same id twice counts once; 101 ids, no ids and a disabled category: 400; an error on the third document leaves the first two unchanged; 401 without a session.
- [x] **Step 2–4:** FAIL, implement with `repo.update` and `repo.softDelete`, PASS.
- [x] **Step 5:** Commit `feat(server): change several documents at once`.

### Task 6: Download as ZIP

**Files:** Create `server/src/lib/zipNames.ts`, `server/src/routes/zip.ts`. Modify `server/src/app.ts`, `package.json` (`yazl`, `@types/yazl`), `client/src/api.ts` (`zipUrl(ids: string[]): string`). Test: `server/test/zipNames.test.ts`, `server/test/zip.test.ts`.

**Interfaces:** `export function zipNames(docs: Array<{ documentName: string; ext: string }>): string[]`. `GET /api/bulk/zip?ids=<id>,<id>…` streams `documents-YYYYMMDD-HHmmss.zip`. Files are stored without compression: PDFs and photos don't get smaller, and the NAS stays free.

- [x] **Step 1: Failing tests:**
  - `zipNames`: Thai names stay; `< > : " / \ | ? *` and control characters become `_`; no dot or space at the end; at most 150 characters before the extension; `CON` becomes `_CON`; a second `Lease.pdf` or `lease.pdf` becomes `Lease (2).pdf`; `../x` can't leave the folder.
  - The ZIP holds each file's exact bytes, read back in the test. A file missing on disk is left out and named in `Missing files.txt`. Deleted and unknown ids are left out; if none is left, 404. More than 100 or invalid ids: 400.
  - Closing the connection halfway closes the open file, and the server goes on.
- [x] **Step 2–4:** FAIL, implement, PASS.
- [x] **Step 5:** Commit `feat(server): download several documents as a ZIP`.

### Task 7: Select on the Documents page

**Files:** Create `client/src/hooks/useSelection.ts`, `client/src/pages/browse/SelectionBar.tsx`, `client/src/pages/browse/BulkDialogs.tsx`. Modify `client/src/pages/BrowsePage.tsx`, `client/src/pages/browse/DocumentTable.tsx`, `browse.css`. Tests beside each, and `e2e/bulk.spec.ts`.

**Interfaces:**

```ts
export interface Selection {
  chosen: ReadonlyMap<string, string>; // id → name, for the messages
  isFull: boolean; // 100 chosen
  toggle(doc: Pick<DocumentDTO, 'id' | 'documentName'>): void;
  setPage(docs: Array<Pick<DocumentDTO, 'id' | 'documentName'>>, isOn: boolean): void;
  keepOnly(ids: string[]): void;
  clear(): void;
}
export function useSelection(resetKey: string): Selection; // resetKey: the filters without the page number
```

- [x] **Step 1: Failing tests:** "Select Lease 2026" and "Select all on this page" (partly checked when some are); a click on the checkbox doesn't open the document; the selection stays on the next page and goes when a filter or the search changes; at 100, the other checkboxes are off and "You can select up to 100 documents." shows; the bar says "3 selected" and has **Set category**, **Add tags**, **Download ZIP**, **Delete** and **Clear**; Delete asks "Move 3 documents to the recycle bin?"; after a change the list reloads, a status says "2 documents changed, 1 skipped: Lease 2026 was deleted by someone else.", and the skipped ones stay selected if they still exist; an error keeps the selection.
- [x] **Step 2–4:** FAIL, implement, PASS. On a phone the bar stays at the bottom of the screen without covering the last row, and checkboxes are 44 px. e2e: select on two pages, set a category, download the ZIP, delete, restore one.
- [x] **Step 5:** Finish the part. Commit `feat(client): work with several documents at once`.

---

## Part 4 — Scan with the phone (branch `feat/phone-scan`)

### Task 8: Make a PDF from photos

**Files:** Create `client/src/lib/scan/preparePage.ts`, `client/src/lib/scan/buildPdf.ts`. Modify `package.json` (`@cantoo/pdf-lib` in `devDependencies`, as React is). Test: `buildPdf.test.ts`, `preparePage.test.ts`.

**Interfaces:**

```ts
export interface ScanPage {
  key: string;
  image: Blob; // JPEG, already upright and made smaller
  width: number;
  height: number;
  turns: 0 | 1 | 2 | 3; // quarter turns to the right, chosen by the user
}
export function fitWithin(
  width: number,
  height: number,
  max: number,
): { width: number; height: number }; // never larger
export async function preparePage(photo: File): Promise<Omit<ScanPage, 'key' | 'turns'>>; // throws UnreadablePhotoError
export async function buildPdf(pages: ScanPage[], name: string): Promise<File>;
```

- [x] **Step 1: Failing tests:** `fitWithin(4032, 3024, 2400)` is 2400 × 1800, and a small photo keeps its size; `buildPdf` gives an `application/pdf` file with one page per photo in the given order, each with the photo's proportions and 842 points on the long side; `turns` 1 and 3 swap width and height; something that isn't a photo throws `UnreadablePhotoError` with its name.
- [x] **Step 2–4:** FAIL, implement, PASS. `preparePage` uses `createImageBitmap(photo, { imageOrientation: 'from-image' })` and closes each bitmap at once. `buildPdf` imports the library with `import()`.
- [x] **Step 5:** Commit `feat(client): join photos into a PDF`.

### Task 9: The page scanner

**Files:** Create `client/src/pages/upload/PageScanner.tsx`, `client/src/hooks/useScanPages.ts`, `scanner.css`. Modify `client/src/pages/UploadPage.tsx` (the leave guard is also on while there are unsaved pages; the question's text lives here). Tests beside each, and `e2e/scan.spec.ts`.

- [x] **Step 1: Failing tests:** **Scan pages** shows the scanner in place of the drop area; **Add page** is an input with `accept="image/*"` and `capture="environment"`, **Choose photos** takes several without `capture`; each page has "Rotate page 2", "Move page 2 up", "Move page 2 down" and "Remove page 2"; at 30 pages adding is off and says why; an unreadable photo is named and the others stay; **Make PDF** hands one file, "Scan 2026-12-23 14.05.pdf", to the page's existing `chooseFiles`; leaving with unsaved pages asks "Leave without saving these pages?"; **Cancel** with pages asks first; without pages it doesn't.
- [x] **Step 2–4:** FAIL, implement, PASS. e2e in both browsers: three generated photos, one stored sideways with an EXIF turn, reorder, make the PDF, upload, read it back from the server: three pages, the sideways one upright (compare the colour of a corner after rendering it in the page).
- [x] **Step 5:** Finish the part. The owner tries it on a real phone: five pages in poor light, readable at A4, the time it takes, and leaving halfway. Commit `feat(client): scan pages with the phone`.

---

## Part 5 — Permissions (branch `feat/permissions`)

Decided by the owner on 2026-12-24: admins see everything, and two roles are enough. Start only when the owner says so. If the redesign (`2026-12-24-redesign.md`) is merged by then, the side menu in `AppShell.tsx` also shows `CategoryName`, and its categories are already limited by the server.

**Rules the tasks share:**

- `Viewer` is who is asking. Every function that returns or changes a document for a person takes one, so that leaving it out doesn't compile. The clean-up, backup, orphan sweep, hash backfill and file name repair keep their own functions, which take none and see everything.
- The role and the category's list are read from the database on every request, never from the session, so a change works on the next request.
- Hidden means the same answer as for an unknown id: 404, `GONE` or `UNKNOWN_OR_DISABLED_CATEGORY`, never 403. 403 `FORBIDDEN` is only for actions of admins.

### Task 10: Admins and members

**Files:** Create `migrations/011_permissions.sql`, `server/src/auth/requireAdmin.ts`, `server/test/listRoutes.ts`. Modify `server/src/auth/types.ts`, `requireSession.ts`, `bootstrap.ts`, `server/src/db/usersRepo.ts`, `server/src/routes/users.ts`, `categories.ts`, `documentTypes.ts`, `tags.ts`, `bin.ts`, `server/src/app.ts`, `shared/schemas.ts`, `server/test/helpers.ts`. Test: `server/test/roles.test.ts`, `migrations.test.ts`, `bootstrap.test.ts`, `usersRepo.test.ts`.

**Interfaces:**

```sql
ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member'));
UPDATE users SET role = 'admin';
ALTER TABLE categories ADD COLUMN is_restricted INTEGER NOT NULL DEFAULT 0 CHECK (is_restricted IN (0, 1));
CREATE TABLE category_members (
  category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (category_id, user_id)
);
```

```ts
export const RoleSchema = z.enum(['admin', 'member']);
// UserDTO gains role. UserCreateSchema gains role (default 'member'). UserPatchSchema gains role?
export interface Viewer {
  id: string;
  isAdmin: boolean;
} // AuthUser extends Viewer
export function requireAdmin(): RequestHandler; // 403 FORBIDDEN
// usersRepo.create takes role: Role, required. setDisabled is replaced by:
update(id: string, patch: { role?: Role; disabledAt?: string | null }): UserDTO | null; // throws LAST_ADMIN
// helpers.ts: makeTestEnv() also returns memberApp, member and admin (both Viewer). app stays an admin.
// listRoutes.ts: every "METHOD /path" of buildApp(), read from its router layers
export function listRoutes(app: Express): string[];
```

- Admins only: all of `/api/users` and `/api/maintenance` (`requireAdmin()` where they are mounted); POST, PATCH and DELETE of categories, document types and tags; `DELETE /api/bin/:id`. Everyone signed in: the rest. A member still makes new tags by uploading or editing, as today.
- `update` counts the other active admins and makes the change in one transaction. Becoming an admin also removes the account from every category's list, so that someone who is made a member again starts with the ordinary categories only.

- [ ] **Step 1: Failing tests:**
  - A table in `roles.test.ts` gives each route as `admin` or `everyone`. The table and `listRoutes(app)` must hold the same routes, so a new route fails the test until someone decides. Each `admin` route answers 403 to a member and something else to an admin.
  - Accounts from before the migration are admins. The first account and a recovered account are admins, also when the recovered one was a member. A new account is a member unless told otherwise.
  - Switching off or demoting the last active admin: 409 `LAST_ADMIN`. The same when two admins demote each other and both requests are past `requireSession` already: one succeeds. A switched-off admin doesn't count.
  - A demoted admin's next request with the old session answers 403. `GET /api/auth/me` returns the role.
- [ ] **Step 2–4:** FAIL, implement, PASS.
- [ ] **Step 5:** Commit `feat(server): admins and members`.

### Task 11: Restricted categories

**Files:** Modify `server/src/db/categoriesRepo.ts`, `server/src/routes/categories.ts`, `checks.ts`, `shared/schemas.ts`. Test: `server/test/categories.test.ts`.

**Interfaces:**

```ts
// CategoryDTO gains isRestricted: boolean and, for admins only, memberIds: string[] and
// documentCount: number (recycle bin included).
// CategoryPatchSchema gains isRestricted?: boolean and memberIds?: string[] (user ids, at most 200).
list(opts: { includeDisabled: boolean }, viewer: Viewer): CategoryDTO[];
getById(id: string, viewer: Viewer): CategoryDTO | null;
delete(id: string): 'deleted' | 'missing' | 'inUse';
assertValidCategory(categoryId: string | null, categoriesRepo, viewer: Viewer): void;
```

- `memberIds` replaces the whole list. An empty list means admins only. `isRestricted: false` empties it, so that restricting the category again later starts with nobody.
- The change and its list are one transaction.

- [ ] **Step 1: Failing tests:** a restricted category isn't in the list of a member who isn't on it, and uploading, moving or bulk-moving a document into it answers 400 `UNKNOWN_OR_DISABLED_CATEGORY`; a listed member sees it, without `memberIds` and `documentCount`; an unknown user id, or `memberIds` for a category that isn't restricted, answers 400 and changes nothing; disabling and enabling it keeps it restricted with the same list; deleting a restricted category with documents, or with documents only in the recycle bin, answers 409 `CATEGORY_IN_USE`, and an empty one is deleted; deleting an ordinary category works as today.
- [ ] **Step 2–4:** FAIL, implement, PASS.
- [ ] **Step 5:** Commit `feat(server): limit a category to chosen people`.

### Task 12: Hidden everywhere

**Files:** Create `server/src/db/visibility.ts`. Modify `documentsRepo.ts`, `fileVersionsRepo.ts`, `tagsRepo.ts`, `bulkChange.ts`, the routes `documents.ts`, `bin.ts`, `bulk.ts`, `zip.ts`, `tags.ts`, `fileResponse.ts`, and `shared/schemas.ts`. Test: `server/test/visibility.test.ts`.

**Interfaces:**

```ts
/** SQL that is true when the viewer may see document `d`. Bind viewer.isAdmin ? 1 : 0, then viewer.id. */
export const VISIBLE_TO = `(? = 1
  OR NOT EXISTS (SELECT 1 FROM categories vc WHERE vc.id = d.category_id AND vc.is_restricted = 1)
  OR EXISTS (SELECT 1 FROM category_members vm WHERE vm.category_id = d.category_id AND vm.user_id = ?))`;
// documentsRepo
getById(id, viewer);
list(q, viewer);
findByHash(hash, viewer);
listDeleted(viewer);
restore(id, viewer);
softDelete(id, viewer, at);
update(id, patch, viewer); // `by` and `changedBy` are viewer.id
// others
replaceFile(documentId, next, replacedAt, viewer); // fileVersionsRepo
list({ q }, viewer); // tagsRepo: a member gets only tags with at least one document they can see
applyBulkChange(deps, input, viewer, at);
// DocumentDTO.category gains isRestricted: boolean
```

- An upload can take minutes. `POST /api/documents` checks the category again, and `replaceFile` the document, directly before the write with no `await` between, as the duplicate check does.
- Stored files get `Cache-Control: private, no-cache`.

- [ ] **Step 1: Failing tests.** One document in a restricted category, with two versions, a tag of its own and a history. For an admin, a listed member and another member, go through:

  | Request                                                            | Another member gets                              |
  | ------------------------------------------------------------------ | ------------------------------------------------ |
  | list, search by name, filter by its category or tag                | not in the items, not in `total`                 |
  | page, file, versions, version file, history, edit, replace, delete | 404, the same body as for an unknown id          |
  | recycle bin list, restore                                          | not listed, 404                                  |
  | bulk change, ZIP                                                   | skipped as `GONE`; left out, 404 if nothing else |
  | upload of the same bytes                                           | 201, no hint that the file exists                |
  | tag list, with and without `q`                                     | its own tag isn't listed; shared tags count less |

  A second table gives each route of `listRoutes(app)` that touches a document its row above, so that a new one can't be forgotten. Also:
  - Access given or taken away works on the next request. Access taken away while a file is being uploaded or replaced: refused, and no file stays on disk.
  - A document without a category is visible to all. A listed member who moves it to an ordinary category makes it visible to all, its history and old versions included.
  - The nightly backup still copies the hidden files, the clean-up still removes them after 30 days, and the orphan sweep leaves them alone.

- [ ] **Step 2:** Run the file. Expected: FAIL.
- [ ] **Step 3: Implement.** The signatures change first; `npm run typecheck` then lists every caller. Existing repo tests pass `env.admin`.
- [ ] **Step 4:** Expected: PASS. Then run all of `server`.
- [ ] **Step 5:** Commit `feat(server): hide documents of restricted categories`.

### Task 13: Roles in the settings

**Files:** Modify `client/src/auth/AuthProvider.tsx`, `client/src/lib/authEvents.ts`, `client/src/lib/apiError.ts`, `client/src/lib/errors.ts`, `client/src/pages/SettingsPage.tsx`, `settings/AccountsTab.tsx`, `settings/RecycleBinTab.tsx`, `client/src/pages/BrowsePage.tsx`. Tests beside each.

**Interfaces:** `AuthState` gains `isAdmin: boolean` and `refresh(): Promise<void>` (asks `/api/auth/me` again). `authEvents` gains `onForbidden` / `notifyForbidden`, sent for every 403 `FORBIDDEN`; `AuthProvider` answers it with `refresh()`, so someone who was made a member sees the right pages without a reload.

- [ ] **Step 1: Failing tests:**
  - A member sees only the tabs Recycle bin and Accounts. `/settings` shows the first tab the person has; `/settings/categories` leads a member there.
  - In Accounts a member sees their own row, from `useAuth`, with **Change password** and nothing else. `GET /api/users` isn't called. The text above the table no longer says that everyone manages accounts.
  - A member sees no **Delete forever**, and the backup notice isn't loaded.
  - An admin picks a role in "Role for somchai" (Admin or Member). The last active admin's choice is off, with "There must be at least one admin." **Add account** has a role, Member at first.
  - An admin who makes themselves a member is asked "Give up your admin rights?" and then sees a member's tabs.
  - `errorMessage`: `FORBIDDEN` "Only admins can do this." `LAST_ADMIN` "There must be at least one admin." `UNKNOWN_OR_DISABLED_CATEGORY` "This category can't be used any more. Choose another one." (moved here from `BulkDialogs.tsx`).
- [ ] **Step 2–4:** FAIL, implement, PASS.
- [ ] **Step 5:** Commit `feat(client): admins and members`.

### Task 14: Who can see a category

**Files:** Create `client/src/pages/settings/CategoryAccess.tsx`, `client/src/components/CategoryName.tsx` (the name, with a lock labelled "Restricted" if it is). Modify `settings/CategoriesTab.tsx`, `client/src/pages/browse/DocumentTable.tsx`, `FilterPanel.tsx`, `BulkDialogs.tsx`, `client/src/pages/detail/MetadataList.tsx`, `EditForm.tsx`, `client/src/pages/UploadPage.tsx`, `client/src/lib/errors.ts`. Tests beside each, `e2e/permissions.spec.ts`, and the dialog in `e2e/ui-quality.spec.ts`.

- [ ] **Step 1: Failing tests:**
  - **Who can see Payroll** opens a dialog: "Everyone" or "Only these people", then a checkbox for each member, and "Admins always see everything." Nobody checked: "Only admins can see this category." Members who are switched off are shown only if they are on the list, marked "switched off".
  - Changing to "Everyone" asks "Show 12 documents to everyone?" with the count from `documentCount`; without documents it doesn't ask.
  - The table, the document page and the settings show `CategoryName`. In a `<select>`, where an icon can't be shown, the option reads "Payroll (restricted)".
  - Moving a document from a restricted category to an ordinary one, or to none, says next to the field: "Everyone will be able to see this document, with its history and old versions." The same in the bulk dialog when a selected document is in a restricted category.
  - `CATEGORY_IN_USE` reads "Move its documents to another category first, also those in the recycle bin."
  - An address with the filter of a category the person can't see shows an empty list, with the filter named "Category".
- [ ] **Step 2–4:** FAIL, implement, PASS. e2e with two accounts, names made unique because the test reset keeps accounts and categories: an admin restricts a category; the member no longer finds the document or opens its old link; after being added they do.
- [ ] **Step 5:** Finish the part. The independent review of this part is a **security review**; don't merge without it. README:
  - Roles and restricted categories. After this update everyone is an admin: open **Settings → Accounts** and make the others members.
  - Anyone who can open the NAS folders or the backup can open the files.
  - An older version of the app doesn't know about restrictions: going back to one shows every document to everyone who can sign in.

  Commit `feat(client): limit who sees a category`.
