import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { OFFICE_MIME } from '@shared/fileTypes.js';
import type { DocumentDTO } from '../../types.js';
import { BrowsePage } from '../BrowsePage.js';
import { api, categoriesApi, documentTypesApi, maintenanceApi, tagsApi } from '../../api.js';
import { SignedIn } from '../../test/renderSignedIn.js';

vi.mock('../../api.js', () => ({
  api: { list: vi.fn(), fileUrl: (id: string) => `/api/documents/${id}/file` },
  bulkApi: { change: vi.fn(), zipUrl: () => '/zip' },
  categoriesApi: { list: vi.fn() },
  tagsApi: { list: vi.fn() },
  documentTypesApi: { list: vi.fn() },
  maintenanceApi: { backupStatus: vi.fn() },
}));

const DOC: DocumentDTO = {
  id: 'd1',
  documentName: 'Stock count',
  type: 'report',
  category: { id: 'c1', name: 'Warehouse' } as DocumentDTO['category'],
  tags: [],
  shortNote: 'Check again',
  documentDate: '2026-05-01',
  invoiceDate: null,
  amount: null,
  currency: null,
  filename: 'f.xlsx',
  originalName: 'f.xlsx',
  mimeType: OFFICE_MIME.xlsx,
  sizeBytes: 1,
  createdAt: '2026-05-01T00:00:00.000Z',
};

const list = vi.mocked(api.list);

function answer(items: DocumentDTO[]) {
  list.mockResolvedValue({ items, total: items.length, page: 1, pageSize: 20 });
}

beforeEach(() => {
  vi.clearAllMocks();
  answer([DOC]);
  vi.mocked(categoriesApi.list).mockResolvedValue({ items: [] });
  vi.mocked(tagsApi.list).mockResolvedValue({ items: [] });
  vi.mocked(documentTypesApi.list).mockResolvedValue({ items: [] });
  vi.mocked(maintenanceApi.backupStatus).mockRejectedValue(new Error('not needed'));
});

function open(url = '/') {
  render(
    <MemoryRouter initialEntries={[url]}>
      <SignedIn>
        <BrowsePage />
      </SignedIn>
    </MemoryRouter>,
  );
}

describe('the rest of the filters', () => {
  const url = '/?type=report&shortNote=paid&invoiceFrom=2026-05-01';
  const moreButton = (name: string) => screen.getByRole('button', { name });

  it('are counted on the button, and shown and removed without opening the panel', async () => {
    open(url);
    await screen.findByRole('table');
    expect(moreButton('More filters (2)')).toBeTruthy();
    const active = within(screen.getByRole('list', { name: 'Active filters' }));
    fireEvent.click(active.getByRole('button', { name: 'Remove filter Note: paid' }));
    await waitFor(() => expect(moreButton('More filters (1)')).toBeTruthy());
    fireEvent.click(active.getByRole('button', { name: /^Remove filter Invoice from/ }));
    await waitFor(() => expect(moreButton('More filters')).toBeTruthy());
    expect(list).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: 'report', shortNote: undefined, invoiceDateFrom: undefined }),
    );
  });

  it('are in a panel that has every filter', async () => {
    open(url);
    await screen.findByRole('table');
    fireEvent.click(moreButton('More filters (2)'));
    const panel = within(screen.getByRole('dialog', { name: 'Filters' }));
    for (const name of ['Type', 'Category', 'Tags', 'Short note', 'Upload date to']) {
      expect(panel.getByLabelText(name), name).toBeTruthy();
    }
    fireEvent.click(panel.getByRole('button', { name: 'Show 1 result' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('the list', () => {
  it('shows grey rows and says so while the first page loads', async () => {
    let done!: () => void;
    list.mockReturnValue(
      new Promise((resolve) => {
        done = () => resolve({ items: [DOC], total: 1, page: 1, pageSize: 20 });
      }),
    );
    open();
    expect(screen.getByRole('status').textContent).toBe('Loading documents…');
    const rows = document.querySelectorAll('.browse-skeleton__row');
    expect(rows).toHaveLength(8);
    expect(rows[0]!.closest('[aria-hidden="true"]')).toBeTruthy();
    await waitFor(() => expect(list).toHaveBeenCalled());
    done();
    await screen.findByRole('table');
    expect(document.querySelector('.browse-skeleton')).toBeNull();
    expect(screen.queryByText('Loading documents…')).toBeNull();
  });

  it('has no table and no "Select all" when nothing matches', async () => {
    answer([]);
    open('/?q=nothing');
    await screen.findByText('No documents match');
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByRole('button', { name: 'Clear search and filters' })).toBeTruthy();
  });
});
