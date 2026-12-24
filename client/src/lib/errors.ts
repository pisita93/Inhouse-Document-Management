const FALLBACK = 'Something went wrong. Try again.';

const MESSAGES: Record<string, string> = {
  NAME_TAKEN: 'That name is already in use. Choose a different one.',
  NOT_FOUND: 'This item no longer exists. It may have been deleted.',
  FILE_GONE: 'The stored file is missing from disk. Ask an administrator to check the server.',
  FILE_TOO_LARGE: 'This file is larger than the 4 GB limit.',
  UNSUPPORTED_MEDIA_TYPE: "This file type isn't supported.",
  DUPLICATE_FILE: 'This file is already stored.',
  SAME_FILE: 'This is the file the document already has.',
  DB_BUSY: 'The server is busy. Wait a moment and try again.',
  NETWORK: 'Could not reach the server. Check your connection and try again.',
  ABORTED: 'Upload cancelled.',
  BAD_CREDENTIALS: 'Wrong username or password.',
  UNAUTHENTICATED: 'Your session has ended. Sign in again.',
  USERNAME_TAKEN: 'That username is already taken.',
  CANNOT_DISABLE_SELF: "You can't switch off your own account.",
  USE_CHANGE_PASSWORD: 'Change your own password in Settings → Accounts.',
  BACKUP_RUNNING: 'A backup is already running.',
  BACKUP_NOT_CONFIGURED: "Backup isn't set up on this server.",
  FORBIDDEN: 'Only admins can do this.',
  LAST_ADMIN: 'There must be at least one admin.',
  UNKNOWN_OR_DISABLED_CATEGORY: "This category can't be used any more. Choose another one.",
  CATEGORY_IN_USE: 'Move its documents to another category first, also those in the recycle bin.',
  FORBIDDEN_ORIGIN: 'This request came from another site and was blocked.',
};

interface CodedError {
  code?: unknown;
  message?: unknown;
}

/** Turns an API error (or anything thrown) into a sentence fit for the UI. */
export function errorMessage(err: unknown, overrides: Record<string, string> = {}): string {
  if (typeof err === 'string') return err;
  if (err && typeof err === 'object') {
    const { code, message } = err as CodedError;
    if (typeof code === 'string') {
      const mapped = overrides[code] ?? MESSAGES[code];
      if (mapped) return mapped;
    }
    if (typeof message === 'string' && message.length > 0) return message;
  }
  return FALLBACK;
}
