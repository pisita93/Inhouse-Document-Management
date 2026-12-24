import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { BackupStatusDTO, CategoryDTO, DocumentDTO, TagDTO } from '../types.js';
import { NO_TAG_ID } from '../lib/browseQuery.js';
import { BrowsePage } from './BrowsePage.js';
import { api, categoriesApi, documentTypesApi, maintenanceApi, tagsApi } from '../api.js';
import { SignedIn, TEST_ADMIN, TEST_MEMBER } from '../test/renderSignedIn.js';

vi.mock('../api.js', () => ({
  api: { list: vi.fn(), fileUrl: (id: string) => `/api/documents/${id}/file` },
  categoriesApi: { list: vi.fn() },
  tagsApi: { list: vi.fn() },
  documentTypesApi: { list: vi.fn() },
  maintenanceApi: { backupStatus: vi.fn() },
  bulkApi: { change: vi.fn(), zipUrl: () => '' },
}));

const mockApi = vi.mocked(api);
const mockCategories = vi.mocked(categoriesApi);
const mockTags = vi.mocked(tagsApi);
const mockTypes = vi.mocked(documentTypesApi);
const mockBackupStatus = vi.mocked(maintenanceApi.backupStatus);

const BACKUP_OK: BackupStatusDTO = {
  configured: true,
  running: false,
  overdue: false,
  lastSuccessAt: '2026-01-01T00:00:00.000Z',
  fileCount: 1,
  totalBytes: 1,
  missingFiles: 0,
  lastError: null,
};

const CAT_ID = '11111111-1111-4111-8111-111111111111';
const TAG_ID = '22222222-2222-4222-8222-222222222222';

const FINANCE_CATEGORY: CategoryDTO = {
  id: CAT_ID,
  name: 'Finance',
  sortOrder: 0,
  disabledAt: null,
  createdAt: '2026-01-01',
  isRestricted: false,
};

const Q2_TAG: TagDTO = { id: TAG_ID, name: 'q2-2026', createdAt: '2026-01-01' };

function doc(overrides: Partial<DocumentDTO> = {}): DocumentDTO {
  return {
    id: 'd1',
    documentName: 'Doc One',
    type: 'invoice',
    category: null,
    tags: [],
    documentDate: '2026-05-01',
    invoiceDate: null,
    amount: null,
    currency: null,
    filename: 'f.pdf',
    originalName: 'f.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 1,
    createdAt: '2026-05-01T00:00:00.000Z',
    ...overrides,
  };
}

let currentSearch = '';
function LocationSpy() {
  currentSearch = useLocation().search;
  return null;
}

function renderPage(url = '/', user = TEST_ADMIN) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <SignedIn user={user}>
        {' '}
        <Routes>
          <Route
            path="/"
            element={
              <>
                <BrowsePage />
                <LocationSpy />
                <Link to="/?tag=q2-2026">Another filter</Link>
              </>
            }
          />
          <Route path="/documents/:id" element={<p>detail page</p>} />
        </Routes>
      </SignedIn>
    </MemoryRouter>,
  );
}

const emptyList = { items: [] as DocumentDTO[], total: 0, page: 1, pageSize: 20 };
const lastListCall = () => mockApi.list.mock.calls[mockApi.list.mock.calls.length - 1]![0];

beforeEach(() => {
  vi.clearAllMocks();
  currentSearch = '';
  mockApi.list.mockResolvedValue(emptyList);
  mockBackupStatus.mockResolvedValue(BACKUP_OK);
  mockCategories.list.mockResolvedValue({ items: [FINANCE_CATEGORY] });
  mockTags.list.mockResolvedValue({ items: [Q2_TAG] });
  mockTypes.list.mockResolvedValue({
    items: [
      {
        id: 'invoice',
        label: 'Invoice',
        requiresFinancial: true,
        sortOrder: 0,
        disabledAt: null,
        createdAt: '2026-01-01',
      },
      {
        id: 'tax_form',
        label: 'Tax Form',
        requiresFinancial: false,
        sortOrder: 1,
        disabledAt: null,
        createdAt: '2026-01-01',
      },
    ],
  });
});

describe('BrowsePage filters', () => {
  it('offers document types from the API, including custom ones', async () => {
    renderPage();
    const select = (await screen.findAllByLabelText('Type'))[0]!;
    await waitFor(() =>
      expect(Array.from((select as HTMLSelectElement).options).map((o) => o.text)).toContain(
        'Tax Form',
      ),
    );
  });

  it('applies a select filter immediately and writes it to the URL', async () => {
    renderPage();
    await screen.findAllByRole('option', { name: 'Finance' });
    fireEvent.change(screen.getAllByLabelText('Category')[0]!, { target: { value: CAT_ID } });
    await waitFor(() =>
      expect(lastListCall()).toEqual(expect.objectContaining({ categoryId: CAT_ID })),
    );
    expect(currentSearch).toBe(`?categoryId=${CAT_ID}`);
  });

  it('reads filters from the URL, mapping tag names to ids', async () => {
    renderPage('/?tag=q2-2026&type=tax_form&page=2');
    await waitFor(() =>
      expect(lastListCall()).toEqual(
        expect.objectContaining({ tagIds: [TAG_ID], type: 'tax_form', page: 2 }),
      ),
    );
    expect(screen.getByRole('list', { name: 'Active filters' })).toBeTruthy();
    expect(screen.getByText('#q2-2026')).toBeTruthy();
  });

  it('removes a single active filter and clears all', async () => {
    renderPage(`/?categoryId=${CAT_ID}&type=invoice`);
    await screen.findByRole('button', { name: 'Remove filter Finance' });
    fireEvent.click(screen.getByRole('button', { name: 'Remove filter Finance' }));
    await waitFor(() => expect(currentSearch).toBe('?type=invoice'));
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    await waitFor(() => expect(currentSearch).toBe(''));
  });
});

it('does not look at the backup for a member, who can do nothing about it', async () => {
  renderPage('/', TEST_MEMBER);
  await waitFor(() => expect(mockApi.list).toHaveBeenCalled());
  expect(mockBackupStatus).not.toHaveBeenCalled();
});

it('marks a restricted category in the list and in the filter', async () => {
  const payroll = { id: CAT_ID, name: 'Payroll', isRestricted: true };
  mockCategories.list.mockResolvedValue({ items: [{ ...FINANCE_CATEGORY, ...payroll }] });
  mockApi.list.mockResolvedValue({ ...emptyList, items: [doc({ category: payroll })], total: 1 });
  renderPage();
  const row = (await screen.findByRole('link', { name: 'Doc One' })).closest('tr')!;
  expect(within(row).getAllByRole('img', { name: 'Restricted' }).length).toBeGreaterThan(0);
  expect(screen.getAllByRole('option', { name: 'Payroll (restricted)' }).length).toBeGreaterThan(0);
});

it('names a filter for a category the person can not see "Category"', async () => {
  mockCategories.list.mockResolvedValue({ items: [] });
  renderPage(`/?categoryId=${CAT_ID}`);
  expect(await screen.findByText('No documents match')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Remove filter Category' })).toBeTruthy();
});

it('warns on the Documents page when the last backup failed', async () => {
  mockBackupStatus.mockResolvedValue({ ...BACKUP_OK, lastError: { code: 'FAILED' } });
  renderPage();
  expect(await screen.findByRole('link', { name: "The last backup didn't work." })).toBeTruthy();
});

describe('BrowsePage empty states', () => {
  it('invites an upload when there are no documents at all', async () => {
    renderPage();
    expect(await screen.findByText('No documents yet')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Upload a document/ }).getAttribute('href')).toBe(
      '/upload',
    );
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('offers to clear filters when filters match nothing', async () => {
    renderPage('/?q=zzz');
    expect(await screen.findByText('No documents match')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear search and filters' }));
    await waitFor(() => expect(currentSearch).toBe(''));
  });

  it('shows an error alert when the list fails', async () => {
    mockApi.list.mockRejectedValue({ code: 'DB_BUSY', message: 'busy' });
    renderPage();
    expect((await screen.findByRole('alert')).textContent).toMatch(/server is busy/i);
  });
});

describe('BrowsePage rows', () => {
  it('renders type label, category, formatted amount and a link to the document', async () => {
    mockApi.list.mockResolvedValue({
      ...emptyList,
      items: [
        doc({
          category: { id: CAT_ID, name: 'Finance', isRestricted: false },
          type: 'tax_form',
          amount: 123456,
          currency: 'THB',
        }),
      ],
      total: 1,
    });
    renderPage();
    expect(await screen.findByRole('link', { name: 'Doc One' })).toBeTruthy();
    expect(screen.getAllByText('Finance').length).toBeGreaterThan(0);
    expect(screen.getAllByText('1,234.56 THB').length).toBeGreaterThan(0);
    await waitFor(() => expect(screen.getAllByText('Tax Form').length).toBeGreaterThan(1));
  });

  it('opens the document when the row is clicked', async () => {
    mockApi.list.mockResolvedValue({ ...emptyList, items: [doc()], total: 1 });
    renderPage();
    fireEvent.click(await screen.findByText('—', { selector: 'td.browse-table__wide' }));
    expect(await screen.findByText('detail page')).toBeTruthy();
  });

  it('shows a file-type icon for non-image documents', async () => {
    mockApi.list.mockResolvedValue({ ...emptyList, items: [doc()], total: 1 });
    renderPage();
    expect(await screen.findByRole('img', { name: 'PDF document' })).toBeTruthy();
  });

  it('does not show everything when a tag in the address is not there', async () => {
    renderPage('/?tag=secret');
    expect(await screen.findByText('No documents match')).toBeTruthy();
    expect(mockApi.list).toHaveBeenCalledTimes(1);
    expect(lastListCall().tagIds).toEqual([NO_TAG_ID]);
    expect(mockTags.list).toHaveBeenCalledTimes(1);
  });

  it('loads the tags again for a tag made since', async () => {
    mockTags.list.mockResolvedValueOnce({ items: [] });
    renderPage('/?tag=gone');
    await waitFor(() => expect(mockApi.list).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('link', { name: 'Another filter' }));
    await waitFor(() => expect(mockApi.list).toHaveBeenCalledTimes(2));
    expect(lastListCall().tagIds).toEqual([TAG_ID]);
  });

  it('says so when the tags of a filter can not be loaded', async () => {
    mockTags.list.mockRejectedValue({ code: 'NETWORK', message: 'x' });
    renderPage('/?tag=q2-2026');
    expect((await screen.findByRole('alert')).textContent).toContain('Could not reach the server');
    expect(mockApi.list).not.toHaveBeenCalled();
  });

  it('renders up to 2 tag chips with a +N more overflow', async () => {
    mockApi.list.mockResolvedValue({
      ...emptyList,
      items: [
        doc({
          tags: [
            { id: 't1', name: 'alpha' },
            { id: 't2', name: 'beta' },
            { id: 't3', name: 'gamma' },
            { id: 't4', name: 'delta' },
            { id: 't5', name: 'epsilon' },
          ],
        }),
      ],
      total: 1,
    });
    renderPage();
    expect(await screen.findByText('alpha')).toBeTruthy();
    expect(screen.queryByText('gamma')).toBeNull();
    expect(screen.getByText('+3 more')).toBeTruthy();
  });

  it('paginates with a range label and next/previous buttons', async () => {
    mockApi.list.mockResolvedValue({ ...emptyList, items: [doc()], total: 45 });
    renderPage();
    expect(await screen.findByText('1–20 of 45')).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Previous page' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(currentSearch).toBe('?page=2'));
  });
});
