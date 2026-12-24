import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, fireEvent, within, waitFor } from '@testing-library/react';
import type { DeletedDocumentDTO, DocumentDTO } from '../../types.js';
import { binApi } from '../../api.js';
import { renderSignedIn, TEST_ADMIN, TEST_MEMBER } from '../../test/renderSignedIn.js';
import { RecycleBinTab } from './RecycleBinTab.js';

vi.mock('../../api.js', () => ({
  binApi: { list: vi.fn(), restore: vi.fn(), remove: vi.fn() },
}));
const mockApi = vi.mocked(binApi);

const NOW = new Date('2026-03-10T12:00:00.000Z');

const LEASE: DeletedDocumentDTO = {
  id: 'd1',
  documentName: 'Lease',
  mimeType: 'application/pdf',
  deletedAt: '2026-03-09T12:00:00.000Z',
  deletedByName: 'nok',
  expiresAt: '2026-04-08T12:00:00.000Z',
};
const BILL: DeletedDocumentDTO = {
  ...LEASE,
  id: 'd2',
  documentName: 'ค่าไฟ',
  deletedByName: null,
  expiresAt: '2026-03-11T06:00:00.000Z',
};

function show(user = TEST_ADMIN) {
  renderSignedIn(<RecycleBinTab />, { user });
}
const row = async (name: string) => (await screen.findByText(name)).closest('tr')!;

describe('RecycleBinTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    mockApi.list.mockResolvedValue({ items: [LEASE, BILL] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows who deleted a document, when, and the time left', async () => {
    show();
    const lease = within(await row('Lease'));
    expect(lease.getByText('Deleted by nok on 9 Mar 2026')).toBeTruthy();
    expect(lease.getByText('29 days left')).toBeTruthy();
    const bill = within(await row('ค่าไฟ'));
    expect(bill.getByText('Deleted on 9 Mar 2026')).toBeTruthy();
    expect(bill.getByText('Less than a day left')).toBeTruthy();
  });

  it('only admins can delete forever', async () => {
    show(TEST_MEMBER);
    const lease = within(await row('Lease'));
    expect(lease.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'Restore Lease',
    ]);
  });

  it('says when it is empty', async () => {
    mockApi.list.mockResolvedValue({ items: [] });
    show();
    expect(await screen.findByText('The recycle bin is empty.')).toBeTruthy();
  });

  it('restores a document and links to it', async () => {
    mockApi.restore.mockResolvedValue({ id: 'd1' } as DocumentDTO);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Restore Lease' }));
    const link = await screen.findByRole('link', { name: 'Lease' });
    expect(link.getAttribute('href')).toBe('/documents/d1');
    expect(link.closest('[role=status]')!.textContent).toBe('Restored Lease.');
    expect(mockApi.restore).toHaveBeenCalledWith('d1');
    expect(screen.queryByRole('button', { name: 'Restore Lease' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Restore ค่าไฟ' })).toBeTruthy();
  });

  it('asks before deleting forever', async () => {
    mockApi.remove.mockResolvedValue(undefined);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Lease forever' }));
    let dialog = screen.getByRole('alertdialog', { name: 'Delete “Lease” forever?' });
    expect(dialog.textContent).toContain("This can't be undone.");
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(mockApi.remove).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Delete Lease forever' }));
    dialog = screen.getByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete forever' }));
    await waitFor(() => expect(screen.queryByText('Lease')).toBeNull());
    expect(mockApi.remove).toHaveBeenCalledWith('d1');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    const status = screen.getByRole('status');
    expect(status.textContent).toBe('Deleted Lease for good.');
    expect(document.activeElement).toBe(status);
  });

  it('moves focus to the message after restoring, since the button is gone', async () => {
    mockApi.restore.mockResolvedValue({ id: 'd1' } as DocumentDTO);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Restore Lease' }));
    await screen.findByRole('link', { name: 'Lease' });
    expect(document.activeElement).toBe(screen.getByRole('status'));
  });

  it('keeps each button busy until its own restore is done', async () => {
    const finish: Record<string, () => void> = {};
    mockApi.restore.mockImplementation(
      (id) =>
        new Promise((resolve) => {
          finish[id] = () => resolve({ id } as DocumentDTO);
        }),
    );
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Restore Lease' }));
    fireEvent.click(screen.getByRole('button', { name: 'Restore ค่าไฟ' }));
    finish.d1!();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Restore Lease' })).toBeNull());
    const other = screen.getByRole('button', { name: 'Restore ค่าไฟ' }) as HTMLButtonElement;
    expect(other.disabled).toBe(true);
  });

  it('drops a document someone else restored when deleting it forever fails', async () => {
    mockApi.remove.mockRejectedValue({ code: 'NOT_FOUND' });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Lease forever' }));
    mockApi.list.mockResolvedValue({ items: [BILL] });
    const dialog = screen.getByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete forever' }));
    expect((await within(dialog).findByRole('alert')).textContent).toBe(
      'Lease is no longer in the recycle bin.',
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByText('Lease')).toBeNull());
  });

  it('shows an error in the dialog and keeps the document', async () => {
    mockApi.remove.mockRejectedValue({ code: 'DB_BUSY' });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Lease forever' }));
    const dialog = screen.getByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete forever' }));
    expect((await within(dialog).findByRole('alert')).textContent).toMatch(/server is busy/);
    expect(await row('Lease')).toBeTruthy();
  });

  it('shows an error when restoring or loading fails', async () => {
    mockApi.restore.mockRejectedValue({ code: 'NETWORK' });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Restore Lease' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Could not reach the server/);
    expect(await row('Lease')).toBeTruthy();
  });

  it('drops a document someone else already restored', async () => {
    mockApi.restore.mockRejectedValue({ code: 'NOT_FOUND' });
    show();
    const button = await screen.findByRole('button', { name: 'Restore Lease' });
    mockApi.list.mockResolvedValue({ items: [BILL] });
    fireEvent.click(button);
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Lease is no longer in the recycle bin.',
    );
    await waitFor(() => expect(screen.queryByText('Lease')).toBeNull());
  });

  it('shows an error when the list fails to load', async () => {
    mockApi.list.mockRejectedValue({ code: 'NETWORK' });
    show();
    expect((await screen.findByRole('alert')).textContent).toMatch(/Could not reach the server/);
    expect(screen.queryByText('The recycle bin is empty.')).toBeNull();
  });
});
