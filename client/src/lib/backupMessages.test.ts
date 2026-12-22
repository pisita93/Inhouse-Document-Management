import { describe, it, expect } from 'vitest';
import type { BackupStatusDTO } from '../types.js';
import { backupNotice, backupProblem } from './backupMessages.js';

const GOOD: BackupStatusDTO = {
  configured: true,
  running: false,
  overdue: false,
  lastSuccessAt: '2026-12-22T19:00:00.000Z',
  fileCount: 412,
  totalBytes: 1,
  missingFiles: 0,
  lastError: null,
};
const OVERDUE = 'No backup in the last 48 hours.';

describe('backupProblem', () => {
  it.each<[string, Partial<BackupStatusDTO>, string | null]>([
    ['all is well', {}, null],
    [
      'no space, amount known',
      { lastError: { code: 'NO_SPACE', neededBytes: 3 * 1024 ** 3 } },
      'Not enough free space. Free up at least 3.0 GB and try again.',
    ],
    ['no space', { lastError: { code: 'NO_SPACE' } }, 'Not enough free space.'],
    [
      'damaged',
      { lastError: { code: 'DATABASE_DAMAGED' } },
      "The database didn't pass its check, so this copy wasn't kept. Older backups are still there.",
    ],
    [
      'folder',
      { lastError: { code: 'FOLDER_UNAVAILABLE' } },
      "The backup folder can't be written to. Check that it exists on the NAS.",
    ],
    [
      'failed',
      { lastError: { code: 'FAILED' } },
      "The backup didn't finish. Try again, or check the server log.",
    ],
    ['overdue', { overdue: true }, OVERDUE],
    [
      'an error comes before overdue',
      { overdue: true, lastError: { code: 'NO_SPACE' } },
      'Not enough free space.',
    ],
    [
      'missing files',
      { missingFiles: 2 },
      '2 files are missing or damaged in the DMS. The backup folder may still have good copies.',
    ],
    [
      'one missing file',
      { missingFiles: 1 },
      '1 file is missing or damaged in the DMS. The backup folder may still have a good copy.',
    ],
  ])('%s', (_name, patch, expected) => {
    expect(backupProblem({ ...GOOD, ...patch })).toBe(expected);
  });
});

describe('backupNotice', () => {
  it.each<[string, Partial<BackupStatusDTO>, string | null]>([
    ['all is well', {}, null],
    ['failed', { overdue: true, lastError: { code: 'FAILED' } }, "The last backup didn't work."],
    ['overdue', { overdue: true }, OVERDUE],
    ['missing files', { missingFiles: 1 }, 'Some files are missing or damaged.'],
    ['not configured', { configured: false, lastSuccessAt: null }, null],
  ])('%s', (_name, patch, expected) => {
    expect(backupNotice({ ...GOOD, ...patch })).toBe(expected);
  });
});
