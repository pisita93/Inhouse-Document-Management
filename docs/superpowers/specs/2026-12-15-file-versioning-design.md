# File Versioning — Design

**Date:** 2026-12-15
**Phase:** 3, item 1 (Versioning / file replacement / revisions)
**Prerequisite:** [Phase 2 schema sign-off](./2026-12-15-phase2-schema-signoff.md)

## Goal

Let a user replace a document's file, for example with a better scan or a PDF
instead of a JPG, without losing the earlier file. Every earlier file stays
available for download from the Document Detail page.

## Decisions

- **Keep every version.** Nothing is ever deleted automatically.
- **Append-only.** A single version can't be deleted. Old versions are removed
  only when the whole document is deleted.
- **Any accepted format can replace any other.** The replacement goes through
  the same upload checks as a new upload: MIME allowlist, magic-byte sniffing,
  and the 4 GB limit.
- **Restore is out of scope.** If someone needs an old version back, they can
  download it and upload it again as a replacement.

## Out of scope

- Restoring an old version with one action.
- Deleting a single version.
- Thumbnails or inline previews for old versions (they are download-only).
- Recording who made a change. `replaced_by` stays `NULL` until auth exists.
- Comparing versions.

## Storage key: one id per stored file

Today the file store saves a document's file as `<docId>.<ext>` under
`DATA_DIR/file/<YYYY>/<MM>/`, with the folder taken from the document's
`created_at`. `documents.filename` already records that name.

From now on, every stored file has its own id, called the **file stem**. A
replacement file is written as `<newFileId>.<ext>`, with a new UUID, in the
**document's** `created_at` year/month folder, so all versions of a document
sit in the same folder. The file store is always addressed by the stem of the
`filename` column, never by the document id. Existing documents keep working
without any file moves, because their stem _is_ the document id.

Alternatives we rejected:

- Version-suffixed names such as `<docId>.v2.pdf`. They break the
  single-extension assumptions in the routes and in the orphan sweep.
- One folder per document. It would mean moving every existing file.

## Data model — migration `006_document_file_versions.sql`

```sql
CREATE TABLE document_file_versions (
  id             TEXT PRIMARY KEY,
  document_id    TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  version_no     INTEGER NOT NULL CHECK(version_no >= 1),
  filename       TEXT NOT NULL,
  original_name  TEXT NOT NULL,
  mime_type      TEXT NOT NULL,
  size_bytes     INTEGER NOT NULL CHECK(size_bytes >= 0),
  replaced_at    TEXT NOT NULL,
  replaced_by    TEXT,
  UNIQUE(document_id, version_no)
);
```

- The `documents` row always describes the **current** file. It gets no new
  columns.
- Each archive row describes a file that has been replaced. `version_no`
  counts from 1, oldest first.
- The current version number is the number of archive rows plus 1.
- When version _k_ was uploaded is derived as follows: for _k_ = 1 it's
  `documents.created_at`; otherwise it's the `replaced_at` of version *k*−1.
- `UNIQUE(document_id, version_no)` makes two concurrent replacements fail
  instead of silently getting the same version number.

## Repository — `server/src/db/documentsRepo.ts`

Factory methods to add (synchronous, like the rest of the repo):

- `replaceFile(id, next: { filename, originalName, mimeType, sizeBytes }, replacedAt)`
  runs in **one transaction**. It:
  1. reads the current row (returning `null` if the document doesn't exist),
  2. inserts an archive row from the current file columns with
     `version_no = count + 1`,
  3. updates the four file columns on `documents`, and
  4. appends a `document_revisions` row with `field = 'file'`,
     `old_value = <old originalName>` and `new_value = <new originalName>`.

  It returns the updated `DocumentDto`.

- `listVersions(id): FileVersionDto[]` returns every version, newest first,
  **including the current one** with `isCurrent: true`.
- `getVersion(id, versionNo)` returns the archive row, or `null`.
- `allFileStems(): string[]` returns the stems of every `filename` in
  `documents` plus every one in `document_file_versions`. It replaces
  `allIds()` as the input to the orphan sweep.
- `archivedFilenames(id): string[]` lists the files to remove when a document
  is deleted.

If `documentsRepo.ts` (428 lines today) goes over about 500 lines, the version
methods move to a separate `db/fileVersionsRepo.ts`.

## Shared schema — `shared/schemas.ts`

```ts
FileVersionDto = {
  versionNo: number;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: string;
  isCurrent: boolean;
};
```

`DocumentDto` doesn't change.

## API

| Method & path                             | Behaviour                                                                                                     |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `POST /api/documents/:id/file`            | Replaces the file. Multipart, field `file`. Returns `200` with the updated `DocumentDto`.                     |
| `GET /api/documents/:id/versions`         | Returns `FileVersionDto[]`, newest first.                                                                     |
| `GET /api/documents/:id/versions/:n/file` | Downloads archived version `n` as an attachment. If `n` is the current version, redirects to `GET /:id/file`. |

The replace flow:

1. `404 NOT_FOUND` if the document doesn't exist. This check runs **before**
   the upload middleware runs (a cheap lookup, so an unknown id never buffers
   a large body), and again inside the transaction.
2. Upload middleware, then `sniffOrThrow`. Errors are the same as for a new
   upload: `400 VALIDATION` (no file), `413 FILE_TOO_LARGE`, and
   `415 UNSUPPORTED_MEDIA_TYPE`.
3. `store.write(newFileId, ext, doc.createdAt, buffer)`.
4. `repo.replaceFile(...)`. If it throws, `store.unlink` the new file and send
   the error on.
5. The old file is **not** touched. It is now archived.

Changes to existing routes:

- `GET /:id/file` addresses the store by the stem of `filename`.
- File responses (current and archived) send `Cache-Control: no-cache`, so
  previews and thumbnails don't keep showing the file that was replaced.
- `DELETE /:id` reads the archived filenames **before** deleting the row (the
  cascade removes the archive rows), then unlinks the current file and every
  archived file. Unlinking ignores `ENOENT`, as it does today.
- `POST /api/maintenance/orphans/sweep` uses `allFileStems()`, so archived
  files are never counted as orphans.

A missing file on disk returns `410 FILE_GONE`. This applies to archived
versions too.

## File store — `server/src/storage/fileStore.ts`

The functions take a stem in place of a document id, and their signatures
otherwise stay the same: `write(stem, ext, createdAt, bytes)` and so on. The
parameter is renamed `id` → `stem` to make the meaning clear. The orphan sweep
already compares base names, so all it needs is the stem set.

## Client

> **Design recheck (2026-12-15).** This section was revised to match the
> [UI/UX polish plan](../plans/2026-12-15-ui-polish.md), which lands first. The
> first draft called for a browser `confirm()`-style step, an "Uploading…"
> label with no progress, a flat versions list, and raw field names in History.
> All four are things the polish plan removes elsewhere, so the versioning UI
> must not bring them back. The server design (data model, API, file store,
> errors) was rechecked and is unchanged.

### Dependencies on the UI polish work

The client half of this feature is built **after** polish Phases 1 and 5, and
reuses what they introduce instead of adding its own:

| Need                         | Reuse                                                                            |
| ---------------------------- | -------------------------------------------------------------------------------- |
| Buttons, icons               | `components/ui/Button`, Lucide icons (`FileUp`, `Download`, `History`)           |
| Confirmation                 | `components/ui/ConfirmDialog` (native `<dialog>`, focus trap, Esc closes)        |
| Upload progress and cancel   | the `XMLHttpRequest` upload helper from polish Phase 4 (`onProgress`, `abort`)   |
| Accepted file types          | the shared accepted-extensions constant the Dropzone uses (one list, not a copy) |
| File icon, size, date format | `FileTypeIcon`, `lib/format.ts` (`formatBytes`, `formatDateTime`)                |
| Error wording                | the error-code → message map added in polish Phase 2                             |
| History labels               | the field-name → label map from polish Phase 2 (`file` → "File")                 |

### API client

`client/src/api.ts` gets `replaceFile(id, file, { onProgress, signal })`,
`listVersions(id)` and `versionFileUrl(id, n)`. `replaceFile` uses the same
upload helper as `upload`, so progress and cancel behave the same way.

### Document Detail page

The page is the two-pane layout from polish Phase 5 (preview left, metadata
right on screens 1024 px and wider; stacked below that). The new UI goes in
components so the page doesn't grow.

- **Replace file** is a `secondary` button with the `FileUp` icon in the page
  header actions, next to Download. On narrow screens it moves into the same
  overflow menu as Delete.
- Choosing a file opens a `ConfirmDialog`:
  - Title: "Replace file?"
  - Body: the current file and the new one, each shown as icon, name and size
    (for example `invoice.jpg · 2.1 MB → invoice.pdf · 640 KB`), with a sentence
    that the current file is kept as version _n_.
  - Actions: **Replace** (primary) and **Cancel**. Focus starts on Cancel.
  - If the format differs from the current file, a neutral note says so; this
    is allowed and isn't a warning.
- While uploading, the dialog stays open and shows a determinate progress bar
  with percentage and size, and **Cancel upload** (which aborts the request;
  nothing changes on the server). The page behind it isn't usable until the
  upload ends.
- Errors show inline in the dialog, using the shared error-message map, so
  `415` reads "This file type isn't supported" rather than the raw code. The
  dialog stays open so the user can pick another file.
- On success the dialog closes, the page reloads the document, versions and
  history, and a polite live region announces "File replaced. Version _n_ is
  now current." The preview reloads using a `?v=<versionNo>` cache-buster.

### Versions panel — `components/FileVersions.tsx`

A section titled "Versions" in the metadata pane, under the description list
and above History. It's hidden when there is only one version, because a list
with one row is noise.

- Each row: version number in mono (`v3`), `FileTypeIcon`, original filename
  (truncated with the full name in a tooltip), size, and upload date, using
  `lib/format.ts`.
- The current version carries a neutral "Current" badge, in text and not only
  colour.
- Download is an icon button labelled for screen readers as
  "Download version 2 (invoice.jpg)". The current version's button goes to the
  current file URL.
- Newest first. After 5 rows the rest collapse behind "Show all _n_ versions".
- The metadata list's "Original file" entry becomes "File" and shows
  `v3 · invoice.pdf · 640 KB`, so the current version number is visible
  without opening the panel.

### History

A `file` revision appears in the History timeline as
"File replaced: invoice.jpg → invoice.pdf · 15 Dec 2026, 14:02", in the same
format as the other entries.

### Accessibility checks specific to this feature

- The dialog traps focus and returns it to the **Replace file** button when it
  closes.
- The progress bar is a `<progress>` element with an accessible name.
- The whole flow works from the keyboard: open dialog, pick file, confirm,
  cancel.

## Error handling summary

| Case                            | Response                                                                     |
| ------------------------------- | ---------------------------------------------------------------------------- |
| Document not found              | `404 NOT_FOUND`                                                              |
| Version not found               | `404 NOT_FOUND`                                                              |
| No file in request              | `400 VALIDATION`                                                             |
| Disallowed / unsniffable format | `415 UNSUPPORTED_MEDIA_TYPE`                                                 |
| Over 4 GB                       | `413 FILE_TOO_LARGE`                                                         |
| File missing on disk            | `410 FILE_GONE`                                                              |
| DB failure after file write     | New file unlinked; error passed to `errorHandler`; current version unchanged |
| Concurrent replace collision    | Unique constraint fails the second transaction; its new file is unlinked     |

## Testing

- **Migration:** 006 applies on a database that already has documents, and
  the existing rows are untouched.
- **Repo:** `replaceFile` archives the old file, updates the current one,
  writes a `file` revision, and increments `version_no` (v1 → v2 → v3). If any
  step fails, the transaction rolls back. `listVersions` returns the right
  order, `isCurrent` and `uploadedAt` values. `allFileStems` includes archived
  stems.
- **Routes (integration, through `buildApp`):** replacing a file returns the
  new DTO and the new bytes; the old version downloads its original bytes;
  replacing with a different format works; 404 / 400 / 415 cases; deleting a
  document removes every version's file from disk; the orphan sweep keeps
  archived files; `Cache-Control: no-cache` is present.
- **Client:** tests for the `api.ts` functions (including progress and
  abort); `FileVersions` component tests (hidden with one version, collapse
  after 5, accessible download labels); Detail page tests for replacing
  (happy path, cancel, and error shown in the dialog).
- **E2E:** upload a document, replace its file through the dialog, check that
  the preview shows the new file, and that v1 downloads with its original
  name. Run the replace flow once keyboard-only.
- The 80% coverage gate stays green.
