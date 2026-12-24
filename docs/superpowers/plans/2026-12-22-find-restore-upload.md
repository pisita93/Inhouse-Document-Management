# Search, Recycle Bin, Several Files, Text in Files — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Find any document by any word (Thai included), undo a delete for 30 days, upload many files at once, and search inside files.

**Architecture:** Four parts, each its own branch, PR and release. Part 1 changes one query. Part 2 adds a `deleted_at` mark and a Settings tab. Part 3 is client only: a queue over the existing upload call. Part 4 adds a background reader that stores page text, which Part 1's search then also covers.

**Tech Stack:** Express, better-sqlite3, Zod, React 18, Vitest, Playwright; Part 4 adds `poppler-utils` and `tesseract-ocr` to the image.

**Spec:** `docs/superpowers/specs/2026-12-22-find-restore-upload-design.md`

## Global Constraints

- No new npm runtime dependencies.
- 30 days in the bin; 50 files per upload; purge hourly, starting a day after startup.
- Search terms are always bound parameters with `\`, `%` and `_` escaped.
- Client: `--dms-*` tokens, no inline styles, Lucide icons, `ConfirmDialog` for destructive actions, `lib/format.ts`.
- Part 4 sample files and their text never enter the repository.
- This PC blue-screens under full CPU load: every vitest command includes `--maxWorkers=4 --minWorkers=1`. A run counts only if every test file is reported.
- Each part ends with: lint, format:check, typecheck, coverage (≥ 80%), build, Playwright, updated screenshots if a page changed, ROADMAP and README. Ask the owner before each push and merge.

## Review Focus

1. A deleted document still reachable by its old link, file address or version address. Test in Task 3.
2. A purge that removes a document restored a moment earlier. Test in Task 3.
3. A search of only spaces or only symbols (`%`, `++`). Test in Task 1.
4. One file in a batch is refused by the server. The others arrive, and retry doesn't upload anything twice. Test in Task 6.
5. A file replaced while its text is being read. The old text must not be saved. Test in Task 9.

---

## Part 1 — Thai search (branch `feat/thai-search`)

### Task 1: Match any word anywhere

**Files:**

- Create: `server/src/lib/searchTerms.ts`
- Modify: `server/src/db/documentsRepo.ts` (`buildListSQL`; `shortNoteToLike` uses the same escaping)
- Test: `server/test/search.test.ts`, `e2e/search.spec.ts`

**Interfaces:** `export function searchTerms(q: string): string[]` — splits at whitespace, turns `\u0E4D\u0E32` into `\u0E33`, drops duplicates, keeps the first 10. `export function likeContains(term: string): string` — `%…%`, escaped for `ESCAPE '\'`.

- [ ] **Step 1: Write the failing tests** through `GET /api/documents?q=`:
  - Names `ใบเสนอราคา งานซ่อมหลังคา`, `สัญญาเช่าคลังสินค้า 2569`, `ใบแจ้งหนี้ค่าไฟฟ้า พฤศจิกายน`, `กรมธรรม์ประกันรถยนต์`. Each of `เสนอราคา`, `ราคา`, `ซ่อม`, `หลังคา`, `คลังสินค้า`, `เช่า`, `ค่าไฟ`, `ไฟฟ้า`, `ประกัน`, `รถ` finds exactly its document.
  - `INV-2026`, `C++`, `a:b`, `100%`, `a_b` and `"quoted"` answer 200 and find only documents containing them.
  - `2569 เช่า` needs both words, in any order and in different fields.
  - Found by note, short note, tag, category name, and original file name.
  - `WAREHOUSE` finds `Warehouse`; `house` finds it too.
  - Only spaces: the full list. `%` alone: only names containing `%`.
  - A name match comes before a newer note match; equal ones are newest first. `total` is right with paging and filters.
- [ ] **Step 2:** Run `npx vitest run server/test/search.test.ts --maxWorkers=4 --minWorkers=1`. Expected: FAIL.
- [ ] **Step 3: Implement.** For each term, one `AND ( … OR …)` over `f.document_name`, `f.note`, `f.short_note`, `f.tag_names`, `f.category_name` and `d.original_name`. Order by "every term is in `d.document_name`", then `d.document_date DESC, d.created_at DESC`. Nothing uses `MATCH` or `bm25` afterwards.
- [ ] **Step 4:** Same command plus `server/test/list.test.ts server/test/multiTagFilter.test.ts server/test/documentsRepo.test.ts`. Expected: PASS.
- [ ] **Step 5:** Extend `e2e/search.spec.ts`: a Thai name found by a middle word. Commit `feat(server): find any word anywhere, Thai included`.

### Task 2: Thai tags

**Files:** Modify `shared/schemas.ts` (`TagNameSchema`), `README.md`, `CLAUDE.md` (search is a "contains" match over `documents_fts`' text). Test: `server/test/tags.test.ts`, `client/src/components/TagChipInput.test.tsx`.

- [ ] **Step 1: Failing tests:** `ประกันภัย` and `ค่าไฟ 2569` are accepted on upload, edit and rename; a tag starting with a space, `-` or a combining mark is still refused; the filter `/?tag=ประกันภัย` works; `É` is stored as `é`.
- [ ] **Step 2:** Run both files. Expected: FAIL.
- [ ] **Step 3:** Pattern `/^[\p{L}\p{N}][\p{L}\p{M}\p{N} _-]*$/u`, with the message "letters, digits, space, \_, - only".
- [ ] **Step 4:** Expected: PASS. Finish Part 1 (Global Constraints). Commit `feat: allow Thai tags`.

---

## Part 2 — Recycle bin (branch `feat/recycle-bin`)

### Task 3: Mark instead of delete

**Files:**

- Create: `migrations/008_recycle_bin.sql`, `server/src/bin/purge.ts`, `server/src/routes/bin.ts`
- Modify: `server/src/db/documentsRepo.ts`, `server/src/db/tagsRepo.ts` (usage counts), `server/src/db/fileVersionsRepo.ts` (a document deleted while its replacement uploads must answer 404), `server/src/routes/documents.ts`, `server/src/app.ts`, `server/src/index.ts`, `shared/schemas.ts`
- Test: `server/test/recycleBin.test.ts`, `server/test/delete.test.ts`, `server/test/migrations.test.ts`

**Interfaces:**

```sql
ALTER TABLE documents ADD COLUMN deleted_at TEXT;
ALTER TABLE documents ADD COLUMN deleted_by TEXT;
CREATE INDEX idx_documents_deleted_at ON documents(deleted_at);
```

```ts
export const DeletedDocumentDTOSchema = z.object({
  id: z.string().uuid(),
  documentName: z.string(),
  mimeType: z.string(),
  deletedAt: z.string(),
  deletedByName: z.string().nullable(),
  expiresAt: z.string(), // deletedAt + 30 days
});
// documentsRepo
softDelete(id: string, by: string, at: string): boolean;
restore(id: string): boolean;
listDeleted(): DeletedDocumentDTO[]; // newest first
getDeleted(id: string): { filename: string; createdAt: string } | null;
expiredIds(before: string): string[];
deleteForever(id: string, deletedBefore?: string): boolean; // only if still marked
// bin/purge.ts
export async function deleteForever(deps: PurgeDeps, id: string, deletedBefore?: string): Promise<boolean>;
export async function purgeExpired(deps: PurgeDeps, now: Date): Promise<number>;
export function startPurgeSchedule(deps: PurgeDeps, now?: () => Date): () => void;
```

`DELETE /api/documents/:id` marks (204). `GET /api/bin` lists; `POST /api/bin/:id/restore` returns the document; `DELETE /api/bin/:id` deletes for good (204). Unknown or not deleted: 404.

- [ ] **Step 1: Failing tests:**
  - After delete: absent from list, search and tag counts; 404 for the page, file, versions, version file, revisions, edit and replace. The files are still on disk, and the orphan sweep keeps them.
  - Restore brings back tags, category, note, history and an archived version's bytes. A category deleted meanwhile comes back as none.
  - Delete forever removes the row and every version's file; it answers 404 for a document that isn't in the bin.
  - `purgeExpired`: 29 days stays, 31 days goes. A document restored after `expiredIds` was read stays.
  - One failing file is logged and the other documents are still purged. The schedule runs a day after start and then hourly (fake timers), and a failure doesn't stop startup.
  - The nightly backup still copies the files of deleted documents.
  - All `/api/bin` routes answer 401 without a session.
- [ ] **Step 2:** Run the three files. Expected: FAIL.
- [ ] **Step 3: Implement.** `getStmt` and `buildListSQL` get `deleted_at IS NULL`. The row is deleted before its files, as today.
- [ ] **Step 4:** Same command plus `server/test/backupService.test.ts server/test/tags.test.ts`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(server): keep deleted documents for 30 days`.

### Task 4: The Recycle bin tab

**Files:** Create `client/src/pages/settings/RecycleBinTab.tsx` and its test. Modify `client/src/api.ts` (`binApi.list/restore/remove`), `client/src/pages/SettingsPage.tsx` (tab `recycle-bin`, between Maintenance and Accounts), `client/src/pages/DocumentDetailPage.tsx` (dialog text), `e2e/delete.spec.ts`, `e2e/ui-quality.spec.ts` (route).

- [ ] **Step 1: Failing tests:** rows show the name, "Deleted by {name} on {date}" and "{n} days left" ("1 day left", "Less than a day left"); empty state "The recycle bin is empty."; Restore removes the row and shows a status with a link to the document; Delete forever asks "Delete “{name}” forever?" with the text "This can't be undone."; errors show in place; the detail dialog has the spec's sentence.
- [ ] **Step 2:** Run `npx vitest run client/src --maxWorkers=4 --minWorkers=1`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement. Button names include the document name ("Restore Lease").
- [ ] **Step 4:** Expected: PASS. e2e: delete, restore, open again. Finish Part 2. Commit `feat(client): restore deleted documents`.

---

## Part 3 — Several files at once (branch `feat/multi-upload`)

### Task 5: Choose several files

**Files:** Modify `client/src/components/Dropzone.tsx` (`onFiles: (files: File[]) => void`, `multiple?: boolean`), `client/src/pages/detail/ReplaceFile.tsx` (stays single). Test: `Dropzone.test.tsx`.

- [ ] **Step 1: Failing tests:** `multiple` passes all accepted files; refused ones are named ("2 files were left out: a.exe, b.zip. Use PDF, …"); more than 50 keeps the first 50 and says so; without `multiple`, only the first file, as today.
- [ ] **Step 2–4:** FAIL, implement, PASS. Commit `feat(client): choose several files`.

### Task 6: The upload queue

**Files:** Create `client/src/hooks/useUploadQueue.ts`, `client/src/pages/upload/FileList.tsx`, with tests. Modify `client/src/pages/UploadPage.tsx`, `upload.css`. Test also: `UploadPage.test.tsx`, `e2e/multi-upload.spec.ts`.

**Interfaces:**

```ts
export type QueueState =
  | { kind: 'waiting' }
  | { kind: 'uploading'; percent: number | null }
  | { kind: 'done'; documentId: string }
  | { kind: 'failed'; message: string };
export interface QueueItem {
  key: string;
  file: File;
  documentName: string;
  invoiceDate: string;
  amountMajor: string;
  state: QueueState;
}
export function useUploadQueue(): {
  items: QueueItem[];
  isRunning: boolean;
  add(files: File[]): void;
  update(
    key: string,
    patch: Partial<Pick<QueueItem, 'documentName' | 'invoiceDate' | 'amountMajor'>>,
  ): void;
  remove(key: string): void;
  start(toMeta: (item: QueueItem) => DocumentCreate): Promise<void>; // waiting and failed items
  cancel(): void;
};
```

- [ ] **Step 1: Failing tests:** never two uploads at a time; a refused file is marked and the next continues; a second `start` sends only failed and waiting items; `cancel` stops the current one and leaves the rest waiting; a missing amount marks its row and nothing is sent; one file behaves and looks as today (existing tests unchanged); leaving during an upload triggers the browser's warning; "3 of 5 uploaded" is announced; when all are done, a link goes to Documents.
- [ ] **Step 2–4:** FAIL, implement, PASS. e2e: three files, one of them with wrong contents, then retry sends only that one. Finish Part 3. Commit `feat(client): upload several files at once`.

---

## Part 4 — Text inside files (branch `feat/text-in-files`)

### Task 7: Trial with real files (decides Tasks 8–10)

- [ ] **Step 1:** Ask the owner to put 10–20 typical files in a folder outside the repository, such as `C:/dms-samples`: scans, photos and PDFs, Thai and English.
- [ ] **Step 2:** In a `node:20-alpine` container (`--cpus=4 --network none` after the tools are installed in an image), run `pdftotext -layout`; for pages under 20 letters `pdftoppm -r 300 -gray` and `tesseract - - -l tha+eng`. Compare `--psm 3` and `--psm 6`. Record seconds per page.
- [ ] **Step 3:** For each file the owner names three words they would search for. Report how many were found, and the time per page. OCR often puts spaces between Thai letters: also count with spaces between Thai characters removed.
- [ ] **Step 4: Owner decides:** build with OCR, build for PDFs with text only, or stop. Write the numbers (no file names or contents) into the spec.

### Task 8: Read one file

**Files:** Create `server/src/text/extract.ts`, `server/src/text/run.ts`; modify `Dockerfile`, `.github/workflows/ci.yml` (install the tools). Test: `server/test/extractText.test.ts` with made-up fixtures.

**Interfaces:** `export async function extractPages(file: string, mimeType: string): Promise<string[] | null>` — one string per page, `null` for types without text. `run(command, args, { timeoutMs, input? }): Promise<Buffer>` uses `execFile` without a shell and ends the process at the time limit.

- [ ] **Step 1: Failing tests:** a two-page text PDF gives two pages; a Thai text file; a PNG containing "INVOICE 2026"; a damaged PDF rejects; a timeout rejects and leaves no process; spaces between Thai characters are removed; tests needing the tools are skipped when they aren't installed, but never on CI.
- [ ] **Step 2–4:** FAIL, implement, PASS. Commit `feat(server): read text from PDFs and scans`.

### Task 9: Background reading and search

**Files:** Create `migrations/<next free number>_document_text.sql`, `server/src/db/textRepo.ts`, `server/src/text/worker.ts`; modify `documentsRepo.ts`, `routes/documents.ts`, `index.ts`, `shared/schemas.ts`. Test: `server/test/textWorker.test.ts`, `server/test/search.test.ts`.

```sql
CREATE TABLE document_text (
  document_id TEXT PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
  filename    TEXT NOT NULL, -- the file that was read
  status      TEXT NOT NULL CHECK(status IN ('waiting','done','skipped','failed')),
  attempts    INTEGER NOT NULL DEFAULT 0,
  updated_at  TEXT NOT NULL
);
CREATE TABLE document_pages (
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  page_no     INTEGER NOT NULL,
  text        TEXT NOT NULL,
  PRIMARY KEY (document_id, page_no)
);
INSERT INTO document_text (document_id, filename, status, updated_at)
  SELECT id, filename, 'waiting', created_at FROM documents;
```

`DocumentDTO` gains `foundIn?: { pageNo: number; extract: string }`, set only when a search matched in the file and not in the details.

If the permissions of `2026-12-23-five-features.md` (Part 5) are built by then, the search over the pages and `foundIn` take a `Viewer` too: text of a hidden document must not be found or shown.

- [ ] **Step 1: Failing tests:** existing and new documents are read, one at a time; a replaced file is read again; text of a file replaced or deleted while being read isn't saved; three failures mark it `failed` and the next file continues; a restart continues where it stopped; each search word may be in the details or on any page; name matches still come first; deleted documents aren't found; an extract is about 120 characters around the first match; a search over 1,000 documents of 5 pages takes under 300 ms.
- [ ] **Step 2–4:** FAIL, implement, PASS. Commit `feat(server): search inside files`.

### Task 10: Show it

**Files:** Modify `client/src/pages/browse/DocumentTable.tsx` ("Found on page 3" and the extract as plain text), `client/src/pages/settings/MaintenanceTab.tsx` with a new `TextReading.tsx` ("412 read, 3 waiting, 1 failed", names of failed files, **Try again**), `server/src/routes/maintenance.ts` (`GET /text`, `POST /text/retry`), README, ROADMAP. Tests beside each, and `e2e/text-search.spec.ts`: upload a text PDF, find it by a word inside.

- [ ] **Step 1–4:** FAIL, implement, PASS. Finish Part 4, and build the image to compare its size. Commit `feat(client): show where a word was found`.
