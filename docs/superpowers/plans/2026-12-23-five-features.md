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
4. A restricted document reached by a way nobody thought of (old link, file address, version, history, ZIP, tag counts, duplicate warning). Test in Task 11.
5. A restricted category deleted while it has documents, some of them only in the recycle bin. They must not become visible. Test in Task 11.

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

### Task 10: Admins and members

**Files:** Create `migrations/011_permissions.sql`, `server/src/auth/requireAdmin.ts`. Modify `server/src/auth/types.ts`, `requireSession.ts`, `bootstrap.ts`, `server/src/db/usersRepo.ts`, `server/src/routes/users.ts`, `categories.ts`, `documentTypes.ts`, `tags.ts`, `bin.ts`, `server/src/app.ts`, `shared/schemas.ts`. Test: `server/test/roles.test.ts`, `migrations.test.ts`, `bootstrap.test.ts`.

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
// UserDTO gains role; UserCreateSchema gains role (default 'member'); UserPatchSchema gains role?
export interface Viewer {
  id: string;
  isAdmin: boolean;
} // AuthUser extends it
export function requireAdmin(): RequestHandler; // 403 FORBIDDEN
```

Admin only: all of `/api/users` and `/api/maintenance`; creating, changing and deleting categories, types and tags; `DELETE /api/bin/:id`. Everyone signed in: the rest.

- [ ] **Step 1: Failing tests:** each admin-only route answers 403 to a member and works for an admin, from a table that lists **every** route, so that a route missing from the table fails the test; accounts from before the migration are admins; the first account and a recovered account are admins; a new account is a member unless told otherwise; switching off or demoting the last active admin: 409 `LAST_ADMIN`, also when two admins demote each other at the same moment; a demoted admin's next request with the old session answers 403.
- [ ] **Step 2–4:** FAIL, implement, PASS. The count of other active admins and the change are one transaction.
- [ ] **Step 5:** Commit `feat(server): admins and members`.

### Task 11: Restricted categories

**Files:** Create `server/src/db/visibility.ts`. Modify `documentsRepo.ts`, `fileVersionsRepo.ts`, `categoriesRepo.ts`, `tagsRepo.ts`, `bulkChange.ts`, the routes `documents.ts`, `bin.ts`, `bulk.ts`, `zip.ts`, `tags.ts`, `categories.ts`, and `shared/schemas.ts`. Test: `server/test/visibility.test.ts`, `server/test/categories.test.ts`.

**Interfaces:**

```ts
/** SQL that is true when the viewer may see document `d`. Bind viewer.isAdmin ? 1 : 0, then viewer.id. */
export const VISIBLE_TO = `(? = 1
  OR NOT EXISTS (SELECT 1 FROM categories vc WHERE vc.id = d.category_id AND vc.is_restricted = 1)
  OR EXISTS (SELECT 1 FROM category_members vm WHERE vm.category_id = d.category_id AND vm.user_id = ?))`;
// `viewer: Viewer` becomes a required parameter of: getById, list, findByHash, listDeleted, restore,
// softDelete, update, tagsRepo.list, categoriesRepo.list and getById, applyBulkChange.
// CategoryDTO gains isRestricted: boolean and, for admins only, memberIds: string[] and
// documentCount: number (recycle bin included).
// CategoryPatchSchema gains isRestricted?: boolean and memberIds?: string[] (saved together).
```

The clean-up, backup, orphan sweep and hash backfill keep their own functions, which take no viewer and see everything.

- [ ] **Step 1: Failing tests.** One document in a restricted category, with two versions, a tag of its own and a history. For an admin, a listed member and another member, go through:

  | Request                                                            | Another member gets                              |
  | ------------------------------------------------------------------ | ------------------------------------------------ |
  | list, search by name, filter by its category or tag                | not in the items, not in `total`                 |
  | page, file, versions, version file, history, edit, replace, delete | 404, the same answer as for an unknown id        |
  | recycle bin list, restore                                          | not listed, 404                                  |
  | bulk change, ZIP                                                   | skipped as `GONE`, left out                      |
  | upload of the same bytes                                           | 201, no hint that the file exists                |
  | tag list                                                           | its own tag isn't listed; shared tags count less |
  | category list; uploading or moving a document into it              | not listed; 400 as for an unknown category       |

  Also: access given or taken away works on the next request; a disabled category stays restricted; a document without a category is visible to all; a listed member who moves it to an ordinary category makes it visible to all; deleting a restricted category with documents, or with documents only in the recycle bin: 409 `CATEGORY_IN_USE`, and an empty one can be deleted; the nightly backup still copies the files.

- [ ] **Step 2:** Run both files. Expected: FAIL.
- [ ] **Step 3: Implement.** The signatures change first; `npm run typecheck` then lists every caller.
- [ ] **Step 4:** Expected: PASS. Then run all of `server`. `makeTestEnv().app` stays an admin; a new `memberApp` is a member.
- [ ] **Step 5:** Commit `feat(server): limit a category to chosen people`.

### Task 12: The settings

**Files:** Modify `client/src/pages/SettingsPage.tsx`, `settings/AccountsTab.tsx`, `CategoriesTab.tsx`, `RecycleBinTab.tsx`, `client/src/pages/browse/BackupNotice.tsx`, `client/src/pages/browse/DocumentTable.tsx`, `client/src/lib/errors.ts`; create `settings/CategoryAccess.tsx`. Tests beside each, and `e2e/permissions.spec.ts`.

- [ ] **Step 1: Failing tests:** a member sees only the tabs Recycle bin and Accounts, and in Accounts only their own password; `/settings/categories` leads a member to the first tab they have; a member sees no **Delete forever** and no backup notice; an admin sets a role with a labelled choice, and the last admin's is off with "There must be at least one admin."; **Who can see this** on a category offers "Everyone" or "Only these people" with checkboxes, and says "Admins always see everything."; changing back to "Everyone" asks "Show 12 documents to everyone?"; a restricted category has a lock icon with a label in the list, the table and the forms; `CATEGORY_IN_USE` reads "Move its documents to another category first, also those in the recycle bin."
- [ ] **Step 2–4:** FAIL, implement, PASS. e2e with two accounts: an admin restricts a category; the member no longer finds the document or opens its old link; after being added they do.
- [ ] **Step 5:** Finish the part. README: roles, restricted categories, and that anyone who can open the NAS folders can open the files. The independent review of this part is a security review. Commit `feat(client): manage roles and restricted categories`.
