# Roadmap

Status of the Inhouse Document Management System. This is the single source of
truth for what has shipped and what is planned. Detailed specs and plans live in
[`docs/superpowers/`](./superpowers/).

## Shipped

- **Phase 1 — DMS core.** Upload, list, preview, and delete documents.
  ([spec](./superpowers/specs/2026-05-16-inhouse-dms-phase1-design.md))
- **Phase 2 — Organization layer.** Categories, tags, FTS5 full-text search,
  filtering, and the admin/settings surface.
  ([spec](./superpowers/specs/2026-05-19-inhouse-dms-phase2-design.md))
- **Media upload.** Audio/video formats accepted; upload size limit raised to
  200 MB, later raised to 4 GB.
  ([spec](./superpowers/specs/2026-06-18-media-upload-design.md))
- **Backlog features.** Multi-tag filtering with AND/OR match, a manual
  orphan-file sweep (Settings → Maintenance), and browse-list thumbnails.
  ([spec](./superpowers/specs/2026-06-20-backlog-features-design.md),
  [plan](./superpowers/plans/2026-06-20-backlog-features.md))
- **Edit document metadata + change history.** Edit any metadata field after
  upload (including type) on the Document Detail page, with an append-only
  per-field history. File replacement remains a later Phase 3 item.
  ([spec](./superpowers/specs/2026-06-20-document-edit-metadata-design.md),
  [plan](./superpowers/plans/2026-06-20-document-edit-metadata.md))
- **UI/UX polish.** A restrained "paper and ink" design system (tokens, IBM Plex
  fonts served from the app itself, Lucide icons). Browse is now the home page at `/` with
  filters stored in the URL; Upload moves to `/upload`. Upload shows progress and
  can be cancelled, deleting asks for confirmation in a dialog, Settings tabs
  have their own URLs, and accessibility is checked by axe-core in the e2e
  suite.
  ([plan](./superpowers/plans/2026-12-15-ui-polish.md))
- **File versioning.** Replace a document's file from the Detail page, with
  upload progress and cancel. Every earlier file is kept and can be downloaded
  from a Versions panel; replacements appear in the history. Also fixes Thai
  and other non-ASCII file names, which were stored garbled.
  ([spec](./superpowers/specs/2026-12-15-file-versioning-design.md),
  [plan](./superpowers/plans/2026-12-15-file-versioning.md))
- **Repair garbled file names.** A check-then-fix action in Settings →
  Maintenance repairs Thai and other non-English file names stored garbled
  before file versioning. It lists the changes first and saves a database
  backup before fixing anything.
  ([plan](./superpowers/plans/2026-12-15-file-name-repair.md))
- **Authentication & authorization.** Every page and API call needs a sign-in
  with a username and password. Accounts are managed in Settings → Accounts,
  all with the same rights, and the history records who edited a document or
  replaced its file.
  ([spec](./superpowers/specs/2026-12-17-sign-in-design.md),
  [plan](./superpowers/plans/2026-12-17-sign-in.md))
- **Nightly backup.** The app copies its database and files every night to a second
  folder on the NAS, keeps the last 30 databases, and warns in the app when a
  backup fails or is overdue. It also copies the database before an update changes
  it. The README has the restore steps.
  ([spec](./superpowers/specs/2026-12-22-backup-design.md),
  [plan](./superpowers/plans/2026-12-22-nightly-backup.md))

## Phase 3 — Planned

> **Prerequisite met:** the Phase 2 schema was signed off on 2026-12-15. All
> remaining Phase 3 work only adds tables or columns
> ([sign-off](./superpowers/specs/2026-12-15-phase2-schema-signoff.md)).

- **Rate limiting.**
- **FX conversion** for financial documents.

## Next

Four features in this order, each released on its own
([design](./superpowers/specs/2026-12-22-find-restore-upload-design.md),
[plan](./superpowers/plans/2026-12-22-find-restore-upload.md)):

1. ✅ **Search that works for Thai.** Any word, anywhere in a name, note, tag,
   category or file name. Thai tags.
2. ✅ **Recycle bin.** A deleted document can be restored for 30 days.
3. ✅ **Upload several files at once.** Up to 50, each its own document.
4. **Search inside PDFs and scans.** Starts with a trial on real files.

Done before the fourth: three small leftovers
([plan](./superpowers/plans/2026-12-22-leftovers.md)). The fourth waits for sample
files from the owner. Until then, five more, each released on its own
([design](./superpowers/specs/2026-12-23-five-features-design.md),
[plan](./superpowers/plans/2026-12-23-five-features.md)):

1. ✅ **Warn about a file that is already stored.** With a link to the document that has it.
2. ✅ **Word, Excel and PowerPoint files.** Stored and downloaded, without a preview.
3. ✅ **Several documents at once.** Set a category, add tags, download as a ZIP, delete.
4. ✅ **Scan papers with the phone.** Several photos become one PDF.
5. ✅ **Permissions.** Admins and members, and categories only chosen people can see.

Before the fifth: ✅ **a new look** for computer and phone, in the owner's own
design standard, with a side menu, a bottom bar on the phone and a clearer page
for documents and uploads
([plan](./superpowers/plans/2026-12-24-redesign.md), [rules](./design-system.md)).

After the five: **fixes from an independent review** of all this, starting with the
filter panel, which takes the focus away while you type
([plan](./superpowers/plans/2026-12-24-review-fixes.md)).

## Backlog — Unscheduled

- **Ask your documents.** Answers with links to their sources, from a model in LM
  Studio on the local network. Needs item 4 above first.
  ([spec](./superpowers/specs/2026-12-22-ask-documents-design.md), step 3)

## Cancelled

Dropped from Phase 3 on 2026-12-17.

- **Virus scanning** on upload.
- **HTTPS / nginx** reverse proxy. The app stays LAN-only. If it is ever
  reachable from outside the office, put HTTPS in front of it first.
- **Multi-language UI.**

Decided against on 2026-12-22.

- **Automatic copy of the backup off the NAS.** The nightly backup stays on the
  same NAS; copying it elsewhere is done by hand.
- **Expiry reminders.**
  ([spec](./superpowers/specs/2026-12-22-expiry-reminders-design.md))
- **Spending summary** by month and category.
