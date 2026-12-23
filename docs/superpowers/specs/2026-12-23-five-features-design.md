# Duplicates, Office Files, Several Documents, Phone Scans, Permissions — Design

**Date:** 2026-12-23
**Status:** Waiting for the owner's approval.
**Scope:** Five features, built and released one at a time in this order. Search inside PDFs and scans
([design](./2026-12-22-find-restore-upload-design.md), section 4) stays planned; it waits for the owner's sample files.

## 1. Warn about a file that is already stored

Today nothing checks this. The same file can be stored any number of times, and when the connection drops just after a
file has arrived, "try again" stores it twice.

- The server compares the file's contents (SHA-256), not its name. If a document already has exactly this file, nothing is
  stored, and the page says "This file is already stored as “Lease 2026”." with a link and **Upload anyway**.
- In a list of files, only that row waits for an answer; the others go on.
- Only current files of documents that aren't in the recycle bin count. Older versions don't.
- Replacing a document's file with the same file is refused: "This is the file the document already has."
- Files stored before this feature are read once in the background after the update, so they count too.

**Approaches.** _Check on the server after sending (chosen):_ works for every file size and on plain HTTP; a duplicate is
sent once for nothing, which is quick on the office network. _Check in the browser before sending:_ saves that, but browsers
only allow it over HTTPS and must hold the whole file (up to 4 GB) in memory.

**Limit.** A photo of the same paper taken twice, or a PDF exported twice, is a different file and isn't noticed.

## 2. Word, Excel and PowerPoint

- `.doc`, `.docx`, `.xls`, `.xlsx`, `.ppt` and `.pptx` can be uploaded, searched by their details, replaced and
  downloaded. Password-protected ones too.
- The contents must match the name, as for other files. Files with macros (`.docm`, `.xlsm`, `.pptm`) are refused by name.
- No preview: the page offers the download, as it does today for types that a browser can't show.
- An `.xls` that is really a web page, which some accounting programs export, is refused. The message says to open it in
  Excel and save it as `.xlsx`.

**Approaches.** _Store and download (chosen):_ small. _Preview through LibreOffice:_ makes the image several times bigger
and loads the NAS; it can be added later without changing anything stored.

## 3. Work with several documents at once

- Each row in Documents has a checkbox, and there is one for the whole page. A selection stays while paging and is cleared
  when the search or a filter changes. Up to 100 documents.
- With a selection, a bar offers **Set category**, **Add tags**, **Download ZIP** and **Delete** (to the recycle bin, after
  a confirmation that names the number).
- Each change appears in the history of every document, as a single edit does.
- A document that someone else deleted meanwhile is skipped, and the result says so. So is one that would get more than 20
  tags.
- Files in the ZIP are named after their documents. If a file is missing on disk, the ZIP still comes, with a text file that
  lists what is missing.

**Approaches.** _One request for all, in one database transaction (chosen):_ quick, one result. _One request per document:_
no new server code, but 100 requests and a half-finished result when the connection drops.

## 4. Scan papers with the phone

- Upload gets **Scan pages**. It opens the phone's camera, one photo per page, and **Add page** takes the next. **Choose
  photos** adds existing ones.
- Pages can be rotated, moved and removed. **Make PDF** joins them into one file, which then goes through the normal upload
  form.
- Up to 30 pages. Photos are made smaller (2,400 pixels on the long side, still sharp for A4), so a page is about 0.5–1 MB
  instead of 3–5 MB.
- Everything happens on the phone. Leaving with unsaved pages asks first.

**Approaches.** _The phone's own camera (chosen):_ familiar, with its own focus and flash, and works on plain HTTP. _A camera
view inside the app with edge detection:_ nicer cropping, but HTTPS only, much more code, and unreliable on some phones.

**Limit.** Pages aren't cropped or straightened. The Notes app (iPhone) and Google Drive (Android) do that and can share a
PDF to the upload page.

## 5. Who may see and do what

- **Two roles.** An _admin_ manages accounts, categories, types, tags and maintenance, and empties the recycle bin. A
  _member_ uploads, finds, edits, deletes and restores documents. Everyone who has an account today becomes an admin, so
  nothing changes until an admin changes it. The last active admin can't be switched off or made a member.
- **Restricted categories.** An admin can limit a category to chosen people. Its documents then don't exist for anyone else:
  not in the list, search, counts, tags, recycle bin, history, ZIP, duplicate warning or by their address.
- Admins see everything. They could add themselves to any category anyway, so hiding documents from them would only look
  safe.
- Documents without a category, or in an ordinary one, are visible to everyone, as today.
- Restricting, un-restricting and changing the people take effect at once, also for people who are signed in.
- A restricted category can't be deleted while it has documents, the recycle bin included. Today, deleting a category leaves
  its documents without one, and they would become visible to everyone.

**Approaches.** _Restrict by category (chosen):_ one setting covers a whole kind of document, and new ones are covered from
the start. _Restrict single documents:_ finer, but easy to forget on one payslip. _More roles, such as "may only read":_ can
be added later as a third role.

**Limit.** This protects documents inside the app. Someone who can open the NAS folders can still open the files and the
backup. The README will say so.

## Out of scope

- Finding duplicates among documents stored earlier, CSV files, photos in HEIC format, a preview of Office files.
- Removing tags or changing the type of several documents at once.
- Cropping, straightening or reading the text of scanned pages.
- Read-only accounts, groups, and links for people without an account.

## Errors

| Case                                            | Behaviour                                                             |
| ----------------------------------------------- | --------------------------------------------------------------------- |
| The connection drops after a file has arrived   | Sending it again says "already stored", with the link                 |
| A stored file can't be read while it is checked | Logged and skipped; that document is left out of duplicate warnings   |
| A bulk change fails halfway                     | Nothing is changed                                                    |
| A photo can't be read                           | Named in a message; the other pages stay                              |
| A member opens a page only for admins           | The tab isn't shown; the address leads to the first tab they may open |

## Testing

Each part has unit and integration tests, one end-to-end test, and the accessibility and 375 px checks. Part 5 has a test
that goes through **every** address that returns something about a document, as an admin, a listed person and someone else.
