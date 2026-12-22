# Backup Outside the NAS — Design

**Date:** 2026-12-22
**Status:** Proposed. Waiting for the decisions in [Open questions](#open-questions).
**Scope:** A backlog item from [`docs/ROADMAP.md`](../../ROADMAP.md).

## Goal

If the NAS is lost, broken, stolen or encrypted by malware, every document and
its details can be brought back from a copy kept somewhere else, and someone has
checked that this works.

## Current state

- `DATA_DIR` holds everything: `db/receipts.db` and `file/<YYYY>/<MM>/…`.
- The README says that backing up that one folder backs up everything. That is
  true of the contents, but not of **how** they are copied. The database runs in
  WAL mode (`db/connection.ts`), so recent changes can sit in
  `receipts.db-wal`. A tool that copies the files while the app is writing can
  get a mix of old and new content.
  [SQLite lists this as a way to corrupt a database](https://sqlite.org/howtocorrupt.html)
  and recommends its backup API for a live database.
- The only backup the app makes is before a file name repair
  (`routes/maintenance.ts`). It lands in `DATA_DIR/db/backups/`, on the same
  disks as the original, and nothing deletes old ones.
- Migrations run by themselves at startup (`index.ts`), and every push to `main`
  redeploys. A bad migration would change the only copy of the database.
- Whether the folder is copied off the NAS today isn't recorded in this repo.

## Decisions

- **Split the work.** The app makes a safe copy of its own database every night.
  Synology Hyper Backup copies the whole folder off the NAS. Each does the part
  it is good at.
- **The app never holds the keys to the outside copy.** Destination and
  encryption settings stay in DSM.
- **The app never claims more than it knows.** It can say "Database copied last
  night". It can't see Hyper Backup, so it never says "Your documents are backed
  up". DSM notifications cover that half.
- **A backup counts only after a restore has been tried.** The restore check is
  part of this feature, not an extra.

Alternatives we rejected:

- **The app copies everything to a second disk or share.** It would need its own
  versions, clean-up and encryption, and malware that reaches the app reaches
  the copy as well.
- **The app uploads to cloud storage.** It would hold cloud credentials while it
  has no login of its own.
- **RAID or a snapshot on the same NAS.** Useful, but gone together with the NAS.

## Out of scope

- A restore button in the app. Restoring replaces everything, so it stays a
  deliberate manual step.
- Downloading the database from the browser. Without authentication, anyone on
  the network could take it.
- Backing up other apps on the NAS.

## Part 1 — nightly database copy

New `server/src/db/backup.ts`. The file-naming helpers in `routes/maintenance.ts`
(`backupStem`, `reserveBackupFile`) move there, so repairs and nightly copies
share one implementation.

`createSnapshot(db, dir, now)`:

1. Runs `db.backup()` to `nightly-YYYYMMDD.db.tmp`. This is safe while people
   use the app.
2. Opens the copy, runs `PRAGMA journal_mode = DELETE` and
   `PRAGMA integrity_check`. The first turns it into one self-contained file: a
   copy made by `db.backup()` is still marked as WAL.
3. Renames it to `nightly-YYYYMMDD.db` only if the check says `ok`. Otherwise it
   deletes the `.tmp` file and reports an error.
4. Keeps the newest 14 `nightly-*.db` files and deletes older ones. It never
   touches `receipts-*.db`, the copies made before a repair.

Copies go to the existing `DATA_DIR/db/backups/`.

**Don't use `VACUUM INTO`** as a shortcut. SQLite
[may renumber rowids](https://www.sqlite.org/rowidtable.html) in tables without an
`INTEGER PRIMARY KEY`. `documents` is one of them, and search joins
`documents_fts` to it by rowid, so a renumbered copy could return the wrong
documents.

**Schedule.** An hourly check started from `index.ts` runs the copy once per
local day after 02:00, and at startup when the newest copy is more than 24 hours
old. It needs `TZ` in `docker-compose.yml`, as
[Expiry Reminders](./2026-12-22-expiry-reminders-design.md) does. Whichever is
built first adds `TZ` and the small daily scheduler; the other reuses them.

**Before migrations.** When `runMigrations` finds migrations to apply on a
database that has documents, the app first writes `pre-migration-<name>.db`. If
that copy fails, the app stops and leaves the database alone. This makes `main()`
in `index.ts` asynchronous. The newest five are kept.

## Part 2 — copy off the NAS

A README section that replaces today's "Backups" text:

1. In Hyper Backup, create a folder task for the app's data folder, daily at
   03:00, after the nightly copy.
2. Pick a destination that isn't this NAS: a USB drive kept elsewhere, another
   NAS, or cloud storage. Hyper Backup
   [supports all three](https://www.synology.com/en-us/dsm/7.4/software_spec/hyper_backup).
3. Turn on client-side encryption for any destination outside the home or
   office, and keep the key somewhere other than the NAS.
4. Turn on version rotation, the integrity check, and failure notifications.

The folder copy still includes the live `receipts.db`. The restore steps use the
nightly file instead.

**Order matters.** The database is copied first and the files after. A document
uploaded in between leaves a file with no row, which the orphan sweep handles. The
other order could leave a row with no file. A document deleted in between can
still be listed with its file gone, and the restore check reports it.

## Part 3 — restore check

`npm run backup:check -- <restored folder>` runs on any computer with Node, on a
copy restored from the outside backup. It never writes to that folder. It:

1. picks the newest `nightly-*.db` and runs `PRAGMA integrity_check`,
2. builds the path of every current file and archived version, with the same
   rules as `storage/fileStore.ts`,
3. checks that each file exists and has the size stored in the database, and
4. prints totals and the ids of missing or wrong-size files, not their names,
   and exits with an error if there are any.

The README gets restore steps: stop the stack, put the folder back, copy the
chosen nightly file to `db/receipts.db`, delete any `receipts.db-wal` and
`receipts.db-shm`, start the stack. Those two files belong to the old database
and must not be applied to the restored one.

Do a restore check after setting this up, then every six months. An
[expiry reminder](./2026-12-22-expiry-reminders-design.md) on a "Restore check"
document works well for that.

## API and UI

| Method & path                              | Behaviour                                                |
| ------------------------------------------ | -------------------------------------------------------- |
| `GET /api/maintenance/backup`              | `{ lastSuccessAt, lastError, fileName, sizeBytes }`      |
| `POST /api/maintenance/backup`             | Makes a copy now. `409 BACKUP_RUNNING` if one is running |
| `POST /api/maintenance/backup/check-files` | Runs Part 3's file check against the live data           |

Settings → Maintenance gets a **Database copy** section
(`pages/settings/DatabaseCopy.tsx`): when it last worked, its size, **Copy now**,
**Check stored files**, and this sentence: "This copy is on the NAS itself. Use
Hyper Backup to keep one somewhere else." If the last good copy is more than 48
hours old, a warning appears there and on the Browse page.

The status comes from the files in the backup folder plus the last error in
memory, so there is no new table.

## Error handling

| Case                             | Behaviour                                                     |
| -------------------------------- | ------------------------------------------------------------- |
| Disk full or folder not writable | `.tmp` removed, error logged and shown; older copies are kept |
| Integrity check fails            | Copy discarded; the UI says the database needs attention      |
| Restart during a copy            | Leftover `.tmp` removed at startup; the copy runs again       |
| Clean-up fails                   | The new copy still counts; the error is logged                |

## Testing

- **Snapshot:** opens as one file with no `-wal`; includes a change made just
  before; search results match the original; a failed check leaves no file.
- **Clean-up:** keeps 14, ignores `receipts-*.db` and unknown files.
- **Schedule:** fake clock: once per day, caught up after downtime, never two at
  once.
- **Before migrations:** a copy is made only when something is pending; a failed
  copy stops startup with the database unchanged.
- **Restore check:** a good folder passes; a missing file, a wrong size, a
  missing archived version and a damaged database each fail with a clear message.
- **UI:** success, error, running, and the 48-hour warning.
- **By hand, once:** restore from the real outside copy and open five documents.
  No automated test replaces this.

## Open questions

1. **Is the data folder already copied off the NAS?** If so, part 2 may only
   need the 03:00 start time and the restore check.
2. **Where should the outside copy live?** A USB drive costs least but has to be
   plugged in and kept elsewhere. Cloud storage runs by itself and has a monthly
   fee. A second NAS is the fastest to restore from.
3. **How much work is it acceptable to lose?** This spec assumes one day.
