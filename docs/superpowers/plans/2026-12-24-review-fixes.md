# Review Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix what the independent reviews of 2026-12-24 found and that was not fixed at once.

**Where it comes from:** PRs #20 to #24 were merged without a second pair of eyes. On 2026-12-24 a fresh reviewer read them: nothing critical, five important findings (Tasks 1 to 5) and four small ones (Tasks 6 to 9). Task 10 has two small leftovers of the permissions review; its other findings were fixed before that part was merged. Each finding was compared with the code on the same day and is still there. "Proved" means that a test showed it.

**Tech Stack:** Express 4, better-sqlite3, React 18, Vitest, Playwright. No new dependency.

**Spec:** [2026-12-23-five-features-design.md](../specs/2026-12-23-five-features-design.md) and [design-system.md](../../design-system.md).

**Branch:** `fix/review-findings` from `main`. One commit a task. Tasks don't depend on each other; the order is what hurts people most first.

## Global Constraints

- Each fix starts with a test that shows the problem and fails.
- Vitest with at most 4 workers (`--maxWorkers=4 --minWorkers=1`), one agent at a time: this PC crashes under full load.
- What a person can't see is never named or told apart from what doesn't exist.
- No inline `style`; colours only in `theme.css`; controls at least 44 px on a phone.
- Ask the owner before each push and merge.

## Ask the owner first

1. Task 6: does anyone use an iPhone with iOS 15 or 16? If so, do it right after Task 2.
2. Task 10, step 2: may people of the category "Board" read in a document's history that it was in "Payroll" before?

---

## Important

### Task 1: The filter panel keeps the focus while you type

**Problem (PR #24, proved):** `BrowsePage` hands `FilterSheet` a new `onClose` on every render, and the effect with `[open, onClose]` then runs again and focuses "Close filters". On a computer, typing an invoice date in **More filters** jumps to the Close button after the first digit of the year; the short note after a pause of 250 ms. The next Space or Enter closes the panel. Since the new look this panel is the only way to these filters.

**Files:** Modify `client/src/components/FilterSheet.tsx`. Test `client/src/components/FilterSheet.test.tsx`, `e2e/documents-list.spec.ts`.

- [ ] **Step 1: Failing tests.** Unit: render the open sheet with a text field in it, focus the field, render again with a new `onClose` function; the field still has the focus, and Escape calls the **new** function. e2e: open **More filters**, type a short note with `pressSequentially` (not `fill`, which hides this), wait until the address has it, and type on; the field holds the whole text and the focus.
- [ ] **Step 2: FAIL**, then keep `onClose` in a ref, and let the effect depend on `[open]` only. **PASS.**
- [ ] **Step 3: Commit** `fix(client): keep the focus in the filter panel`.

### Task 2: The ZIP says what it left out

**Problem (PR #22, proved):** `routes/zip.ts` drops ids that were deleted, or hidden from this person, without a word. Someone selects 10 invoices for the accountant, a colleague deletes one, and the ZIP has 9. The spec says "is skipped, and the result says so".

**Files:** Modify `server/src/routes/zip.ts`. Test `server/test/zip.test.ts`, `server/test/visibility.test.ts`.

- [ ] **Step 1: Failing tests.** Two ids, one deleted: the ZIP has the file and `Missing files.txt` with "1 selected document was deleted or isn't available." Three ids, two gone: "2 selected documents were deleted or aren't available." A hidden document and an unknown id give the same ZIP text, without a name. Nothing left out: no text file. A file missing on disk is still listed by name, and both can be in one text file. All gone stays 404.
- [ ] **Step 2: FAIL**, then pass the number of distinct ids without a document to `sendZip`. **PASS.**
- [ ] **Step 3: Commit** `fix(server): say in the ZIP what was left out`.

### Task 3: A download that is cut off closes its file

**Problem (older, `96c100b`, proved):** in `routes/fileResponse.ts` `stream.pipe(res)` doesn't close the file when the browser goes away. Each time someone leaves while a video or large PDF loads, one file stays open until the restart; the space of a file deleted meanwhile isn't freed.

**Files:** Modify `server/src/routes/fileResponse.ts`. Test `server/test/fileResponse.test.ts`.

- [ ] **Step 1: Failing test.** Serve a file of 40 MB over a real port, cut the request after the first piece, and wait until the stream from `store.openStream` is `destroyed`. A complete download still works, and a read error still answers 410 as before.
- [ ] **Step 2: FAIL**, then `res.on('close', () => stream.destroy())`, as `routes/zip.ts` does. **PASS.**
- [ ] **Step 3: Commit** `fix(server): close the file of a download that was cut off`.

### Task 4: Uploads may take longer than five minutes

**Problem (older, mechanism proved, not tried with the app):** Node ends a request that takes longer than 300 s to arrive (`requestTimeout`), also while data keeps coming. A video of 2 GB at 5 MB/s sent to port 5900 fails every time, though the page promises 4 GB. Through the Synology proxy it probably works; not checked.

**Files:** Modify `server/src/start.ts`. Test `server/test/start.test.ts`.

- [ ] **Step 1: Failing test.** `startServer` returns or exposes a server whose `requestTimeout` is `UPLOAD_TIMEOUT_MS` (6 hours: 4 GB at 200 KB/s) and whose `headersTimeout` is still at most 60 s.
- [ ] **Step 2: FAIL**, then set `server.requestTimeout` right after `app.listen`. Not 0: a connection that never ends would hold its memory for ever. **PASS.**
- [ ] **Step 3:** Once by hand: an upload slowed down to take more than six minutes, sent straight to the port, is stored.
- [ ] **Step 4: Commit** `fix(server): let a large upload take its time`.

### Task 5: Enter adds the tag that was typed

**Problem (older; PR #22 widens it; read in the code):** in `TagChipInput` the first suggestion is always chosen, and suggestions are "contains" matches by name. With "income tax" there, typing "tax" and Enter adds "income tax", even if "tax" exists. In the dialog for several documents that can hit 100 of them, and tags can't be removed from many at once.

**Files:** Modify `client/src/components/TagChipInput.tsx`. Test `client/src/components/TagChipInput.test.tsx`.

- [ ] **Step 1: Failing tests.** Where new tags are allowed: "tax" and Enter adds "tax", with the list open and "income tax" in it; no option is `aria-selected`, and there is no `aria-activedescendant`; Arrow down and Enter adds "income tax"; Arrow up starts at the last one; a click on a suggestion still works. In the filter (`allowCreate={false}`): "tax" and Enter takes the exact "tax" if it exists, otherwise the first suggestion, as today.
- [ ] **Step 2: FAIL**, then start with no active suggestion (`-1`); in the filter start with the exact match, or else the first. **PASS.** Existing tests that rely on the first one being chosen change with it.
- [ ] **Step 3: Commit** `fix(client): add the tag that was typed`.

---

## Small

### Task 6: Scan on older iPhones

**Problem (PR #23, not proved, needs a device):** Safari 15 to 16.6 knows `createImageBitmap` only in part. If `imageOrientation: 'from-image'` is what is missing, every photo there "can't be read as a photo".

**Files:** Modify `client/src/lib/scan/preparePage.ts`. Test `client/src/lib/scan/preparePage.test.ts`, `e2e/scan.spec.ts` if there is one for photos.

- [ ] **Step 1: Failing test.** When `createImageBitmap` rejects, the photo is loaded in an `<img>` (`URL.createObjectURL`, `decode()`), drawn upright from `naturalWidth` and `naturalHeight`, and the address is revoked. When that fails too: `UnreadablePhotoError`, as today.
- [ ] **Step 2:** FAIL, implement, PASS. In a real browser with `createImageBitmap` replaced by one that rejects, the sideways test photo is upright.
- [ ] **Step 3: Commit** `fix(client): read photos on older iPhones`.

### Task 7: A session that ends doesn't lose a scan

**Problem (PR #23, read in the code):** a 401 sets the user to null, and `App` then shows only the sign-in page. Twenty scanned pages, or a form that was filled in, are gone without a question. Rare: sessions last 30 days and renew.

**Files:** Modify `client/src/auth/AuthProvider.tsx`, `client/src/App.tsx`, `client/src/pages/SignInPage.tsx`. Tests beside them, `e2e/auth.spec.ts`.

- [ ] **Step 1: Failing tests.** After a 401 while signed in, the page stays mounted but `inert` and invisible, with the sign-in form in front and "Your session has ended. Sign in again."; the same person signs in and finds the page as it was; **another** person gets a fresh page and nothing of the first one's, not even for a moment in the DOM. Sign out by hand still drops everything.
- [ ] **Step 2:** FAIL, implement (the user of the page is kept until someone signs in; `AppShell` has the user's id as its `key`), PASS. What the first person saw is still in the memory of the browser until then: hide it fully, not behind a see-through layer.
- [ ] **Step 3: Commit** `fix(client): keep the page when the session ends`.

### Task 8: Tall dialogs scroll

**Problem (older, read in the CSS):** `.dms-dialog` has no height limit. On a phone held sideways, or at high zoom, the buttons of a tall dialog can't be reached.

**Files:** Modify `client/src/styles/components.css`. Test `e2e/ui-quality.spec.ts`.

- [ ] **Step 1: Failing test.** At 667 × 320, "Add tags" with 15 tags, and "Who can see" with several members: Cancel and the confirm button can be scrolled into view and are 44 px high.
- [ ] **Step 2:** FAIL, then `max-height: 100%; overflow-y: auto` on the dialog (the overlay has the padding). PASS. The list of people in `settings.css` then needs no height of its own.
- [ ] **Step 3: Commit** `fix(client): let tall dialogs scroll`.

### Task 9: Long Thai names in a ZIP

**Problem (PR #22, worked out, not tried):** `zipNames` allows 150 characters. In Thai that is 450 bytes, and Linux, the NAS and Android take 255 bytes for a name, so unpacking fails there. Windows is fine.

**Files:** Modify `server/src/lib/zipNames.ts`. Test `server/test/zipNames.test.ts`.

- [ ] **Step 1: Failing test.** 150 Thai letters give a name of at most 240 bytes in UTF-8, with " (2)" and the ending counted; no letter is cut in half and no vowel or tone mark is left without its letter (cut with `Intl.Segmenter`, or before a combining mark); two names that differ only after the cut still get different names; a Latin name of 150 characters stays as it is.
- [ ] **Step 2:** FAIL, implement, PASS.
- [ ] **Step 3: Commit** `fix(server): keep names in a ZIP short enough for every system`.

### Task 10: Two leftovers of the permissions review

- [ ] **Step 1: The date of a tag.** `GET /api/tags` gives a member `createdAt`. Someone who tags their own document "layoffs" can see that the name is older, so it was used before. No screen shows the date. Make `createdAt` optional in `TagDTOSchema` and leave it out for members in `db/tagsRepo.ts`. Test in `server/test/visibility.test.ts`; admins still get it.
- [ ] **Step 2: Names in the history** (only if the owner says no to question 2). A document moved from "Payroll" to "Board", both restricted, shows "Payroll" in its history to the people of "Board". For a viewer who can't see that category, show "a restricted category" instead. Revisions hold names, not ids: compare with the names of the restricted categories the viewer can't see. If the owner says yes, write it in the README under "Who can see what".
- [ ] **Step 3: Commit** `fix(server): small leaks around restricted categories`.

---

## Finish

- [ ] All checks of `CLAUDE.md`, both browsers, and the Chromium run in Docker (Task 8 may change pictures).
- [ ] One fresh reviewer for the whole branch, then `docs/ROADMAP.md`.
- [ ] Ask the owner, then push, PR and merge. The owner redeploys by hand in Portainer.

## Looked at and left as it is

- A `.docm` renamed to `.docx`, or an `.msi` renamed to `.doc`, is stored: it is only ever downloaded.
- No `nosniff` header: the server chooses the types and never serves HTML or SVG.
- "Who can see" counts the documents when the dialog opens, not again on Save.
- A document in a switched-off category can only be edited after moving it to another one.
- A video can't be wound forward before it is loaded (no Range requests).
- A phone that drops the browser tab while the camera is open loses the scan.
