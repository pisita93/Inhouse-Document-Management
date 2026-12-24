# Inhouse Document Management

Inhouse DMS — internal document management for a small company.
LAN-only document store covering invoices, receipts, contracts, HR documents, and more.
Built with Node.js, Express, React, SQLite (FTS5).
Deployed via Portainer on a Synology NAS.

Documents are organised by **type**, **category**, and **tags**. Types and
categories are managed in `/settings` (admin); tags are created on the fly from
the upload form's chip input. Up to 50 files can be uploaded at once, each as its
own document. A file that is stored already is not stored again unless you ask for
it: the page shows the document that has it. After the update that brought this,
the server reads the older files once, so they count too. PDF, Word, Excel, PowerPoint, image, text, audio
and video files are accepted; Office files with macros are not. **Scan pages** on
the upload page turns up to 30 photos of paper, taken with a phone, into one PDF.
The photos are not cropped or straightened; the Notes app (iPhone) and Google Drive
(Android) do that and give a PDF that can be uploaded here. Browse supports filtering, and search that
finds every word you type anywhere in a name, note, tag, category or file name,
Thai included. Up to 100 documents can be selected at
once to set their category, add tags, download them as a ZIP or delete them. Image and PDF attachments preview inline on the document detail
page.

## Quick start (development)

```bash
npm install
mkdir -p ./.local-data/db ./.local-data/file
DATA_DIR=$(pwd)/.local-data npm run dev:server   # API at :5900
npm run dev:client                                # Vite dev at :5173 (proxies /api)
```

On the first run there are no accounts yet, so the server refuses to start
until you name the first one (username 1–40 characters of `a-z 0-9 . _ -`,
password 8–200 characters):

```bash
DATA_DIR=$(pwd)/.local-data DMS_INITIAL_USERNAME=dev DMS_INITIAL_PASSWORD=dev-password \
  npm run dev:server
```

Open http://localhost:5173.

Backup is off in development. To try it, create a folder outside `.local-data`
and pass it as `BACKUP_DIR`.

## Accounts and sign-in

Everyone signs in with a username and password.

### First start

While there are no accounts, the server creates one from
`DMS_INITIAL_USERNAME` and `DMS_INITIAL_PASSWORD`. If either is missing or
invalid it does not start, and the container log says which variable to fix.
Once an account exists both variables are ignored.

- **New stack:** add both under **Environment variables** in Portainer before
  you click **Deploy the stack**.
- **Existing stack from before sign-in:** in Portainer, open the stack, add
  both under **Environment variables**, and then click **Pull and redeploy**. If
  the stack redeploys by itself (see [Updates](#updates)), save them _before_
  you merge the version with sign-in into `main`.

For `DMS_INITIAL_PASSWORD` and `DMS_RECOVER_PASSWORD`, use letters and digits
only. Docker Compose interpolation alters `$`, and `#`, quotes and spaces at the
start or end may be altered too. These passwords are temporary: you can set any
password in the app afterwards.

### Change the first password

Sign in, open **Settings → Accounts** and change the password. Then delete
`DMS_INITIAL_USERNAME` and `DMS_INITIAL_PASSWORD` from the stack's environment
variables and click **Pull and redeploy**, so the first password is no longer
stored in Portainer.

### Forgot password: someone else can still sign in

They reset it for you in **Settings → Accounts**. No restart is needed.

### Forgot password: nobody can sign in

1. In Portainer, open the stack, add `DMS_RECOVER_USERNAME` (an existing
   account) and `DMS_RECOVER_PASSWORD` (8–200 letters and digits) under
   **Environment variables**, and click **Pull and redeploy**.
2. Sign in with that password. The account is switched back on if it was off,
   made an admin, and signed out everywhere else.
3. Delete both variables from Portainer and click **Pull and redeploy** again.
   Then change the password in **Settings → Accounts**.

Do not skip step 3: while the variables are set, **every** start (including a
NAS reboot) signs that person out, makes them an admin and puts the recovery password back. The
server logs a warning each time. An unknown username, or only one of the two
variables, stops the server from starting.

## Admin

Navigate to `/settings`. An admin has six tabs; a member has only **Recycle bin**
(without deleting for good) and **Accounts** (their own password):

- **Document Types** — add new types (e.g. `tax_form`, `audit_letter`) with an
  optional **Requires Financial** flag. The flag is set at creation and is
  read-only afterwards; flipping it would silently invalidate every document
  already filed under the type.
- **Categories** — create, rename, disable, or delete categories. Disabling
  hides a category from the upload form but keeps it visible on documents that
  already use it. Deletion clears the foreign key on attached documents rather
  than removing the documents.
  **Who can see …** limits a category to chosen people, see
  [Who can see what](#who-can-see-what).
- **Tags** — list of every tag ever attached to a document, with usage counts.
  Tags are created on demand from the upload form's chip input (lowercased,
  case-insensitively unique). Letters of any language, digits, spaces, `-` and
  `_` are allowed.
- **Maintenance** — see and start the nightly [backup](#backups), remove orphan files left on disk, and repair stored file
  names (a backup of the database is saved before the repair).
- **Recycle bin** — deleted documents. Restore one within 30 days, or delete it
  for good. After 30 days it is removed by itself.
- **Accounts** — add accounts, change your own password, reset someone else's,
  make someone an admin or a member, and switch accounts off or back on. There
  is always at least one admin.

### Who can see what

An **admin** sees every document and manages the app. A **member** works with
documents, and sees all of them except those in a category limited to other
people. Under **Settings → Categories → Who can see …**, choose "Only these
people" and tick the members; admins always see everything. For anyone else the
documents, their old versions and the category don't exist: not in the list, the
search, the recycle bin or a ZIP, and an old link says "Document not found".

- **After the update that brought this, everyone is an admin.** Open **Settings →
  Accounts** and make the others members; until then a limited category hides
  nothing from them.
- **The files themselves are not locked.** Anyone who can open the NAS folders or
  the backup can open every file.
- **Don't go back to an older version of the app** once a category is limited. It
  doesn't know about this and shows every document to everyone who can sign in.
- A document moved out of a limited category can be seen by everyone, with its
  history and old versions. The app says so first.
- A limited category can only be deleted when it has no documents, also none in the
  recycle bin.

## Testing

```bash
npm test                 # unit + integration
npm run test:coverage    # with coverage gate (≥ 80%)
npm run test:e2e         # playwright
```

## Production deploy (Synology + Portainer)

### One-time setup on the NAS

1. Create the data and backup directories. The container can't start if either
   is missing.
   ```bash
   mkdir -p /volume1/docker/Document-Management/db
   mkdir -p /volume1/docker/Document-Management/file
   mkdir -p /volume1/docker/DMS-Backup
   ```
2. In Portainer, **Stacks → Add stack**.
3. Choose **Repository** as the build method:
   - Repository URL: `https://github.com/<your-org>/Inhouse-Document-Management.git`
   - Reference: `refs/heads/main`
   - Compose path: `docker-compose.yml`
4. Under **Environment variables**, add `DMS_INITIAL_USERNAME` and
   `DMS_INITIAL_PASSWORD` (see [First start](#first-start)).
5. Click **Deploy the stack**.

### Updates

After merging to `main`, open the stack in Portainer and click **Pull and
redeploy**. A merge on its own does not change what runs on the NAS.

**Updating a stack from before nightly backups:** create
`/volume1/docker/DMS-Backup` first (File Station → `docker` → new folder).
Docker refuses to start the container without it.

To redeploy on every push instead, enable **GitOps updates → Webhook** on the
stack, and add its URL in GitHub under **Settings → Webhooks** (content type
`application/json`, just the push event). GitHub must be able to reach that URL
from the internet.

### Access

The app runs on `http://<NAS-IP>:5900`. Any device on the office LAN can reach it.

## Backups

Every night at 02:00 the app copies its database and every stored file to
`/volume1/docker/DMS-Backup`. **Settings → Maintenance** shows the last backup
and has a **Back up now** button. The Documents page shows a line when a backup
fails, when there has been none for 48 hours, or when stored files are missing
or damaged.

> **This copy is on the same NAS.** It helps when something is deleted by
> mistake or the database is damaged. It does not help if the NAS or its drives
> are lost. For that, copy the `DMS-Backup` folder to a PC, USB drive or cloud
> now and then.

| In `DMS-Backup`          | What it is                                                   |
| ------------------------ | ------------------------------------------------------------ |
| `db/nightly-YYYYMMDD.db` | The database that night. The newest 30 days are kept.        |
| `file/YYYY/MM/…`         | Every file that at least one of those databases still lists. |
| `last-backup.json`       | The result of the last backup.                               |

A later backup on the same day is kept beside the first, with the time in its
name (`nightly-YYYYMMDD-HHmmss.db`). A backup always leaves at least 2 GB free;
if the NAS is too full, it stops and says so.

Before an update changes the database, the app also saves a copy as
`Document-Management/db/backups/pre-migration-….db` and keeps the newest five.

If you go back to a version of the app from before the recycle bin, deleted
documents show up as normal ones. After you update again they are back in the
recycle bin, so restore the ones you need within a day.

### Restore everything

Anything added or changed after the chosen night is lost, including passwords.
These steps keep the old folder until the end, so the NAS needs enough free space
for one more copy of all your files.

1. In Portainer, stop the stack.
2. In File Station, rename `docker/Document-Management` to
   `Document-Management-old`. Keep it until you have checked the result.
3. Create a new `docker/Document-Management` with a folder `db` inside.
4. Copy the whole `DMS-Backup/file` folder into it.
5. Copy `DMS-Backup/db/nightly-YYYYMMDD.db` for the chosen night into the new
   `db` folder, and rename the copy to `receipts.db`.
6. Start the stack, sign in, and open a few documents.
7. The same day, look in **Settings → Recycle bin** and restore anything you
   still need. It is as it was that night, and a day after starting, the app
   removes documents whose 30 days are over.

### Get one deleted document back

Look in **Settings → Recycle bin** first: a deleted document can be restored
there for 30 days. The steps below are for a document that is no longer in it.
They work for about 30 days after it left the recycle bin.

This runs a second copy of the app on a PC, so the NAS isn't touched. The PC
needs this repository and Node.js 20 or newer.

1. On the PC, create a folder outside this repository, such as `C:/dms-restore`,
   with a folder `db` inside it.
2. Copy the whole `DMS-Backup/file` folder from the NAS into `C:/dms-restore`.
3. Copy the `nightly-YYYYMMDD.db` from a night before the document left the
   recycle bin into `C:/dms-restore/db`, and rename it to `receipts.db`.
4. In a terminal in this repository (Git Bash on Windows):
   ```bash
   npm install
   npm run build
   DATA_DIR=C:/dms-restore npm start
   ```
5. Open http://localhost:5900 and sign in with the account you had that night.
6. If the document is in **Settings → Recycle bin**, restore it there. Do this
   the same day: a day after starting, the app removes documents whose 30 days
   are over. Then download it, and upload it again on the NAS.
7. Press Ctrl+C in the terminal, and delete `C:/dms-restore`.
