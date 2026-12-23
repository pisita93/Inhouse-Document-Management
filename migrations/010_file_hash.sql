-- Finds a file that is stored already. SHA-256 (hex) of the document's current file; NULL means
-- not read yet: files from before this migration are read in the background after startup.
ALTER TABLE documents ADD COLUMN file_hash TEXT;
CREATE INDEX idx_documents_file_hash ON documents(file_hash);
