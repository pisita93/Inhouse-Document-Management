-- Phase 3: file versioning. The documents row always describes the current file;
-- each row here archives a file that has been replaced. version_no counts from 1,
-- oldest first; the current version is COUNT(rows) + 1.

CREATE TABLE document_file_versions (
  id             TEXT PRIMARY KEY,
  document_id    TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  version_no     INTEGER NOT NULL CHECK(version_no >= 1),
  filename       TEXT NOT NULL,
  original_name  TEXT NOT NULL,
  mime_type      TEXT NOT NULL,
  size_bytes     INTEGER NOT NULL CHECK(size_bytes >= 0),
  replaced_at    TEXT NOT NULL,
  replaced_by    TEXT,
  UNIQUE(document_id, version_no)
);

CREATE INDEX idx_file_versions_doc ON document_file_versions(document_id, version_no);
