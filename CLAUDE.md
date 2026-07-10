# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Inhouse DMS — LAN-only document management (Node.js, Express, React, SQLite FTS5), deployed via Portainer on a Synology NAS. `docs/ROADMAP.md` is the single source of truth for shipped/planned work; specs and plans live in `docs/superpowers/`.

## Commands

```bash
# Development (server requires DATA_DIR; it has no default)
mkdir -p ./.local-data/db ./.local-data/file
DATA_DIR=$(pwd)/.local-data npm run dev:server   # API at :5900
npm run dev:client                               # Vite at :5173, proxies /api

npm test                          # all unit + integration tests (vitest)
npx vitest run path/to/file.test.ts              # single test file
npx vitest run -t "test name"                    # single test by name
npm run test:coverage             # coverage gate: 80% on all metrics

npm run build                     # client (vite) + server (tsc) — REQUIRED before e2e
npm run test:e2e                  # playwright; serves compiled server/dist, so build first

npm run lint                      # eslint — CI gates on this separately from typecheck
npm run format:check              # prettier — CI gates on this too (includes *.md)
npm run typecheck                 # tsc on both tsconfig.server.json and tsconfig.client.json
```

CI (`.github/workflows/ci.yml`) runs lint, format:check, typecheck, test:coverage, build, then e2e on chromium + firefox. Run all of these before pushing; Prettier failures on markdown files are a recurring CI breaker.

Full `npm test` occasionally prints a spurious tinypool "Worker exited unexpectedly" even when every test passes — rerun or check the pass counts before treating it as a failure.

## Architecture

Single npm package with three TypeScript roots sharing one `node_modules`:

- **`server/src/`** — Express API. `index.ts` wires config + real deps; `app.ts` exports `buildApp(deps: AppDeps)` taking repos and the file store as injected dependencies — integration tests build the app with an in-memory/temp setup instead of mocking HTTP.
- **`client/src/`** — React 18 + react-router. `api.ts` is the single fetch wrapper for all server calls; pages under `pages/`, presentational pieces under `components/`.
- **`shared/`** — Zod schemas (`shared/schemas.ts`) used by both server routes (request validation) and client (types). Imported via the `@shared` alias (configured in vite/vitest configs and tsconfigs).

Server layering: route (`routes/*.ts`, Zod-validates input) → repo (`db/*Repo.ts`, factory functions over better-sqlite3, fully synchronous) → SQLite. File bytes live on disk under `DATA_DIR/file` via `storage/fileStore.ts`; metadata in `DATA_DIR/db/receipts.db`. Errors flow to `middleware/errorHandler.ts` as `{ error: { code, message } }`.

Upload path: `middleware/upload.ts` (multer **memoryStorage** — whole file buffers in RAM; size cap 4 GB) → magic-byte sniffing via `file-type` (`sniffOrThrow`, with a UTF-8 heuristic for `.txt`) → fileStore write. The MIME allowlist lives in that middleware; adding a new accepted format touches it plus the client Dropzone.

Migrations: plain SQL files in `migrations/`, applied in filename order at startup by `db/migrations.ts`. Search is SQLite FTS5 kept in sync by triggers (migration 004). Note: the FTS table is deliberately a **regular** (not contentless) FTS5 table — contentless DELETE requires the original indexed values, which the join-driven triggers can't supply. Document metadata edits append per-field rows to `document_revisions` (migration 005).

E2E (`e2e/`): Playwright boots the **compiled** server (`server/dist`) with a temp `DATA_DIR` and `E2E_RESET_ENABLED=1`, which exposes `POST /api/test/reset` for per-test cleanup. Single worker, no parallelism.

## Testing conventions

- Vitest everywhere; `client/**` tests run in jsdom, everything else in node (`environmentMatchGlobs`).
- Tests sit next to the code (`foo.test.ts` beside `foo.ts`), except e2e specs in `e2e/`.
- Coverage excludes pages and entry points (see `vitest.config.ts`) but gates 80% on the rest — new repo/route/component code needs tests to keep the gate green.

## Domain rules worth knowing

- A document type's **Requires Financial** flag is immutable after creation — flipping it would invalidate existing documents.
- Deleting a category nulls the FK on its documents; disabling only hides it from the upload form.
- Tags are lowercased and case-insensitively unique, created on the fly from the upload form.
