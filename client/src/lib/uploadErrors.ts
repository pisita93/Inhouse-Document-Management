/** The document that has the file already. */
export interface StoredCopy {
  documentId: string;
  documentName: string;
}

interface UploadError {
  code?: string;
  status?: number;
  fields?: Record<string, string>;
}

/** Which document has the file already, or null for any other error. */
export function storedCopyFrom(err: unknown): StoredCopy | null {
  const { code, fields } = (err ?? {}) as UploadError;
  if (code !== 'DUPLICATE_FILE' || !fields?.documentId || !fields.documentName) return null;
  return { documentId: fields.documentId, documentName: fields.documentName };
}

/**
 * True when the server may have stored the file but its answer never came: the connection
 * dropped after the last byte, or the proxy in front of the server gave up. (The server's own
 * errors are never INTERNAL with a status above 500.)
 */
export function isAnswerLost(err: unknown, isSent: boolean): boolean {
  const { code, status } = (err ?? {}) as UploadError;
  if (code === 'NETWORK') return isSent;
  return code === 'INTERNAL' && status !== undefined && status > 500;
}
