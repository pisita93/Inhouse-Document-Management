const EMPTY = '—';
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const BYTE_UNITS = ['KB', 'MB', 'GB', 'TB'] as const;

const moneyFormat = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

// Fixed three-letter months: ICU data differs between browsers ("Sep" vs "Sept").
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const pad2 = (n: number) => String(n).padStart(2, '0');

function dayMonthYear(d: Date, utc: boolean): string {
  const day = utc ? d.getUTCDate() : d.getDate();
  const month = utc ? d.getUTCMonth() : d.getMonth();
  const year = utc ? d.getUTCFullYear() : d.getFullYear();
  return `${day} ${MONTHS[month]} ${year}`;
}

/** Amounts are stored in minor units (×100). Renders e.g. "1,234.50 THB". */
export function formatMoney(
  minor: number | null | undefined,
  currency: string | null | undefined,
): string {
  if (minor == null || !currency) return EMPTY;
  return `${moneyFormat.format(minor / 100)} ${currency}`;
}

/** Date-only strings are read as UTC so "2026-04-15" never renders as the 14th. */
export function formatDate(value: string | null | undefined): string {
  if (!value) return EMPTY;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return dayMonthYear(d, DATE_ONLY.test(value));
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return EMPTY;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return `${dayMonthYear(d, false)}, ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

const DAY_MS = 24 * 60 * 60_000;

/** Whole days until `until`, e.g. "29 days left". */
export function formatTimeLeft(until: string, now: Date = new Date()): string {
  const days = (Date.parse(until) - now.getTime()) / DAY_MS;
  if (days < 1) return 'Less than a day left';
  const whole = Math.round(days);
  return `${whole} ${whole === 1 ? 'day' : 'days'} left`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < BYTE_UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(1)} ${BYTE_UNITS[unit]}`;
}

/** Today where the user is, as the value of a date input, e.g. "2026-12-22". */
export function todayISO(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
