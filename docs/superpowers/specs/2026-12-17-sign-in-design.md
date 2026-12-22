# Sign-in Design

Status: draft for review, 2026-12-17. Phase 3 item "Authentication & authorization".

## Intent

The DMS runs at home on a Synology NAS for two people: the owner and their wife. Today anyone who can reach
port 5900 on the home network can browse, download, upload, edit and delete every document. The goal is to **keep
people out**: only people with an account can use the DMS at all.

## Goals

- Every page and every API call needs a signed-in account, including previews and downloads. Without one, the
  browser shows only the sign-in page.
- Accounts are managed inside the app (Settings → Accounts) by anyone signed in.
- Each browser stays signed in for 30 days and can sign out.
- Changes record who made them: history rows show the person's username.

## Non-goals

- **Roles or permissions.** Every account is equal: it can do everything, including managing other accounts.
- **HTTPS.** Cancelled on 2026-12-17; the app stays LAN-only over plain HTTP. Passwords and the session cookie
  cross the home network unencrypted. This is accepted for home use.
- **Email**, password-reset links, two-factor sign-in, password complexity rules beyond a minimum length.
- **Limiting repeated wrong passwords.** That belongs to the next Phase 3 item, Rate limiting.
- **Recording who uploaded a document.** `documents` has no author column, and uploads add no history row today.
  Not added here.
- **Back-filling** who made changes before sign-in existed. Old history rows stay anonymous.

## Anti-goals

- A "create the first account" screen that anyone on the network could reach first.
- A sign-in that can be skipped: any API route, file download or preview reachable without a session.
- Locking the household out of its own documents with no way back in (see Recovery).

## Approaches considered

1. **Built into the app (chosen).** `users` and `sessions` tables in the existing SQLite database, passwords hashed
   with Node's built-in `crypto.scrypt`, an `HttpOnly` session cookie, one gatekeeper middleware in front of `/api`,
   a React sign-in page and an Accounts tab. No new runtime dependencies. Chosen by the owner for long-run,
   low-maintenance use, and it is the only option that supports everything below.
2. **Off-the-shelf libraries** (`express-session` + `passport-local` + a SQLite session store). Less session code of
   our own, but three or four new dependencies, a small third-party store for better-sqlite3, and a framework built
   for many sign-in methods when we need one.
3. **A password gate in front of the app** (Synology reverse proxy with basic auth). No app code, but the browser's
   grey password popup, no real sign-out, accounts managed in DSM, no "who changed what", and it brings back the
   reverse proxy that was cancelled.

## Design

### Data (migration `007_users_and_sessions.sql`)

Additive only, as the Phase 2 schema sign-off requires.

```sql
CREATE TABLE users (
  id             TEXT PRIMARY KEY,                 -- UUID
  username       TEXT NOT NULL UNIQUE,             -- stored lowercase
  password_hash  TEXT NOT NULL,                    -- scrypt, self-describing format (below)
  disabled_at    TEXT,                             -- NULL = active
  created_at     TEXT NOT NULL
);

CREATE TABLE sessions (
  id            TEXT PRIMARY KEY,                  -- SHA-256 (hex) of the cookie token; the token itself is never stored
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at    TEXT NOT NULL,
  last_seen_at  TEXT NOT NULL,
  expires_at    TEXT NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);
```

- **Usernames:** 1–40 characters of `a–z 0–9 . _ -`, trimmed and lowercased on input (like tags). Unique.
- **Passwords:** at least 8 characters, at most 200 (the cap bounds hashing cost).
- **Hash format:** `scrypt$<N>$<r>$<p>$<salt b64>$<hash b64>` with a 16-byte random salt and a 64-byte key. Builder
  picks N/r/p (Node's defaults or stronger) so a sign-in takes tens of milliseconds on the NAS. Compare with
  `crypto.timingSafeEqual`.
- Accounts are never deleted, only switched off (`disabled_at`), so names on past changes keep resolving.

### Sessions and the cookie

- Sign-in creates a session: a 32-byte random token (base64url) goes in the cookie, and its SHA-256 hash is the
  `sessions.id`.
- Cookie `dms_session`: `HttpOnly; SameSite=Strict; Path=/; Max-Age=30 days`. No `Secure` flag (no HTTPS).
- **Forged requests:** `SameSite=Strict` alone isn't enough. Browsers count every port on the NAS's address
  (DSM on :5000, Portainer, other containers) as the same site, so a page served by one of them would still send
  the cookie. The gatekeeper therefore also checks every non-`GET`/`HEAD` request and answers
  `403 { code: 'FORBIDDEN_ORIGIN' }` when it comes from elsewhere. `Sec-Fetch-Site` decides when present: only
  `same-origin` and `none` pass. Without it (plain HTTP), the host and port in `Origin` must match the `Host`
  header. The scheme is not compared, because the owner opens the app through Synology's HTTPS reverse proxy, which
  passes requests on as HTTP. Requests with neither header (curl, the e2e request context) pass. _(Implementer's
  call; corrected 2026-12-22 after sign-in was refused behind the proxy.)_
- **Sliding 30 days:** a session expires 30 days after it was last used. The server pushes `expires_at` (and the
  cookie's `Max-Age`) forward at most once a day, so not every request writes to the database.
- A request with an unknown, expired, or disabled-account session is treated as signed out. Expired rows are
  deleted when found. A startup sweep of expired rows is the builder's call.
- **Ending sessions:** sign-out deletes that session. Switching an account off or resetting its password (by
  someone else) deletes all of that account's sessions. Changing your own password deletes your other sessions
  and keeps the current one.

### The gatekeeper

An Express middleware mounted before every `/api` router. It lets through only:

- `GET /api/health` (Docker's `HEALTHCHECK` uses it),
- `POST /api/auth/sign-in`,
- `POST /api/test/reset` (exists only when `E2E_RESET_ENABLED=1`).

Everything else under `/api`, including `GET /api/documents/:id/file` and version downloads, needs a valid session,
and otherwise gets `401 { error: { code: 'UNAUTHENTICATED', message } }`. It attaches the user (`req.user`:
`{ id, username }`) for the routes.

The built client (HTML, JS, CSS, fonts) stays public. It holds no data, and the browser needs it to show the
sign-in page.

### API

| Method & path             | Body                                        | Result                                                                                                                                     |
| ------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `POST /api/auth/sign-in`  | `{ username, password }`                    | 200 `{ user }` and sets the cookie. 401 `BAD_CREDENTIALS` for a wrong username, a wrong password or a switched-off account alike.          |
| `POST /api/auth/sign-out` | none                                        | 204, deletes the session and clears the cookie                                                                                             |
| `GET /api/auth/me`        | none                                        | 200 `{ user }`, or 401 via the gatekeeper                                                                                                  |
| `POST /api/auth/password` | `{ currentPassword, newPassword }`          | 204; 400 `BAD_CREDENTIALS` if the current password is wrong. Ends your other sessions.                                                     |
| `GET /api/users`          | none                                        | `UserDTO[]` sorted by username                                                                                                             |
| `POST /api/users`         | `{ username, password }`                    | 201 `UserDTO`; 409 `USERNAME_TAKEN`                                                                                                        |
| `PATCH /api/users/:id`    | `{ disabled?: boolean, password?: string }` | 200 `UserDTO`; 409 `CANNOT_DISABLE_SELF` when switching yourself off; a `password` for yourself is refused (400), use `/api/auth/password` |

`UserDTO = { id, username, disabled: boolean, createdAt }`. Password hashes never leave the server. Zod schemas go in
`shared/schemas.ts` like the rest. A wrong username still runs one scrypt hash, so the response time doesn't reveal
which usernames exist.

### Who made a change

- `document_revisions.changed_by` and `document_file_versions.replaced_by` are filled with `req.user.id` from now on.
  Repos take the user id as a parameter. Today they hard-code `null`.
- `RevisionDTO` gains `changedByName: string | null` (joined from `users`; `null` for old rows). The history panel
  shows "by <username>" when it is set.

### First account and recovery

- **First account:** on startup, if `users` is empty, the server creates one from `DMS_INITIAL_USERNAME` and
  `DMS_INITIAL_PASSWORD` (Portainer environment variables). If `users` is empty and either is missing, the server
  **refuses to start** with a clear log message, rather than running with no way in. Once an account exists, these
  two variables are ignored, so they can be removed after first start.
- **Recovery:** normally the other person resets a forgotten password in Settings → Accounts. If nobody can sign in,
  set `DMS_RECOVER_USERNAME` and `DMS_RECOVER_PASSWORD` and restart. That account gets the new password, is switched
  back on, and all its sessions end. This happens on **every** start while the variables are set (no stored marker),
  so a reboot with them still set signs that person out and puts the recovery password back. The server logs a
  warning each time saying to remove them. An unknown recovery username is a startup error. _(Implementer's call.)_
- `docker-compose.yml` and the README document all four variables.

### Client

- **Auth state:** an `AuthProvider` calls `GET /api/auth/me` on load. While it waits, the page is
  empty. If signed out, it shows the sign-in page **in place of the app at whatever URL was requested**. There is no
  `/sign-in` route and no redirect, so after signing in the person is already where they meant to go. After
  "Sign out" the app navigates to `/`, which then shows the sign-in page.
- **Session ending mid-use:** `api.ts` (and `xhrUpload`) report any 401 `UNAUTHENTICATED` to the provider, which
  switches to the sign-in page. A failed upload or unsaved edit is lost in that case, which is acceptable.
- **Sign-in page:** app name, Username, Password, "Sign in" button, and an error line ("Wrong username or
  password."). Uses the existing `dms-*` components and passes the axe and 375px checks.

  ```
  ┌──────────────────────────────┐
  │  Inhouse DMS                 │
  │  Sign in                     │
  │  Username [______________]   │
  │  Password [______________]   │
  │             [ Sign in ]      │
  └──────────────────────────────┘
  ```

- **App bar:** shows the signed-in username with a "Sign out" action.
- **Settings → Accounts** (new tab, `/settings/accounts`): a table of accounts (username, Active/Switched off,
  created date) with per-row icon actions "Reset password for <name>" and "Switch off <name>" / "Switch on <name>",
  plus an "Add account" form (username, password). Your own row says "(you)", offers "Change password" (asks for
  the current password) instead of reset, and has no switch-off. Switching off goes through `ConfirmDialog`.
- Error codes get user-facing messages in `lib/errors.ts`.

### Testing

- Unit and integration tests as usual: hashing, the users and sessions repos, the gatekeeper (every router
  rejects without a session), sign-in, sign-out, expiry, sliding renewal, account rules (no switching off
  yourself, sessions ending on reset or switch-off), startup bootstrap and recovery, and `changed_by` filled on
  edit and file replacement.
- `makeTestEnv` gains a signed-in agent (or a cookie helper), so the existing route tests keep working with one
  change at the top.
- **E2E:** Playwright starts the server with `DMS_INITIAL_USERNAME`/`DMS_INITIAL_PASSWORD`, signs in once in a
  global setup and shares the saved browser state. `/api/test/reset` keeps users. A new `auth.spec.ts` covers:
  a signed-out visit to any URL showing the sign-in page, a wrong password, sign-in landing on the requested URL, sign-out, and adding an
  account and signing in as it. `ui-quality.spec.ts` adds `/settings/accounts`, and checks the sign-in page by visiting `/` in a
  fresh, signed-out browser context. A forged-origin request is rejected (integration test). Visual
  baselines gain the app bar username and need regenerating.

## Left to the builder

- scrypt cost parameters, within "tens of milliseconds per sign-in on the NAS".
- Whether expired sessions are also swept at startup.
- File layout (`server/src/auth/` or alongside existing folders), names of internal helpers, and how the test helper
  signs in.
- Exact wording of messages other than "Wrong username or password.".
