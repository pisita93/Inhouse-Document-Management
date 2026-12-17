import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import type { NameRepairDTO, NameRepairReportDTO } from '../../types.js';
import { FileNameRepair } from './FileNameRepair.js';

afterEach(() => vi.restoreAllMocks());

const repair = (i: number): NameRepairDTO => ({
  table: 'documents',
  column: 'original_name',
  rowId: `doc-${i}`,
  documentId: `doc-${i}`,
  before: `garbled-${i}.pdf`,
  after: `fixed-${i}.pdf`,
});
const report = (n: number, over: Partial<NameRepairReportDTO> = {}): NameRepairReportDTO => ({
  scanned: n,
  repairCount: n,
  repairs: Array.from({ length: n }, (_, i) => repair(i + 1)),
  applied: false,
  backupFile: null,
  ...over,
});
const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status });

async function check(): Promise<void> {
  fireEvent.click(screen.getByRole('button', { name: 'Check file names' }));
}

async function expectStatus(text: string): Promise<void> {
  const status = screen.getByRole('status');
  await waitFor(() => expect(status.textContent).toBe(text));
}

describe('FileNameRepair', () => {
  it('shows "No garbled file names found." when nothing would change', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(report(0)));
    render(<FileNameRepair />);
    await check();
    await expectStatus('No garbled file names found.');
    expect(screen.queryByRole('button', { name: /^Fix / })).toBeNull();
  });

  it('lists the first 10 repairs and "and 2 more" for 12', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(report(12)));
    render(<FileNameRepair />);
    await check();
    const list = await screen.findByRole('list', { name: 'File names to fix' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(10);
    expect(items[0]!.textContent).toContain('garbled-1.pdf');
    expect(items[0]!.textContent).toContain('fixed-1.pdf');
    expect(screen.queryByText('fixed-11.pdf')).toBeNull();
    expect(screen.getByText('and 2 more')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Fix 12 file names' })).toBeTruthy();
  });

  it('Fix asks for confirmation, then reports the backup file', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json(report(12)))
      .mockResolvedValueOnce(
        json(report(12, { applied: true, backupFile: 'receipts-20261215-204800.db' })),
      );
    render(<FileNameRepair />);
    await check();
    fireEvent.click(await screen.findByRole('button', { name: 'Fix 12 file names' }));

    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByText('Fix 12 file names?')).toBeTruthy();
    expect(within(dialog).getByText('A backup of the database is saved first.')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Fix names' }));

    await expectStatus('Fixed 12 file names. Backup saved as receipts-20261215-204800.db.');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.queryByRole('list', { name: 'File names to fix' })).toBeNull();
    expect(String(fetchMock.mock.calls[1]![0])).toBe('/api/maintenance/file-names/repair');
  });

  it('a failed fix shows the error in the dialog and keeps the list', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json(report(2)))
      .mockResolvedValueOnce(
        json({ error: { code: 'INTERNAL', message: 'Internal server error' } }, 500),
      );
    render(<FileNameRepair />);
    await check();
    fireEvent.click(await screen.findByRole('button', { name: 'Fix 2 file names' }));
    fireEvent.click(screen.getByRole('button', { name: 'Fix names' }));

    const dialog = screen.getByRole('alertdialog');
    const alert = await within(dialog).findByRole('alert');
    expect(alert.textContent).not.toBe('');
    expect(screen.getByRole('list', { name: 'File names to fix' })).toBeTruthy();
  });

  it('keeps an empty status region on the page so later messages are announced', () => {
    render(<FileNameRepair />);
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('a failed re-check clears the previous list', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json(report(2)))
      .mockResolvedValueOnce(
        json({ error: { code: 'INTERNAL', message: 'Internal server error' } }, 500),
      );
    render(<FileNameRepair />);
    await check();
    await screen.findByRole('list', { name: 'File names to fix' });
    await check();

    await screen.findByRole('alert');
    expect(screen.queryByRole('list', { name: 'File names to fix' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Fix / })).toBeNull();
  });

  it('labels the current and fixed names for screen readers', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(report(1)));
    render(<FileNameRepair />);
    await check();
    const item = within(await screen.findByRole('list', { name: 'File names to fix' })).getByRole(
      'listitem',
    );
    expect(item.textContent).toBe('Current name: garbled-1.pdf → Fixed name: fixed-1.pdf');
  });

  it('shows invisible control characters in a garbled name as replacement marks', async () => {
    const garbled = { ...repair(1), before: 'à¸\u009a.pdf' };
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ ...report(1), repairs: [garbled] }));
    render(<FileNameRepair />);
    await check();
    expect(await screen.findByText('à¸\uFFFD.pdf')).toBeTruthy();
  });

  it('counts from repairCount when the server sends only part of the list', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ ...report(100), repairCount: 150 }));
    render(<FileNameRepair />);
    await check();
    expect(await screen.findByText('and 140 more')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Fix 150 file names' })).toBeTruthy();
  });
});
