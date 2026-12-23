-- Until December 2026 the server dated an upload by the day in UTC, so a document uploaded before
-- 07:00 in Thailand got the day before. This gives those documents their Thai day. A date that a
-- user has changed stays. The offset is fixed: Thailand has no daylight saving, and 'localtime'
-- needs time zone files that the server's image may not have.
UPDATE documents
   SET document_date = date(created_at, '+7 hours')
 WHERE document_date = substr(created_at, 1, 10)
   AND document_date <> date(created_at, '+7 hours')
   AND id NOT IN (SELECT document_id FROM document_revisions WHERE field = 'documentDate');
