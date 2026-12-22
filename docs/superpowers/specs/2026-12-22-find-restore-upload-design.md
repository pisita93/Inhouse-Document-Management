# Search, Recycle Bin, Several Files, Text in Files — Design

**Date:** 2026-12-22
**Status:** Waiting for the owner's approval.
**Scope:** Four features, built and released one at a time in this order. Replaces steps 1 and 2 of
[Ask Your Documents](./2026-12-22-ask-documents-design.md).

The owner also decided **not** to build: an automatic copy of the backup off the NAS, expiry reminders, and a spending
summary.

## Intent

Two people keep household and company papers here, mostly with Thai names. Finding a document should work with whatever
word they remember, a wrong delete should be easy to undo, and adding a pile of files should not take one form each.

## 1. Search that works for Thai

Today the index splits text at spaces, and Thai has none between words: in a test with typical names, 3 of 11 Thai words
were found. Symbols such as the `-` in `INV-2026` cause an error.

- A document matches when **every** word typed (split at spaces) appears **anywhere** in its name, note, short note,
  tags, category or original file name. Upper and lower case, and letters with and without
  accents, are the same. Invisible characters copied from web pages are ignored. _(Extended after review.)_
- `%`, `_`, `"`, `-` and `*` are ordinary characters.
- Documents with every word in the name come first, then newest first.
- Tags may contain Thai (any letters, marks and digits; the other rules stay).
- No database change. The search reads the documents, tags and categories themselves. _(Changed while building: the copy
  in `documents_fts` keeps a tag's old name after a rename.)_

**Approaches.** _Match anywhere (chosen):_ finds everything, simple. It reads every document's text on each search, which
is fine up to many thousands of documents, and it can give an extra result ("ยา" also finds "ยาง"). _Split Thai into words
(earlier design):_ fewer extra results, but it misses words when the split is wrong, and the triggers would depend on a
function only this app has. _FTS5 trigram:_ can't find words under three characters, such as "รถ".

## 2. Recycle bin

- **Delete** moves a document to the recycle bin. It disappears from the list, search and its own page.
- **Settings → Recycle bin** lists deleted documents: name, who deleted it, when, and how many days are left. Each has
  **Restore** and **Delete forever** (with a confirmation).
- Restoring brings back everything: tags, category, history, and every file version.
- After 30 days the app deletes it for good, files included. It checks every hour, starting a day after startup, so that a database restored from a backup can be rescued first.
- Deleted documents stay in the nightly backup until they are gone for good, and then as long as before.
- The confirmation when deleting says: "It moves to the recycle bin, where you can restore it for 30 days."

**Approaches.** _A mark on the document (chosen):_ nothing moves on disk, so restore can't fail halfway. Every query must
leave out marked rows; tests cover each one. _Move rows and files elsewhere:_ keeps queries simple, but has many ways to
lose something halfway.

## 3. Upload several files at once

- The drop area and file picker accept up to 50 files. One file works exactly as today.
- With two or more, each file becomes its own document. Type, category, tags and notes are entered once for all. Each file
  has its own name, filled in from the file name, and can be removed from the list.
- If the type needs an invoice date and amount, each row has its own date and amount.
- Files upload one after another, each with its state: waiting, uploading (percent), done (link), or failed (reason).
  One failure doesn't stop the rest. **Try again** sends only those that failed. **Cancel** stops the current and
  remaining files; finished ones stay.
- Leaving the page during an upload asks first.

**Approaches.** _One request per file, in turn (chosen):_ no server change, and the server holds only one file in memory.
_One request for all:_ a single failure loses everything, and memory use adds up.

## 4. Search inside PDFs and scans

- After an upload or a replacement, the app reads the text of the current file in the background, one file at a time, at
  low priority. Existing documents are read too.
- **Text files:** read directly. **PDFs:** `pdftotext`, page by page. **Pages with almost no text, and images:** OCR with
  Tesseract, Thai and English. Audio and video are skipped.
- Search also looks in this text. Name matches still come first, and a result found only inside a file says
  "Found on page 3" with a short extract.
- Settings → Maintenance shows how many files are read, waiting or failed, with **Try again**.
- A damaged file can't stop the app: each step runs as a separate process with a time limit.
- Everything stays on the NAS.

**First a trial.** How well OCR reads Thai scans is the big unknown. Before building, about 10–20 of the owner's real
files are read on this PC, and the owner judges the result. The files and their text never enter the repository or leave
the PC. If scans read badly, only PDFs that already contain text are included.

Checked on 2026-12-22: Tesseract 5.5.1 with Thai data and poppler 25.12 install in the `node:20-alpine` image.

**Costs.** The image grows by the two tools and about 24 MB of language data. The text is part of the database, so each
nightly copy grows too. The NAS works harder for a while after the first start.

## Out of scope

- Answers written by a language model (step 3 of the earlier design stays in the backlog).
- Similar-meaning search ("แอร์" for "เครื่องปรับอากาศ"), and spelling mistakes.
- Restoring single file versions, and different categories or tags per file in one upload.

## Errors

| Case                                        | Behaviour                                                       |
| ------------------------------------------- | --------------------------------------------------------------- |
| Restore when the category was deleted       | Restored without a category, as deleting a category does today  |
| Permanent delete fails on a file            | Logged; the orphan clean-up removes the file later              |
| Backup folder or bin purge fails at startup | The app still starts                                            |
| A file can't be read as text                | Two more tries, then listed as failed; the document still works |

## Testing

Each part has unit and integration tests, one end-to-end test, and the accessibility and 375 px checks. Part 2 tests that
a deleted document is absent from **every** read: list, search, page, file, versions, history, tag counts.
