# Inhouse Document Management

Inhouse DMS — internal document management for a small company.
LAN-only document store covering invoices, receipts, contracts, HR documents, and more.
Built with Node.js, Express, React, SQLite (FTS5).
Deployed via Portainer on a Synology NAS.

Documents are organised by **type**, **category**, and **tags**. Types and
categories are managed in `/settings` (admin); tags are created on the fly from
the upload form's chip input. Browse supports filtering and full-text search
that covers names, notes, tag names, and category names. Image and PDF
attachments preview inline on the document detail page.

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

## Accounts and sign-in

Everyone signs in with a username and password.

### First start

While there are no accounts, the server creates one from
`DMS_INITIAL_USERNAME` and `DMS_INITIAL_PASSWORD`. If either is missing or
invalid it does not start, and the container log says which variable to fix.
Once an account exists both variables are ignored.

- **New stack:** add both under **Environment variables** in Portainer before
  you click **Deploy the stack**.
- **Existing stack from before sign-in:** save both _before_ you merge the
  version with sign-in into `main`, because the merge redeploys the stack. In
  Portainer, open the stack, add them under **Environment variables** and save
  the stack's settings. A redeploy at this point is harmless: the old version
  ignores them. Then merge. If the new version is already failing to start, add
  them and click **Pull and redeploy**.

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
   and it is signed out everywhere else.
3. Delete both variables from Portainer and click **Pull and redeploy** again.
   Then change the password in **Settings → Accounts**.

Do not skip step 3: while the variables are set, **every** start (including a
NAS reboot) signs that person out and puts the recovery password back. The
server logs a warning each time. An unknown username, or only one of the two
variables, stops the server from starting.

## Admin

Navigate to `/settings`. It has five tabs:

- **Document Types** — add new types (e.g. `tax_form`, `audit_letter`) with an
  optional **Requires Financial** flag. The flag is set at creation and is
  read-only afterwards; flipping it would silently invalidate every document
  already filed under the type.
- **Categories** — create, rename, disable, or delete categories. Disabling
  hides a category from the upload form but keeps it visible on documents that
  already use it. Deletion clears the foreign key on attached documents rather
  than removing the documents.
- **Tags** — list of every tag ever attached to a document, with usage counts.
  Tags are created on demand from the upload form's chip input (lowercased,
  case-insensitively unique).
- **Maintenance** — remove orphan files left on disk, and repair stored file
  names (a backup of the database is saved before the repair).
- **Accounts** — add accounts, change your own password, reset someone else's,
  and switch accounts off or back on. Every account can do all of this.

## Testing

```bash
npm test                 # unit + integration
npm run test:coverage    # with coverage gate (≥ 80%)
npm run test:e2e         # playwright
```

## Production deploy (Synology + Portainer)

### One-time setup on the NAS

1. Create the data directory:
   ```bash
   mkdir -p /volume1/docker/Document-Management/db
   mkdir -p /volume1/docker/Document-Management/file
   ```
2. In Portainer, **Stacks → Add stack**.
3. Choose **Repository** as the build method:
   - Repository URL: `https://github.com/<your-org>/Inhouse-Document-Management.git`
   - Reference: `refs/heads/main`
   - Compose path: `docker-compose.yml`
4. Enable **GitOps updates** → choose **Webhook**. Copy the webhook URL.
5. In GitHub: **Settings → Webhooks → Add webhook**:
   - Payload URL: paste the Portainer webhook URL
   - Content type: `application/json`
   - Trigger: **Just the push event**
6. Under **Environment variables**, add `DMS_INITIAL_USERNAME` and
   `DMS_INITIAL_PASSWORD` (see [First start](#first-start)).
7. Click **Deploy the stack** in Portainer.

After this, every push to `main` redeploys the stack automatically.

### Access

The app runs on `http://<NAS-IP>:5900`. Any device on the office LAN can reach it.

## Backups

The bind-mounted folder `/volume1/docker/Document-Management` contains both
the SQLite database (`db/receipts.db`) and all uploaded files (`file/...`).
Backing up that one folder backs up everything.
