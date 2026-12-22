-- A deleted document stays, marked, until it is restored or its 30 days in the recycle bin end.
ALTER TABLE documents ADD COLUMN deleted_at TEXT;   -- NULL = not deleted
ALTER TABLE documents ADD COLUMN deleted_by TEXT;   -- users.id
CREATE INDEX idx_documents_deleted_at ON documents(deleted_at);
