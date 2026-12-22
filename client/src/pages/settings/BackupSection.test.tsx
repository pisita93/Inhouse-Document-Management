import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { BackupStatusDTO } from '../../types.js';
import { maintenanceApi } from '../../api.js';
import { formatDateTime } from '../../lib/format.js';
import { BackupSection } from './BackupSection.js';

vi.mock('../../api.js', () => ({
  maintenanceApi: { backupStatus: vi.fn(), startBackup: vi.fn() },
}));
const backupStatus = vi.mocked(maintenanceApi.backupStatus);
const startBackup = vi.mocked(maintenanceApi.startBackup);

const OLD = '2026-12-21T19:00:00.000Z';
const NEW = '2026-12-22T19:00:00.000Z';
const GOOD: BackupStatusDTO = {
  configured: true,
  running: false,
  overdue: false,
  lastSuccessAt: OLD,
  fileCount: 412,
  totalBytes: 1.8 * 1024 ** 3,
  missingFiles: 0,
  lastError: null,
};
const RUNNING = { ...GOOD, running: true };
const DONE = { ...GOOD, lastSuccessAt: NEW };
const SAME_NAS = 'This copy is on the same NAS. If the NAS is lost, so is the copy.';

const button = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Back up now' });
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
async function renderSection() {
  const view = render(<BackupSection />);
  await advance(0);
  return view;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('BackupSection', () => {
  it('shows the last backup, its contents, and that it is on the same NAS', async () => {
    backupStatus.mockResolvedValue(GOOD);
    await renderSection();
    expect(screen.getByRole('heading', { name: 'Backup' })).toBeTruthy();
    expect(screen.getByText(formatDateTime(OLD))).toBeTruthy();
    expect(screen.getByText('412 files, 1.8 GB')).toBeTruthy();
    expect(screen.getByText(SAME_NAS)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says "1 file"', async () => {
    backupStatus.mockResolvedValue({ ...GOOD, fileCount: 1, totalBytes: 10 });
    await renderSection();
    expect(screen.getByText('1 file, 10 B')).toBeTruthy();
  });

  it('says when there is no backup yet', async () => {
    backupStatus.mockResolvedValue({ ...GOOD, lastSuccessAt: null, fileCount: 0, totalBytes: 0 });
    await renderSection();
    expect(screen.getByText('None yet')).toBeTruthy();
    expect(screen.queryByText('Contents')).toBeNull();
  });

  it('has no button when backup is not set up', async () => {
    backupStatus.mockResolvedValue({ ...GOOD, configured: false, lastSuccessAt: null });
    await renderSection();
    expect(screen.getByText("Backup isn't set up on this server.")).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByText(SAME_NAS)).toBeNull();
  });

  it('shows why the last backup failed', async () => {
    backupStatus.mockResolvedValue({ ...GOOD, lastError: { code: 'NO_SPACE' } });
    await renderSection();
    expect(screen.getByRole('alert').textContent).toBe('Not enough free space.');
  });

  it('is busy while running, then shows the new date and stops asking', async () => {
    backupStatus.mockResolvedValueOnce(GOOD).mockResolvedValueOnce(RUNNING).mockResolvedValue(DONE);
    startBackup.mockResolvedValue(RUNNING);
    await renderSection();
    fireEvent.click(button());
    await advance(0);
    expect(button().disabled).toBe(true);

    await advance(2000);
    expect(button().disabled).toBe(true);
    await advance(2000);
    expect(button().disabled).toBe(false);
    expect(screen.getByText(formatDateTime(NEW))).toBeTruthy();

    await advance(60_000);
    expect(backupStatus).toHaveBeenCalledTimes(3);
  });

  it('keeps asking when one check fails', async () => {
    backupStatus
      .mockResolvedValueOnce(RUNNING)
      .mockRejectedValueOnce({ code: 'NETWORK' })
      .mockResolvedValue(DONE);
    await renderSection();
    await advance(2000);
    expect(screen.getByRole('alert').textContent).toMatch(/could not reach the server/i);
    await advance(2000);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText(formatDateTime(NEW))).toBeTruthy();
  });

  it('stops asking after leaving the page', async () => {
    backupStatus.mockResolvedValue(RUNNING);
    const view = await renderSection();
    view.unmount();
    await advance(60_000);
    expect(backupStatus).toHaveBeenCalledTimes(1);
  });

  it('shows the running state when a backup was already running', async () => {
    backupStatus.mockResolvedValueOnce(GOOD).mockResolvedValue(RUNNING);
    startBackup.mockRejectedValue({ code: 'BACKUP_RUNNING', message: 'x' });
    await renderSection();
    fireEvent.click(button());
    await advance(0);
    expect(button().disabled).toBe(true);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows an error when the status or the start fails', async () => {
    backupStatus.mockResolvedValue(GOOD);
    startBackup.mockRejectedValue({ code: 'NETWORK' });
    await renderSection();
    fireEvent.click(button());
    await advance(0);
    expect(screen.getByRole('alert').textContent).toMatch(/could not reach the server/i);
    expect(button().disabled).toBe(false);
  });
});
