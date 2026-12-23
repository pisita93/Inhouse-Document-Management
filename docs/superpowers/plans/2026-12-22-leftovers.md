# Three Leftovers — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the three things left open after the recycle bin and uploading several files: wrong upload dates on older documents, an untested clean-up timer, and fixes that had no second review.

**Architecture:** One migration corrects the dates. The start-up code moves out of `index.ts` into a function that a test can run. One independent review then covers this branch and the unreviewed fixes from Part 3 together.

**Tech Stack:** better-sqlite3, Express, Vitest. No new dependencies.

**Spec:** none. The rules are in the tasks below. Branch `fix/leftovers-3`, from `main` c3cd789.

## Global Constraints

- Every vitest command includes `--maxWorkers=4 --minWorkers=1`: this PC blue-screens under full load. A run counts only if every test file is reported.
- Ask the owner before the push and before the merge.
- `created_at` and the folders on disk stay in UTC. Only `document_date` changes: files are found by `created_at`.
- Do this before Part 4 of `2026-12-22-find-restore-upload.md`. The migration here takes number 009, so Part 4 uses 010.

## Review Focus

1. A date the migration should leave alone: typed by a user, already correct, or changed later. Test in Task 1.
2. A document in the recycle bin or with archived versions. Its date is corrected too, and its files still open. Test in Task 1.
3. Stopping the app: no timer runs on, and the database closes once. Test in Task 2.
4. An upload that ends while the "Leave while uploading?" question is open. Reviewed in Task 3.
5. Back on a phone, where the browser may skip history entries. Reviewed in Task 3; the owner tries it on a real phone.

---

### Task 1: Correct the upload date of older documents

Uploads between 00:00 and 07:00 Thai time were dated the day before, because the server took the date in UTC. New uploads are right since PR #18.

**Files:** Create `migrations/009_local_document_dates.sql`. Test: `server/test/migrations.test.ts`.

The time zone is fixed at +7 hours. Thailand has no daylight saving, and SQLite's `'localtime'` needs time zone files that the Alpine image may not have.

```sql
UPDATE documents
   SET document_date = date(created_at, '+7 hours')
 WHERE document_date = substr(created_at, 1, 10)
   AND document_date <> date(created_at, '+7 hours')
   AND id NOT IN (SELECT document_id FROM document_revisions WHERE field = 'documentDate');
```

- [ ] **Step 1: Failing tests** ("009 …"), on a database migrated up to 008, then to the end:

| `created_at`               | `document_date` before           | After        |
| -------------------------- | -------------------------------- | ------------ |
| `2026-12-21T23:30:00.000Z` | `2026-12-21`                     | `2026-12-22` |
| `2026-12-31T17:00:00.000Z` | `2026-12-31`                     | `2027-01-01` |
| `2026-12-21T16:59:59.999Z` | `2026-12-21`                     | unchanged    |
| `2026-12-21T23:30:00.000Z` | `2026-12-22` (already right)     | unchanged    |
| `2026-12-21T23:30:00.000Z` | `2026-05-01` (typed by a user)   | unchanged    |
| `2026-12-21T23:30:00.000Z` | `2026-12-21`, with a revision    | unchanged    |
| `2026-12-21T23:30:00.000Z` | `2026-12-21`, in the recycle bin | `2026-12-22` |

Every other column of each row stays the same, `created_at` and `filename` included.

- [ ] **Step 2:** Run `npx vitest run server/test/migrations.test.ts --maxWorkers=4 --minWorkers=1`. Expected: the new tests FAIL (dates unchanged).
- [ ] **Step 3:** Add the migration. Expected: PASS. Then run all of `server`.
- [ ] **Step 4:** In Part 4 of `2026-12-22-find-restore-upload.md`, rename `009_document_text.sql` to `010_document_text.sql`. Commit `fix(server): correct the upload date of older documents`.

The app copies the database before it migrates (`pre-migration-….db`), so the old dates can be recovered.

### Task 2: Test that the clean-up timers start with the app

**Files:** Create `server/src/start.ts`. Modify `server/src/index.ts`. Test: `server/test/start.test.ts`.

**Interfaces:**

```ts
// start.ts: everything main() does now, except reading the environment and handling signals
export interface RunningServer {
  port: number; // the real one, also when cfg.port is 0
  stop(): Promise<void>; // stops both timers, closes the server, then the database
}
export function startServer(
  cfg: AppConfig,
  options?: { testResetEnabled?: boolean },
): Promise<RunningServer>;
```

`index.ts` keeps `loadConfig(process.env)`, `E2E_RESET_ENABLED`, SIGINT and SIGTERM (`stop()`, then exit 0), and the fatal log with exit 1.

- [ ] **Step 1: Failing tests**, with a temporary data folder, port 0 and fake timers (only `Date`, `setTimeout`, `setInterval`):
  - A document deleted 31 days ago, and its file, are still there 23 hours after the start and gone after 25 hours.
  - With a backup folder set and the start at 01:00, a backup exists after 02:00. Without one, none is made.
  - `/api/health` answers 200 on `port`.
  - After `stop()`, moving the clock two days on removes nothing, and the database file can be deleted (on Windows that shows it is closed).
- [ ] **Step 2:** Run `npx vitest run server/test/start.test.ts --maxWorkers=4 --minWorkers=1`. Expected: FAIL, `start.ts` doesn't exist.
- [ ] **Step 3:** Move the code without changing its order. Expected: PASS.
- [ ] **Step 4:** Prove the test works: remove the `startPurgeSchedule` line, see the first test fail, and put it back.
- [ ] **Step 5:** Build, start the compiled server once, stop it with Ctrl+C, and check that it exits with 0. Update `index.ts` in the Architecture section of `CLAUDE.md`. Commit `refactor(server): make the start-up testable`.

### Task 3: The second review

- [ ] **Step 1:** Run the full checks: lint, format:check, typecheck, coverage, build, then Playwright on Chromium and Firefox.
- [ ] **Step 2:** Make one review package for `29b418b..HEAD`. It covers the unreviewed fixes `2e45e29`, `b50d1ef` and `246551a`, and Tasks 1 and 2. Give it to one independent, read-only reviewer with the Review Focus above, and ask in particular about:
  - `useLeaveGuard.ts`: the extra history entry with Back, Forward, reload, a second upload straight away, and the session ending during an upload.
  - `useUploadQueue.ts`: any way left to send a file twice, or to show a file as uploaded when it wasn't.
  - `acceptedFiles.ts`: different files wrongly taken as the same one.
- [ ] **Step 3:** Fix what is Critical or Important, each with a test that failed first, and run the full checks again. List the rest for the owner.
- [ ] **Step 4:** Ask the owner before pushing and merging. When the image is built, they redeploy, and check one document that was uploaded before 07:00.
