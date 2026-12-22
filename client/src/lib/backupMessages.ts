import type { BackupStatusDTO } from '../types.js';
import { formatBytes } from './format.js';

const OVERDUE = 'No backup in the last 48 hours.';

function errorText({ code, neededBytes }: NonNullable<BackupStatusDTO['lastError']>): string {
  switch (code) {
    case 'NO_SPACE':
      return neededBytes == null
        ? 'Not enough free space.'
        : `Not enough free space. Free up at least ${formatBytes(neededBytes)} and try again.`;
    case 'DATABASE_DAMAGED':
      return "The database didn't pass its check, so this copy wasn't kept. Older backups are still there.";
    case 'FOLDER_UNAVAILABLE':
      return "The backup folder can't be written to. Check that it exists on the NAS.";
    case 'FAILED':
      return "The backup didn't finish. Try again, or check the server log.";
  }
}

function missingText(count: number): string {
  return count === 1
    ? '1 file is missing or damaged in the DMS. The backup folder may still have a good copy.'
    : `${count} files are missing or damaged in the DMS. The backup folder may still have good copies.`;
}

/** What Settings says is wrong with the backup, or null. */
export function backupProblem(status: BackupStatusDTO): string | null {
  if (!status.configured) return null;
  if (status.lastError) return errorText(status.lastError);
  if (status.overdue) return OVERDUE;
  return status.missingFiles > 0 ? missingText(status.missingFiles) : null;
}

/** The one line shown on the Documents page, or null. */
export function backupNotice(status: BackupStatusDTO): string | null {
  if (!status.configured) return null;
  if (status.lastError) return "The last backup didn't work.";
  if (status.overdue) return OVERDUE;
  return status.missingFiles > 0 ? 'Some files are missing or damaged.' : null;
}
