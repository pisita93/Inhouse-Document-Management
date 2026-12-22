const pad = (n: number): string => String(n).padStart(2, '0');

/** `YYYYMMDD`, in local time. */
export function localDate(now: Date): string {
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
}

/** `YYYYMMDD-HHmmss`, in local time. */
export function localStamp(now: Date): string {
  return `${localDate(now)}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

export const NIGHTLY_NAME = /^nightly-\d{8}\.db$/;
export const nightlyName = (now: Date): string => `nightly-${localDate(now)}.db`;

export const PRE_MIGRATION_NAME = /^pre-migration-\d{8}-\d{6}\.db$/;
export const preMigrationName = (now: Date): string => `pre-migration-${localStamp(now)}.db`;
