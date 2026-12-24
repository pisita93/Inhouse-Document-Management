# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Inhouse DMS — LAN-only document management (Node.js, Express, React, SQLite FTS5), deployed via Portainer on a Synology NAS. `docs/ROADMAP.md` is the single source of truth for shipped/planned work; specs and plans live in `docs/superpowers/`.

## Commands

```bash
# Development (server requires DATA_DIR; it has no default)
mkdir -p ./.local-data/db ./.local-data/file
# The two DMS_INITIAL_* variables create the first account; needed only while there is none
DATA_DIR=$(pwd)/.local-data DMS_INITIAL_USERNAME=dev DMS_INITIAL_PASSWORD=dev-password npm run dev:server   # API at :5900
npm run dev:client                               # Vite at :5173, proxies /api

npm test                          # all unit + integration tests (vitest)
npx vitest run path/to/file.test.ts              # single test file
npx vitest run -t "test name"                    # single test by name
npm run test:coverage             # coverage gate: 80% on all metrics

npm run build                     # client (vite) + server (tsc) — REQUIRED before e2e
npm run test:e2e                  # playwright; serves compiled server/dist, so build first
npm run test:visual:update        # regenerate screenshot baselines in the Playwright Docker image (needs Docker)

npm run lint                      # eslint — CI gates on this separately from typecheck
npm run format:check              # prettier — CI gates on this too (includes *.md)
npm run typecheck                 # tsc on both tsconfig.server.json and tsconfig.client.json
```

CI (`.github/workflows/ci.yml`) runs lint, format:check, typecheck, test:coverage, build, then e2e on chromium + firefox. Run all of these before pushing; Prettier failures on markdown files are a recurring CI breaker.

Full `npm test` occasionally prints a spurious tinypool "Worker exited unexpectedly" even when every test passes — rerun or check the pass counts before treating it as a failure.

## Architecture

Single npm package with three TypeScript roots sharing one `node_modules`:

- **`server/src/`** — Express API. `index.ts` reads the environment and handles signals; `start.ts` wires the real deps, starts the clean-up and backup timers, and returns `stop()`; `app.ts` exports `buildApp(deps: AppDeps)` taking repos and the file store as injected dependencies — integration tests build the app with an in-memory/temp setup instead of mocking HTTP.
- **`client/src/`** — React 18 + react-router. `api.ts` is the single fetch wrapper for all server calls (uploads go through `lib/xhrUpload.ts` for progress and cancel); pages under `pages/` (page-specific pieces in `pages/<page>/`), shared pieces under `components/`, building blocks under `components/ui/`, pure helpers under `lib/`. Routes: `/` Browse, `/upload`, `/documents/:id`, `/settings/:tab?`; `/browse` redirects to `/`. Browse filter state lives in the URL (`lib/browseQuery.ts`). `components/AppShell.tsx` is the frame of every page: a side menu with the categories from 1024 px, a bottom bar below that. Layouts change at 768, 1024 and 1280 px, with two small adjustments at 600 px.
- **`shared/`** — Zod schemas (`shared/schemas.ts`) used by both server routes (request validation) and client (types). Imported via the `@shared` alias (configured in vite/vitest configs and tsconfigs).

Server layering: route (`routes/*.ts`, Zod-validates input) → repo (`db/*Repo.ts`, factory functions over better-sqlite3, fully synchronous) → SQLite. File bytes live on disk under `DATA_DIR/file` via `storage/fileStore.ts`; metadata in `DATA_DIR/db/receipts.db`. Errors flow to `middleware/errorHandler.ts` as `{ error: { code, message } }`.

Auth: `app.ts` mounts health and the test reset route first, then `originCheck` and `requireSession` over all of `/api`, so a router added after them is protected by default; in integration tests `makeTestEnv().app` is already signed in as an admin, `memberApp` as a member, and `anonApp` is not.

Permissions (migration 011): `users.role` is `admin` or `member`; `requireAdmin` guards admin routes, and `server/test/roles.test.ts` goes through every route, so a new one must be listed there. A category with `is_restricted` is seen only by admins and the people in `category_members`. **Every query that shows documents or anything about them (tags, counts, versions, ZIP) must take a `Viewer` and use `visibleTo()` from `db/visibility.ts`**; what someone can't see answers exactly like an unknown id (404), and 403 `FORBIDDEN` is only for admin actions. In the client `useAuth().isAdmin` hides what a member can't do, and a category's name is shown with `components/CategoryName.tsx`.

Upload path: `middleware/upload.ts` (multer **memoryStorage** — whole file buffers in RAM; size cap 4 GB) → magic-byte sniffing via `file-type` (`sniffOrThrow`, with a UTF-8 heuristic for `.txt`) → fileStore write. The MIME allowlist lives in that middleware; adding a new accepted format touches it plus `client/src/lib/acceptedFiles.ts`. Office files (`shared/fileTypes.ts`, `lib/officeFiles.ts`) are decided by contents and name together: the old formats share one container, and `file-type` calls a `.docm` a `.docx`.

Duplicate check: `documents.file_hash` (migration 010) is the SHA-256 of the current file; NULL means not read yet, and `storage/hashBackfill.ts` reads those files in the background after startup. `POST /api/documents` answers 409 `DUPLICATE_FILE` (with the other document's id and name) unless `allowDuplicate` is sent; replacing a file with itself answers 409 `SAME_FILE`. The routes look twice, the second time directly before the write with no `await` between, so that two equal uploads at the same moment can't both be stored. Tests that store one fixture several times send `allowDuplicate: true` or, in e2e, use `samplePdf(comment)`.

Several documents at once: `POST /api/bulk` makes one change (`category`, `addTags` or `delete`) to up to 100 documents in one transaction (`db/bulkChange.ts`) and reports what it skipped (`GONE`, `TOO_MANY_TAGS`). `GET /api/bulk/zip?ids=` (`routes/zip.ts`) streams the files uncompressed with `yazl`, one open file at a time; a file missing on disk is listed in `Missing files.txt`. On the Documents page `hooks/useSelection.ts` holds the selection, which stays while paging and is dropped when the search or a filter changes.

Several files (client only): `hooks/useUploadQueue.ts` sends them one request at a time, so the server holds one file in RAM. Cancelling never cuts off a file that is already fully sent, because it could then be stored twice. One file keeps the short form in `UploadPage.tsx`; two or more use `pages/upload/FileList.tsx`. `hooks/useLeaveGuard.ts` asks before the page is left during an upload; buttons that leave a page without being links need `data-leaves-page` for that.

Phone scans (client only): on `/upload`, `pages/upload/PageScanner.tsx` with `hooks/useScanPages.ts` collects photos, `lib/scan/preparePage.ts` makes each one upright and smaller (one at a time, a full-size photo takes about 50 MB), and `lib/scan/buildPdf.ts` joins them into a PDF that goes through the page's normal `chooseFiles`. `@cantoo/pdf-lib` is loaded with `import()` only there. A scan exists nowhere else until it is uploaded, so `useLeaveGuard` is on for unsaved pages and for a PDF made from them.

Migrations: plain SQL files in `migrations/`, applied in filename order at startup by `db/migrations.ts`. Search (`buildListSQL` in `db/documentsRepo.ts`) is a "contains" match for every word (`matches_search`, an SQL function from `lib/searchMatch.ts` that also ignores case, accents and invisible characters) over the documents, tags and categories tables, because Thai has no spaces between words. `documents_fts` (migration 004) is still kept in sync by triggers but search no longer reads it, and renaming a tag doesn't refresh it. It is deliberately a **regular** (not contentless) FTS5 table — contentless DELETE requires the original indexed values, which the join-driven triggers can't supply. Document metadata edits append per-field rows to `document_revisions` (migration 005). Replaced files are archived in `document_file_versions` (migration 006, `db/fileVersionsRepo.ts`); the `documents` row always describes the current file. Stored files are addressed by the **stem of `filename`** (each file has its own UUID stem; for files uploaded before versioning it equals the document id), always in the document's `created_at` `YYYY/MM` folder — never build a path from the document id.

Database backups: the file name repair (Settings → Maintenance, `db/fileNameRepair.ts`) is a manual action, never run at startup; before changing rows it writes a copy of `receipts.db` to `DATA_DIR/db/backups/receipts-YYYYMMDD-HHmmss.db` with `db.backup()`. Nothing deletes those copies. Startup writes `pre-migration-*.db` to the same folder when migrations are pending (newest five kept).

Recycle bin (migration 008, `server/src/bin/`): `DELETE /api/documents/:id` only sets `deleted_at`; `routes/bin.ts` restores or removes for good, and `purge.ts` removes expired ones hourly, starting a day after startup so that a database restored from a backup can be rescued first. Every query that shows documents must leave out rows with `deleted_at`; the backup, the orphan sweep and `allFileStems()` must include them.

Nightly backup (`server/src/backup/`): off unless `BACKUP_DIR` is set. `service.ts` runs snapshot → copy files → clean up, `schedule.ts` decides when. It only reads from `DATA_DIR/file`, deletes only its own file names inside `BACKUP_DIR`, and removes a backed-up file only when no kept nightly database lists it.

E2E (`e2e/`): Playwright boots the **compiled** server (`server/dist`) with a temp `DATA_DIR` and `E2E_RESET_ENABLED=1`, which exposes `POST /api/test/reset` for per-test cleanup. Single worker, no parallelism. To save time locally, run the two browsers side by side with `--project` and a different `E2E_PORT` and `--output` for each.

## UI conventions

- The look follows the owner's own design standard; read `docs/design-system.md` before changing it. Colours are only in `client/src/styles/theme.css`, a copy of that standard.
- Styles use the `--dms-*` tokens in `client/src/styles/tokens.css` and the `dms-*` classes in `components.css`. ESLint rejects inline `style` props in `client/src/**/*.tsx`.
- Use the shared helpers in `lib/` instead of formatting by hand: `format.ts` for money, dates and bytes; `errors.ts` to turn API error codes into user-facing messages; `fieldLabels.ts` for field names.
- Icons come from `lucide-react`; don't use emoji. Icon-only buttons need an `aria-label` that names the record ("Edit Finance"), not its id.
- Destructive actions go through `components/ui/ConfirmDialog.tsx`, never `window.confirm`.

## Testing conventions

- Vitest everywhere; `client/**` tests run in jsdom, everything else in node (`environmentMatchGlobs`).
- Tests sit next to the code (`foo.test.ts` beside `foo.ts`), except e2e specs in `e2e/`.
- `e2e/visual.spec.ts` compares screenshots against baselines in `e2e/visual.spec.ts-snapshots/`. It runs only on Linux with Chromium (CI), so it is skipped locally on Windows. After an intended visual change, run `npm run test:visual:update` and review the new PNGs before committing.
- `e2e/ui-quality.spec.ts` runs axe-core (WCAG 2.1 A/AA) and a 375px horizontal-scroll check on each route; new pages should be added to its route list.
- Coverage excludes pages and entry points (see `vitest.config.ts`) but gates 80% on the rest — new repo/route/component code needs tests to keep the gate green.

## Domain rules worth knowing

- A document type's **Requires Financial** flag is immutable after creation — flipping it would invalidate existing documents.
- Deleting a category nulls the FK on its documents; disabling only hides it from the upload form.
- Tags are lowercased and case-insensitively unique, created on the fly from the upload form.
