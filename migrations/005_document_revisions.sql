-- Phase 3: append-only per-field metadata change history.

CREATE TABLE document_revisions (
  id           TEXT PRIMARY KEY,
  document_id  TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  field        TEXT NOT NULL,
  old_value    TEXT,
  new_value    TEXT,
  changed_by   TEXT,
  changed_at   TEXT NOT NULL
);

CREATE INDEX idx_doc_revisions_doc ON document_revisions(document_id, changed_at);
