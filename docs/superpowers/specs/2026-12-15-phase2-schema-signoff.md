# Phase 2 Schema Sign-off

**Date:** 2026-12-15
**Status:** Signed off
**Scope:** Migrations `001`–`005` as they stand on `main`.

The Phase 2 design gated Phase 3 on a final schema ("re-renaming columns after
Phase 3 ships means another heavy migration"). This record closes that gate. All
foreseeable Phase 3 work can now be done by adding tables or nullable columns.
None of it needs a table rebuild or a column rename.

## Decisions

1. **`documents.type` keeps its name.** It holds a `document_types.id` foreign key.
   The name doesn't match `category_id`, but `type` is already used throughout
   the API, the Zod schemas and the client. Renaming it would mean rebuilding
   the documents table and recreating the FTS triggers, for no functional gain.
2. **File versioning uses an archive table.** The `documents` row keeps
   describing the _current_ file (`filename`, `original_name`, `mime_type`,
   `size_bytes`). When a file is replaced, the details of the old file move to a
   new `document_file_versions` table (planned: `id`, `document_id` FK with
   `ON DELETE CASCADE`, `version_no`, the four file columns, `replaced_at`,
   `replaced_by`). This only adds a table. Existing queries, the FTS table and
   the triggers stay as they are.

## Conventions confirmed as-is

- **`amount` is an integer in hundredths of the major unit, for every
  currency** (the client multiplies or divides by 100). This includes JPY, even
  though JPY has no minor unit. FX conversion must follow this convention. It
  must not use ISO 4217 minor-unit exponents.
- **Currency allowlist** (`THB, USD, EUR, JPY, CNY`) stays as a SQL `CHECK`
  constraint. FX conversion adds a separate rates table. Adding a new currency
  would require a table rebuild, so that is out of scope unless asked for.
- **`invoice_date`** stays as the financial-document date, next to the general
  `document_date`.
- **`document_revisions.changed_by`** stays a nullable `TEXT` with no FK.
  Authentication will fill it with a user id, and old rows stay `NULL`.
- **No `documents.updated_at`.** If it's needed, it can be added later with
  `ALTER TABLE … ADD COLUMN`.

## Effect on Phase 3 items

| Item              | Schema impact                                    |
| ----------------- | ------------------------------------------------ |
| File versioning   | New `document_file_versions` table               |
| Auth              | New `users` (and sessions) tables                |
| Rate limiting     | None (in-memory middleware)                      |
| Virus scanning    | None, or an optional nullable scan-status column |
| HTTPS / nginx     | None                                             |
| FX conversion     | New rates table; follows the `amount` convention |
| Multi-language UI | None                                             |
