/** How long a deleted document can be restored. The delete dialog in the client says so too. */
export const BIN_DAYS = 30;
export const DAY_MS = 24 * 60 * 60_000;

export const expiresAt = (deletedAt: string): string =>
  new Date(Date.parse(deletedAt) + BIN_DAYS * DAY_MS).toISOString();
