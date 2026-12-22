const pad = (n: number): string => String(n).padStart(2, '0');

/** The date where this runs, e.g. "2026-12-22". `toISOString()` would give the date in UTC. */
export const localISODate = (d: Date): string =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
