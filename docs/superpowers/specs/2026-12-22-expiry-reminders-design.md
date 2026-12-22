# Expiry Reminders — Design

**Date:** 2026-12-22
**Status:** Proposed. Waiting for the decisions in [Open questions](#open-questions).
**Scope:** A backlog item from [`docs/ROADMAP.md`](../../ROADMAP.md).

## Goal

Some documents stop being valid on a known date: insurance policies, product
warranties, contracts, passports, licences. Let a user record that date, and
show what needs attention early enough to act on it.

## Current state

- `documents` has `document_date` (set to the upload day by `POST
/api/documents`) and `invoice_date` (financial types only). Neither means
  "valid until", and nothing in the schema, API or UI does.
- `document_revisions` already logs per-field edits, and `PATCH
/api/documents/:id` already handles optional fields that can be cleared.
- Nothing runs on a schedule. The server only reacts to requests.
- `docker-compose.yml` sets no time zone, so "today" in the container is the
  UTC day.

## Decisions

- **One expiry date per document**, typed in by the user. The document is valid
  **through** that day; it is expired from the next day.
- **One reminder per document**, given as days before expiry. The default is 30. "No reminder" is allowed, so a date can be recorded without any nagging.
- **Status is worked out when read, never stored**, so it can't go stale.
- **Renewing uses file versioning.** Replacing the file keeps the old policy as
  an earlier version, and the app then offers to update the expiry date.
- **Two steps.** Step 1 shows reminders inside the app. Step 2 sends them
  somewhere the user will see without opening the app. Step 1 is useful alone
  and needs no outside service.

## Out of scope

- Reading the date from the file. This needs the text extraction in
  [Ask Your Documents](./2026-12-22-ask-documents-design.md). See
  [Later](#later-suggesting-the-date).
- Several dates on one document, and repeating reminders.
- Deleting or archiving documents when they expire.
- Reminders per person. That needs authentication.

## Data model — next free migration (`007_document_expiry.sql` if built first)

```sql
ALTER TABLE documents ADD COLUMN expires_on TEXT;
ALTER TABLE documents ADD COLUMN remind_days_before INTEGER
  CHECK(remind_days_before IS NULL OR remind_days_before BETWEEN 0 AND 365);

CREATE INDEX idx_documents_expires_on ON documents(expires_on)
  WHERE expires_on IS NOT NULL;
```

Two nullable columns, as the
[Phase 2 sign-off](./2026-12-15-phase2-schema-signoff.md) allows. Existing rows
get `NULL` and behave as they do today. `remind_days_before IS NULL` means "no
reminder". The search table and its triggers don't change.

## Status rules

With `today` as the current day in the server's time zone and
`daysLeft = expires_on - today`:

| Status     | Condition                                                         |
| ---------- | ----------------------------------------------------------------- |
| `expired`  | `daysLeft < 0`                                                    |
| `due_soon` | `daysLeft >= 0`, a reminder is set, and `daysLeft <= remind_days` |
| `later`    | anything else with an expiry date                                 |

These live in one pure function, `server/src/lib/expiry.ts`, that takes `today`
as an argument so tests don't depend on the clock.

**Time zone.** Add `TZ` to the `environment` list in `docker-compose.yml`, set
to the local time zone. Without it, a server ahead of UTC would call a document
valid for some hours after it expired. `TZ` also changes the time used in
database backup file names (`routes/maintenance.ts`), which is what their
"local time" comment intends.

## Shared schema — `shared/schemas.ts`

- `DocumentCreateSchema`: `expiresOn` (`isoDate`, optional) and
  `remindDaysBefore` (integer 0–365, `null` allowed, optional).
- `DocumentUpdateSchema`: the same two, both nullish. `null` clears the value.
- `DocumentDTOSchema`: `expiresOn` and `remindDaysBefore`, both nullable.
- New `ReminderDTO` and `ReminderListDTO`:

```ts
ReminderDTO = {
  documentId: string;
  documentName: string;
  type: string;
  category: { id: string; name: string } | null;
  expiresOn: string;
  remindDaysBefore: number | null;
  daysLeft: number;
  status: 'expired' | 'due_soon' | 'later';
};
ReminderListDTO = {
  today: string;
  counts: { expired: number; dueSoon: number };
  items: ReminderDTO[]; // soonest first
};
```

Rules checked in the routes: when `expiresOn` is set and `remindDaysBefore` is
left out, it becomes 30; clearing `expiresOn` also clears `remindDaysBefore`. A
date in the past is accepted, because old documents get filed too.

## API

| Method & path              | Behaviour                                                          |
| -------------------------- | ------------------------------------------------------------------ |
| `POST /api/documents`      | Accepts the two new fields in `metadata`.                          |
| `PATCH /api/documents/:id` | Accepts them and writes `expiresOn` / `remindDaysBefore` revisions |
| `GET /api/reminders`       | Returns `ReminderListDTO`: every document with an expiry date      |

`GET /api/reminders` gets its own router, `routes/reminders.ts`, mounted in
`app.ts`. A path under `/api/documents` would clash with `/:id`.

An expired document with "No reminder" stays in the list but is left out of
`counts`, so the badge only shows what the user asked to hear about.

## Repository — `server/src/db/documentsRepo.ts`

- `insertStmt`, `updateStmt`, `DocumentRow`, `DocumentRowInput` and `rowToDTO`
  gain the two columns.
- `update()` logs both fields, next to the existing `log(...)` calls.
- `listExpiring()` goes in a new `db/remindersRepo.ts`, because `documentsRepo.ts`
  is already long. It is added to `AppDeps`.

## Client

- **Upload and Edit forms** (`UploadPage.tsx`, `pages/detail/EditForm.tsx`): a
  shared `ExpiryFields` component with an optional **Expiry date** and, once a
  date is set, **Remind me** (No reminder, 7, 14, 30, 60 or 90 days before).
- **Detail page** (`MetadataList.tsx`): an "Expires" row such as
  `15 Mar 2027 · in 83 days`, with a text label, not only a colour, when the
  document is due soon or expired.
- **After replacing a file** (`DocumentDetailPage.tsx`, `onReplaced`): if the
  document has an expiry date, show "Has the expiry date changed?" with an
  **Update expiry date** button that opens the edit form.
- **Reminders page** (`/reminders`): three groups, Expired, Due soon and Later,
  each row linking to its document. Empty state: "No expiry dates yet", with a
  sentence on where to add one.
- **App bar** (`AppBar.tsx`): a **Reminders** link with the count of expired and
  due-soon documents, read out as "Reminders, 3 need attention". The bar must
  still fit at 375px, which `e2e/ui-quality.spec.ts` checks.
- **History** (`lib/fieldLabels.ts`): labels "Expiry date" and "Reminder", and
  `expiresOn` joins `DATE_FIELDS`.

## Step 2 — reminders outside the app

A reminder the user has to open the app to see is easy to miss. Step 2 sends one
short message on days when something newly needs attention.

- **When.** An hourly check in the server, started from `index.ts`, that acts
  once per local day after a set hour. It catches up after a restart, which
  matters because every push to `main` restarts the app.
- **What.** At most three messages per document and expiry date: when the
  reminder starts, on the last valid day, and once after it expires. All items
  for the day go in one message.
- **No repeats.** A `reminder_deliveries` table keyed on document, expiry date
  and stage records what was sent. A row is written only after the send
  succeeds, so a failed send is tried again the next hour. Changing the expiry
  date starts a new cycle.
- **Where to.** One `Notifier` interface with one implementation, chosen in the
  open questions. Its address and any secret come from stack environment
  variables, never from the repo or the UI. With none set, step 2 stays off.
- **Privacy.** Document names can be sensitive. The default message holds only
  counts and a link to `/reminders`; including names is a separate setting.

## Later: suggesting the date

Once text extraction exists, the edit form can offer dates it found near words
such as "expiry", "valid until", "หมดอายุ" or "สิ้นสุด". Thai documents often
use Buddhist Era years, so 2570 has to become 2027. The app only suggests. The
user confirms before anything is saved, because a wrong date is worse than none.

## Error handling

| Case                           | Response                                             |
| ------------------------------ | ---------------------------------------------------- |
| Date not `YYYY-MM-DD`          | `400 VALIDATION`                                     |
| Reminder outside 0–365         | `400 VALIDATION`                                     |
| Reminder set with no expiry    | `400 VALIDATION`                                     |
| Message fails to send (step 2) | Logged without document names; retried the next hour |

`isoDate` only checks the pattern, so `2027-02-30` passes today. The new field
must also reject days that don't exist.

## Testing

- **Migration:** applies to a database with documents; existing rows unchanged.
- **Expiry rules:** yesterday, today, exactly on the reminder day, one day
  before it, no reminder, leap day, and a time zone ahead of UTC just after
  local midnight.
- **Routes:** create and patch with each field, clearing the date clears the
  reminder, revisions are written, `GET /api/reminders` order and counts.
- **Client:** `ExpiryFields`, the Detail row, the app bar count and its label,
  Reminders page groups and empty state.
- **E2E:** upload with an expiry date, see it under Due soon, replace the file,
  move the date, see it leave. Add `/reminders` to the route list in
  `ui-quality.spec.ts`; update the screenshot baselines.
- **Step 2:** a fake clock and a fake notifier: sent once, retried after a
  failure, caught up after a restart.

## Open questions

1. **Where should step 2 messages go?** Email, a chat app, or nowhere for now.
   Anything outside the LAN shows that service at least a count.
2. **Is 30 days the right default?** A passport may need six months, which the
   0–365 range allows but the default does not suggest.
3. **Should some document types ask for an expiry date?** For example, always
   showing the field for contracts and certificates. This spec keeps it optional
   everywhere.
