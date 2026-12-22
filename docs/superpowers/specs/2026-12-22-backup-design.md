# Nightly Backup — Design

**Date:** 2026-12-22
**Status:** Approved by the owner on 2026-12-22. Replaces the first draft of the same day ("Backup Outside the NAS").
**Scope:** The backup item in [`docs/ROADMAP.md`](../../ROADMAP.md).

## Intent

The NAS holds the only copy of the owner's documents. If someone deletes the wrong thing, or an update or crash damages
the database, there is nothing to go back to. The app should copy itself every night to a second folder, without anyone
remembering to do it, and say so when that stops working.

## Goals

- A complete copy (database and files) every night in a second folder on the same NAS.
- Any of the last 30 backups can be restored in full.
- A failed or overdue backup is visible in the app.
- The result is a plain folder that can be copied to a PC, USB drive or cloud later.

## Non-goals

- **Surviving the loss of the NAS or its drives.** The owner chose the same drive for now. The app must say this and
  never claim that documents are "safe".
- A Restore button, or undelete for one document. Restoring is a deliberate manual step, described in the README.
- Encryption, cloud uploads, and configurable times or retention.

## Anti-goals

- The backup fills the drive and stops the DMS itself.
- The backup quietly stops and nobody notices.
- A bug in the backup deletes or changes live data.

## Constraints

- The database runs in WAL mode, so copying `receipts.db` as a plain file can give a damaged copy. SQLite's backup API
  (`db.backup()`) is safe while the app is in use.
- The container sees only the folders in `docker-compose.yml`, so the second folder needs its own mount.
- Stored files never change once written: each has its own UUID name. A backup only has to copy new ones.
- No new runtime dependencies. Uploads can be up to 4 GB, so files are copied on disk and never read into memory.
- Merging does not update the NAS. The owner redeploys in Portainer.

## Approaches

- **A. The app backs itself up (used here).** Little setup, and the app knows whether it worked. Needs one more folder
  mount and about as much space again as the documents. Recommended by Claude and approved by the owner.
- **B. Hyper Backup copies the folder.** Keeps versions efficiently and adds a cloud or USB destination easily, but the
  owner sets it up in DSM, the app still has to make the safe database copy, and it can't tell if the backup worked.
- **C. A scheduled script in DSM.** Dropped: it lives outside the repo, is untested, and has the WAL problem.

A and B combine later: Hyper Backup can be pointed at the finished backup folder.

## Design

### Folder

| On the NAS                   | In the container | Variable             |
| ---------------------------- | ---------------- | -------------------- |
| `/volume1/docker/DMS-Backup` | `/backup`        | `BACKUP_DIR=/backup` |

```text
DMS-Backup/
  db/nightly-20261223.db      one or more per day, newest 30 days kept
  file/2026/12/<uuid>.pdf     same layout as the live folder
  last-backup.json            result of the last run
```

Without `BACKUP_DIR` (development) the feature is off and Settings says it isn't set up. The live folder and the backup
folder must not contain each other; the server refuses to start if they do.

### One backup run

1. Copy the database with `db.backup()` to a `.tmp` file. Turn off WAL in the copy so it is a single file, run
   `PRAGMA integrity_check`, then rename it to `nightly-YYYYMMDD.db`. A later run on the same day
   gets its own `nightly-YYYYMMDD-HHmmss.db`: replacing the first would lose files deleted since. _(Changed after review.)_
2. Read the list of files, current and archived versions, from that copy.
3. Work out what is missing from the backup folder. If copying it would leave less than 2 GB free, stop with an error
   before copying any file.
4. Copy each missing or wrong-size file to a `.tmp` name, check its size, and rename it.
5. A file the copy lists but the live folder lacks: if the document was deleted meanwhile, ignore it. Otherwise count
   it as missing and report it. A file that can't be read counts the same. The other files are still copied.
6. Clean up: keep the nightly databases of the newest 30 days, then remove a backed-up file only when **none** of the kept databases
   lists it. If any kept database can't be read, remove nothing. This also runs when a backup stops for lack of space, so
   expired copies make room for the next try. After any other failure nothing is removed.
7. Write `last-backup.json`.

Clean-up touches only names matching the app's own patterns inside `BACKUP_DIR`. Nothing in a run writes to or deletes
from the live folder. Only one run happens at a time.

### When

- Every night at 02:00 local time, which needs `TZ=Asia/Bangkok` in `docker-compose.yml`.
- Shortly after startup, if the latest 02:00 passed without a good backup since.
- After a failed run, again every hour until one works. _(Added while planning.)_
- When someone presses **Back up now**.

### Before an update changes the database

When startup finds migrations to apply to a database that has documents, it first writes a checked copy to
`DATA_DIR/db/backups/pre-migration-YYYYMMDD-HHmmss.db`. If that fails, the server stops with the database unchanged. The
newest five are kept. This works without `BACKUP_DIR`.

### API

Both need a signed-in account, like the rest of `/api`.

| Method & path                  | Behaviour                                                                                         |
| ------------------------------ | ------------------------------------------------------------------------------------------------- |
| `GET /api/maintenance/backup`  | `{ configured, running, lastSuccessAt, fileCount, totalBytes, missingFiles, lastError, overdue }` |
| `POST /api/maintenance/backup` | Starts a run: 202. `409 BACKUP_RUNNING`, or `409 BACKUP_NOT_CONFIGURED`                           |

`overdue` is true when backup is set up and the last good one is more than 48 hours old, or there has never been one and
the server has been up for an hour. A run with missing files counts as good but shows a warning.

### Settings → Maintenance

```text
Backup                                                  [ Back up now ]
A copy of every document and its details, made each night at 02:00.
Last backup   23 Dec 2026, 02:00
Contents      412 files, 1.8 GB
This copy is on the same NAS. If the NAS is lost, so is the copy.
```

While running, the button is busy and the page checks every two seconds. When a backup failed or is overdue, the reason
appears here, and the Documents page shows one line linking here: "The last backup didn't work." or "No backup in the
last 48 hours." or "Some files are missing or damaged."

### Restoring (README)

- **Everything:** stop the stack; rename the live folder to keep it; create a new one; copy in `file/`, and the chosen
  `nightly-*.db` as `db/receipts.db`; start the stack. Changes made after that night are lost.
- **One deleted document:** copy the backup folder to a PC, set it up the same way, run the app there against the copy,
  download the document, and upload it again to the NAS.

After the first deploy, the owner tries the second procedure once. A backup counts only when a restore has worked.

### README corrections

Replace "Backups", and fix the claim that every push redeploys the stack: that holds only if the webhook was added. Add
the steps to **create `/volume1/docker/DMS-Backup` before redeploying**. Docker on Synology refuses to start a
container whose mounted folder doesn't exist.

## Errors

| Case                           | Behaviour                                                              |
| ------------------------------ | ---------------------------------------------------------------------- |
| Not enough space               | Nothing copied; the message says how much is needed                    |
| Folder not writable            | The DMS still starts and works; the backup shows the error             |
| Database copy fails its check  | Copy discarded, older ones kept; says the database needs attention     |
| Restart in the middle of a run | Leftover `.tmp` files removed; the next run continues where it stopped |
| Clean-up fails                 | The backup still counts; the problem is logged                         |

## Testing

- A real round trip: create documents with archived versions, back up, delete everything, restore by the README's steps,
  and compare every row, file and a search result.
- A file deleted live stays in the backup while any kept database lists it, and goes afterwards.
- Unreadable nightly database: nothing is removed. Unknown files in the folder are never touched.
- Not enough space, unwritable folder, missing live file, interrupted run, two runs at once.
- Schedule with a fake clock: once a day, catches up after downtime.
- Migration copy: only when something is pending; a failure leaves the database unchanged.
- Settings and Documents page: every state above. End-to-end: **Back up now** shows a finished backup.

## Left to the builder

- Module boundaries, and how free space is simulated in tests.
- Exact wording of messages not quoted here.
