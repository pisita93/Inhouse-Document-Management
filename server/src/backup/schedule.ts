import type { BackupService } from './service.js';

const BACKUP_HOUR = 2;
const CHECK_EVERY_MS = 60_000;
const RETRY_AFTER_MS = 60 * 60_000;

/** The latest local 02:00 at or before `now`. */
function latestBackupTime(now: Date): Date {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), BACKUP_HOUR);
  if (today <= now) return today;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, BACKUP_HOUR);
}

/** Due when the latest 02:00 has no good backup after it, and none was tried in the last hour. */
export function isBackupDue(
  now: Date,
  lastSuccessAt: Date | null,
  lastAttemptAt: Date | null,
): boolean {
  if (lastSuccessAt && lastSuccessAt >= latestBackupTime(now)) return false;
  return !lastAttemptAt || now.getTime() - lastAttemptAt.getTime() >= RETRY_AFTER_MS;
}

/** Checks every minute, starting a minute from now. Returns a function that stops it. */
export function startBackupSchedule(
  service: BackupService,
  now: () => Date = () => new Date(),
): () => void {
  const timer = setInterval(() => {
    const { lastSuccessAt } = service.status();
    const lastSuccess = lastSuccessAt ? new Date(lastSuccessAt) : null;
    if (isBackupDue(now(), lastSuccess, service.lastAttemptAt())) void service.run();
  }, CHECK_EVERY_MS);
  timer.unref();
  return () => clearInterval(timer);
}
