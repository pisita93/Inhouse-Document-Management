import { it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { maintenanceApi } from '../../api.js';
import type { BackupStatusDTO } from '../../types.js';
import { BackupNotice } from './BackupNotice.js';

vi.mock('../../api.js', () => ({ maintenanceApi: { backupStatus: vi.fn() } }));
const backupStatus = vi.mocked(maintenanceApi.backupStatus);

const GOOD: BackupStatusDTO = {
  configured: true,
  running: false,
  overdue: false,
  lastSuccessAt: '2026-12-22T19:00:00.000Z',
  fileCount: 1,
  totalBytes: 1,
  missingFiles: 0,
  lastError: null,
};

async function renderNotice() {
  render(
    <MemoryRouter>
      <BackupNotice />
    </MemoryRouter>,
  );
  await act(async () => {});
  expect(backupStatus).toHaveBeenCalledTimes(1);
}

beforeEach(() => vi.resetAllMocks());

it.each<[string, Partial<BackupStatusDTO>]>([
  ["The last backup didn't work.", { lastError: { code: 'FAILED' } }],
  ['No backup in the last 48 hours.', { overdue: true }],
])('links "%s" to Maintenance', async (text, patch) => {
  backupStatus.mockResolvedValue({ ...GOOD, ...patch });
  await renderNotice();
  expect(screen.getByRole('link', { name: text }).getAttribute('href')).toBe(
    '/settings/maintenance',
  );
});

it('shows nothing when all is well', async () => {
  backupStatus.mockResolvedValue(GOOD);
  await renderNotice();
  expect(screen.queryByRole('link')).toBeNull();
});

it('shows nothing when the status cannot be fetched', async () => {
  backupStatus.mockRejectedValue({ code: 'NETWORK' });
  await renderNotice();
  expect(document.body.textContent).toBe('');
});
