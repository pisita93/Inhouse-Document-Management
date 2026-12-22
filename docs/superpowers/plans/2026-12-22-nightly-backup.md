# Nightly Backup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The DMS copies its database and files to a second folder every night, keeps 30 restorable copies, and shows in the app when that stops working.

**Architecture:** A new `server/src/backup/` folder holds small units: a checked database snapshot, a file copier, a clean-up step, a service that runs them in order and remembers the result, and a one-minute timer that decides when a run is due. A small router exposes the service. The client shows its status in Settings → Maintenance and a one-line notice on the Documents page.

**Tech Stack:** Express, better-sqlite3 (`db.backup()`), Zod, `node:fs/promises`, React 18, Vitest + supertest, Testing Library, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-22-backup-design.md`

## Global Constraints

- No new runtime dependencies. Never read a stored file into memory; use `fsp.copyFile` (files can be 4 GB).
- Nothing in a backup run writes to or deletes from `DATA_DIR/file` or `receipts.db`.
- Clean-up deletes only names matching the app's own patterns inside `BACKUP_DIR`.
- `BACKUP_DIR` is optional. Empty or unset means the feature is off. The server refuses to start if `DATA_DIR` and `BACKUP_DIR` are the same or one contains the other. An unwritable `BACKUP_DIR` must **not** stop startup.
- Names: `db/nightly-YYYYMMDD.db` (local date), `file/<YYYY>/<MM>/<uuid>.<ext>`, `last-backup.json`; `DATA_DIR/db/backups/pre-migration-YYYYMMDD-HHmmss.db`.
- Values: keep 30 nightly and 5 pre-migration copies; run at 02:00 local; retry 1 hour after a failure; keep 2 GB (`2 * 1024 ** 3`) free; overdue after 48 hours, or 1 hour of uptime with no backup ever.
- Codes: `BACKUP_RUNNING` 409, `BACKUP_NOT_CONFIGURED` 409. Run errors: `NO_SPACE`, `DATABASE_DAMAGED`, `FOLDER_UNAVAILABLE`, `FAILED`.
- The UI never says documents are "safe". It says the copy is on the same NAS.
- Client: `--dms-*` tokens, no inline styles, Lucide icons, `lib/format.ts` for dates and bytes.
- This PC blue-screens under full CPU load: every vitest command includes `--maxWorkers=4 --minWorkers=1`. A run counts only if every test file is reported.

## Review Focus

1. A stored file in the live folder is truncated (wrong size). A good copy in the backup must not be overwritten by it; it counts as missing. Test in Task 2.
2. Every document is deleted by mistake, then the backup runs. The files must still be there. Test in Task 2.
3. A backup keeps failing. It must retry hourly, not every minute, and still show the last good date. Tests in Tasks 3 and 4.
4. `last-backup.json` is half-written or corrupt. The server starts and shows "no backup yet" instead of crashing. Test in Task 3.
5. Someone uploads or deletes a document during a run. The run finishes and reports nothing missing. Test in Task 3.

---

### Task 1: Checked database snapshots, and one before migrations

**Files:**

- Create: `server/src/backup/names.ts`, `server/src/backup/snapshot.ts`, `server/src/backup/preMigration.ts`
- Modify: `server/src/routes/maintenance.ts` (use `localStamp` from `names.ts` in place of `backupStem`'s date code), `server/src/db/migrations.ts`, `server/src/index.ts`
- Test: `server/test/snapshot.test.ts`, `server/test/preMigration.test.ts`

**Interfaces:**

```ts
// names.ts
export function localDate(now: Date): string; // 'YYYYMMDD'
export function localStamp(now: Date): string; // 'YYYYMMDD-HHmmss'
export const NIGHTLY_NAME: RegExp; // /^nightly-\d{8}\.db$/
export const nightlyName: (now: Date) => string;
// snapshot.ts
export class DamagedDatabaseError extends Error {}
export async function createSnapshot(db: DB, target: string): Promise<void>;
// migrations.ts
export function pendingMigrations(db: DB, migrationsDir?: string): string[];
// preMigration.ts
export async function backupBeforeMigrations(
  db: DB,
  dir: string,
  now: Date,
  migrationsDir?: string,
): Promise<string | null>; // file name, or null when no copy was needed
```

- [ ] **Step 1: Write the failing tests.**
  - `snapshot is one file that opens without WAL`: `journal_mode` is `delete`; no `-wal`, `-shm` or `.tmp` beside it.
  - `snapshot includes a row written just before`, and an FTS search in it finds that row.
  - `a failed check leaves no new file and keeps the old one`: mock the integrity result as not `ok`; expect `DamagedDatabaseError` and the earlier target's bytes unchanged.
  - `pre-migration: copies when a migration is pending and documents exist`; returns `null` when nothing is pending, and when there are no documents.
  - `pre-migration: a failed copy rejects and the migration has not run` (the folder path is a plain file).
  - `pre-migration: keeps the newest 5 and leaves receipts-*.db alone`.
- [ ] **Step 2:** Run `npx vitest run server/test/snapshot.test.ts server/test/preMigration.test.ts --maxWorkers=4 --minWorkers=1`. Expected: FAIL, modules not found.
- [ ] **Step 3: Implement.** `createSnapshot` creates the folder, removes leftover `<target>.tmp*`, runs `db.backup('<target>.tmp')`, opens the copy, runs `PRAGMA journal_mode = DELETE` then `PRAGMA integrity_check`, closes it, and renames. On any error it removes `<target>.tmp*` and rethrows. Do not use `VACUUM INTO`: it may renumber rowids, which `documents_fts` joins on. In `index.ts`, await `backupBeforeMigrations` before `runMigrations`; a rejection reaches the existing fatal handler.
- [ ] **Step 4:** Same command plus `server/test/maintenance.test.ts server/test/migrations.test.ts`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(server): copy the database before migrations`.

### Task 2: Copy files and clean up

**Files:**

- Create: `server/src/backup/storedFiles.ts`, `server/src/backup/copyFiles.ts`, `server/src/backup/cleanUp.ts`
- Test: `server/test/backupFiles.test.ts`

**Interfaces:**

- Consumes: `NIGHTLY_NAME`; `createFileStore(root).derivePath(stem, ext, createdAt)` and `splitFilename`.
- Produces:

```ts
// storedFiles.ts — opens the database file read-only
export interface StoredFileRef {
  stem: string;
  ext: string;
  createdAt: string;
  sizeBytes: number;
}
export function listStoredFiles(dbFile: string): StoredFileRef[]; // current and archived versions
// copyFiles.ts
export const MIN_FREE_BYTES: number;
export class NoSpaceError extends Error {
  neededBytes: number;
}
export async function assertSpace(dir: string, bytes: number, freeBytes: FreeBytes): Promise<void>;
export type FreeBytes = (dir: string) => Promise<number>;
export const diskFreeBytes: FreeBytes; // fsp.statfs: bavail * bsize
export async function copyFiles(opts: {
  files: StoredFileRef[];
  live: FileStore;
  backup: FileStore;
  backupRoot: string;
  isStillStored: (stem: string) => boolean;
  freeBytes: FreeBytes;
}): Promise<{ fileCount: number; totalBytes: number; missingFiles: number }>;
// cleanUp.ts
export async function cleanUp(backupDir: string, keep?: number): Promise<void>; // keep = 30
```

`neededBytes` is how much more space must be freed: bytes to copy + `MIN_FREE_BYTES` − free.

- [ ] **Step 1: Write the failing tests.**
  - `copies current files and archived versions into the same YYYY/MM layout`; a second run copies nothing (mtime unchanged).
  - `re-copies a backed-up file with the wrong size`.
  - `a truncated live file counts as missing and does not replace the good copy`.
  - `a file gone from the live folder counts as missing only while isStillStored is true`; the others are still copied.
  - `stops before copying anything when less than 2 GB would stay free`: `NoSpaceError`, right `neededBytes`, empty backup folder.
  - `leaves no .tmp file after a failed copy`.
  - `cleanUp keeps the newest 30 nightly databases`.
  - `cleanUp keeps the files of deleted documents while a kept database lists them, then removes them`.
  - `cleanUp removes nothing when a kept database can't be read`: rejects; every database and file is still there.
  - `cleanUp leaves unknown names alone`: `notes.txt`, `db/receipts.db`, `file/2026/01/not-a-uuid.pdf`.
- [ ] **Step 2:** Run `npx vitest run server/test/backupFiles.test.ts --maxWorkers=4 --minWorkers=1`. Expected: FAIL.
- [ ] **Step 3: Implement.** Copy one file at a time to `<name>.tmp`, compare its size with `sizeBytes`, rename. `cleanUp` reads **all** kept databases before deleting anything. It then deletes the surplus databases, files matching `/^\d{4}\/\d{2}\/<uuid>\.\w+$/` that no kept database lists, and leftover `.tmp` files of the app's own names.
- [ ] **Step 4:** Same command. Expected: PASS.
- [ ] **Step 5:** Commit `feat(server): copy stored files to a backup folder`.

### Task 3: The backup service

**Files:**

- Create: `server/src/backup/service.ts`
- Modify: `shared/schemas.ts`, `client/src/types.ts`
- Test: `server/test/backupService.test.ts`

**Interfaces:**

- Consumes: Tasks 1 and 2.
- Produces:

```ts
// shared/schemas.ts
export const BackupErrorCodeSchema = z.enum([
  'NO_SPACE',
  'DATABASE_DAMAGED',
  'FOLDER_UNAVAILABLE',
  'FAILED',
]);
export const BackupStatusDTOSchema = z.object({
  configured: z.boolean(),
  running: z.boolean(),
  overdue: z.boolean(),
  lastSuccessAt: z.string().nullable(),
  fileCount: z.number(),
  totalBytes: z.number(),
  missingFiles: z.number(),
  lastError: z
    .object({ code: BackupErrorCodeSchema, neededBytes: z.number().optional() })
    .nullable(),
});
// service.ts
export interface BackupService {
  /** Starts a run and resolves when it ends; null if one is already running. Never rejects. */
  run(): Promise<void> | null;
  status(): BackupStatusDTO;
  lastAttemptAt(): Date | null; // since this process started
}
export function createBackupService(opts: {
  db: DB;
  live: FileStore;
  fileVersionsRepo: FileVersionsRepo;
  backupDir: string;
  now?: () => Date;
  freeBytes?: FreeBytes;
}): BackupService;
export const NOT_CONFIGURED: BackupStatusDTO;
```

- [ ] **Step 1: Write the failing tests.**
  - `a run writes tonight's database, the files and last-backup.json, and reports them in status`.
  - `a new service reads the last result from last-backup.json`.
  - `a corrupt last-backup.json counts as no backup yet`.
  - `a second run while one is going returns null`.
  - `a failed run keeps lastSuccessAt and sets lastError; the next good run clears it`. One case per code: no space; `DamagedDatabaseError`; backup folder is a plain file → `FOLDER_UNAVAILABLE`.
  - `a document deleted, and one uploaded, during the run are not reported missing`.
  - `missing files: the run counts as good and missingFiles is set`.
  - `a clean-up failure still counts as good`.
  - `overdue`: false at 47 h, true at 49 h; with no backup ever, false at 59 min of uptime and true at 61 min.
  - `round trip`: create documents, an archived version, tags and a Thai name; back up; restore into an empty folder by the README's steps (`file/` copied, nightly file as `db/receipts.db`). Every table's rows, every file's bytes and a search result are equal.
- [ ] **Step 2:** Run `npx vitest run server/test/backupService.test.ts --maxWorkers=4 --minWorkers=1`. Expected: FAIL.
- [ ] **Step 3: Implement.** Order: create folders → `assertSpace` for the database's own size → `createSnapshot` → `listStoredFiles(snapshot)` → `copyFiles` → record success → `cleanUp` (errors logged only). `isStillStored` asks the live `fileVersionsRepo.allFileStems()` at the moment a file is found missing. `EACCES`, `EROFS`, `ENOENT`, `ENOTDIR` and `EEXIST` while creating folders map to `FOLDER_UNAVAILABLE`; `ENOSPC` maps to `NO_SPACE`. Write `last-backup.json` through a `.tmp` rename; if that fails, log it and keep the result in memory.
- [ ] **Step 4:** Same command. Expected: PASS.
- [ ] **Step 5:** Commit `feat(server): run a full backup and remember the result`.

### Task 4: Schedule, settings and API

**Files:**

- Create: `server/src/backup/schedule.ts`, `server/src/routes/backup.ts`
- Modify: `server/src/config.ts`, `server/src/app.ts` (`AppDeps.backup?: BackupService`; mount `/api/maintenance/backup` before the maintenance router), `server/src/index.ts`, `server/test/helpers.ts` (option `backup?: boolean` that adds a service on `<tmp>-backup`, removed in `cleanup`), `docker-compose.yml`
- Test: `server/test/backupSchedule.test.ts`, `server/test/backup.routes.test.ts`, `server/test/config.test.ts`

**Interfaces:**

```ts
// config.ts: AppConfig gains
backupDir?: string;
// schedule.ts
export function isBackupDue(now: Date, lastSuccessAt: Date | null, lastAttemptAt: Date | null): boolean;
export function startBackupSchedule(service: BackupService, now?: () => Date): () => void; // returns stop
```

`docker-compose.yml` gains the volume `/volume1/docker/DMS-Backup:/backup` and the variables `TZ=Asia/Bangkok` and `BACKUP_DIR=/backup`.

- [ ] **Step 1: Write the failing tests.**
  - `isBackupDue` (local times): last success today 02:01, now 23:00 → false. Last success yesterday 02:01, now 01:59 → false, 02:00 → true. Never → true. Due but last attempt 59 min ago → false, 60 min ago → true.
  - `the schedule checks every minute and stop() ends it` (fake timers).
  - Config: `BACKUP_DIR` empty → undefined. `/data` with `/data`, `/data/backup` or `/` → throws a message naming both variables. `/data` with `/data-backup` → accepted.
  - `GET /api/maintenance/backup` returns `NOT_CONFIGURED` without a service, and the status with one.
  - `POST` → 202 with `running: true`; then 409 `BACKUP_RUNNING` while running; 409 `BACKUP_NOT_CONFIGURED` without a service.
  - `both refuse a request without a session` (`anonApp` → 401).
- [ ] **Step 2:** Run those three files with vitest (`--maxWorkers=4 --minWorkers=1`). Expected: FAIL.
- [ ] **Step 3: Implement.** Due means: the latest local 02:00 at or before `now` is later than `lastSuccessAt`, and no attempt in the last hour. The first check runs one minute after startup. The timer is `unref()`ed and stopped at shutdown.
- [ ] **Step 4:** Same command. Expected: PASS.
- [ ] **Step 5:** Commit `feat(server): back up every night and on request`.

### Task 5: Settings and the Documents page

**Files:**

- Create: `client/src/hooks/useBackupStatus.ts`, `client/src/lib/backupMessages.ts`, `client/src/pages/settings/BackupSection.tsx`, `client/src/pages/browse/BackupNotice.tsx`
- Modify: `client/src/api.ts`, `client/src/lib/errors.ts`, `client/src/pages/settings/MaintenanceTab.tsx` (section goes first), `client/src/pages/BrowsePage.tsx` (under the page header), `settings.css`, `browse.css`
- Test: a `.test.tsx`/`.test.ts` beside each new file; `client/src/api.test.ts`

**Interfaces:**

```ts
// api.ts, added to maintenanceApi
backupStatus(): Promise<BackupStatusDTO>;
startBackup(): Promise<BackupStatusDTO>;
// useBackupStatus.ts — asks again every 2 s while running
export function useBackupStatus(): {
  status: BackupStatusDTO | null; error: string | null; start(): Promise<void>;
};
// backupMessages.ts
export function backupProblem(status: BackupStatusDTO): string | null; // for Settings
export function backupNotice(status: BackupStatusDTO): string | null; // for Documents
```

Copy (Settings):

- Heading "Backup"; text "A copy of every document and its details, made each night at 02:00."; button "Back up now" (`DatabaseBackup` icon).
- Rows "Last backup" (`formatDateTime`, or "None yet") and "Contents" ("412 files, 1.8 GB"; "1 file").
- Always, when configured: "This copy is on the same NAS. If the NAS is lost, so is the copy."
- Not configured: "Backup isn't set up on this server." and no button.
- `NO_SPACE`: "Not enough free space. Free up at least {formatBytes(neededBytes)} and try again." Without a number: "Not enough free space."
- `DATABASE_DAMAGED`: "The database didn't pass its check, so this copy wasn't kept. Older backups are still there."
- `FOLDER_UNAVAILABLE`: "The backup folder can't be written to. Check that it exists on the NAS."
- `FAILED`: "The backup didn't finish. Try again, or check the server log."
- Overdue without an error: "No backup in the last 48 hours."
- Missing files: "{n} files are missing or damaged in the DMS, so they aren't in this backup." ("1 file is …, so it isn't …")

Copy (Documents, linking to `/settings/maintenance`): "The last backup didn't work." when `lastError` is set; otherwise "No backup in the last 48 hours." when overdue; otherwise nothing. If the status can't be fetched, show nothing.

- [ ] **Step 1: Write the failing tests:** each message above, singular and plural; the button is busy while running and the date updates when the run ends (fake timers); polling stops after the run ends and after leaving the page; a 409 `BACKUP_RUNNING` shows the running state rather than an error; the notice links to Maintenance and is absent when all is well, when not configured, and when the request fails.
- [ ] **Step 2:** Run `npx vitest run client/src --maxWorkers=4 --minWorkers=1`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Same command. Expected: PASS.
- [ ] **Step 5:** Commit `feat(client): show the backup in Settings and warn when it fails`.

### Task 6: End-to-end test, docs and full CI

**Files:**

- Create: `e2e/backup.spec.ts`
- Modify: `playwright.config.ts` (`BACKUP_DIR`: its own temp folder), `e2e/visual.spec.ts` and baselines, `README.md`, `CLAUDE.md` (one line on `server/src/backup/`), `docs/ROADMAP.md` (nightly backup to Shipped; "Copy the backup off the NAS" stays in the backlog)

- [ ] **Step 1:** Write `Back up now makes a backup`: upload a document, open `/settings/maintenance`, press the button, and expect a "Last backup" date and at least "1 file".
- [ ] **Step 2:** In `visual.spec.ts`, run a backup before the Settings screenshot and mask the two values, so the picture doesn't depend on timing.
- [ ] **Step 3:** README: replace "Backups" with what is copied, the same-NAS limit, and both restore procedures from the spec as numbered steps. Add **create `/volume1/docker/DMS-Backup` before redeploying** to first-time setup and to a note for existing installs. Correct the claim that every push redeploys: only if the webhook was added; otherwise click **Pull and redeploy**.
- [ ] **Step 4:** Follow the README's "One deleted document" steps on this PC with a backup made by the dev server. Fix the text wherever it doesn't work as written.
- [ ] **Step 5:** Start Docker Desktop and run `docker run --rm -e TZ=Asia/Bangkok node:20-alpine node -e "console.log(new Date(0).getHours())"`. Expected: `7`. Then run `npm run test:visual:update` with the container limited to 4 CPUs and review every changed PNG.
- [ ] **Step 6:** Run lint, format:check, typecheck, `npx vitest run --coverage --maxWorkers=4 --minWorkers=1`, build, and `npx playwright test`. Expected: all green, coverage ≥ 80%.
- [ ] **Step 7:** Commit `test(e2e): cover backup; docs: how to back up and restore`.

## After merge: on the NAS

1. Create `/volume1/docker/DMS-Backup` (File Station → `docker` → new folder).
2. Portainer → the DMS stack → **Pull and redeploy**.
3. Settings → Maintenance: the first backup starts about a minute after startup. Check that it finishes.
4. Once: follow the README to get one document back from the backup.
