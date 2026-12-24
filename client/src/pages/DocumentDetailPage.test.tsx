import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import type { CategoryDTO, DocumentDTO, FileVersionDTO } from '../types.js';
import { DocumentDetailPage } from './DocumentDetailPage.js';
import { api, categoriesApi, documentTypesApi } from '../api.js';

vi.mock('../api.js', () => ({
  api: {
    getById: vi.fn(),
    update: vi.fn(),
    revisions: vi.fn(),
    remove: vi.fn(),
    listVersions: vi.fn(),
    replaceFile: vi.fn(),
    fileUrl: (id: string, opts: { inline?: boolean } = {}) =>
      `/api/documents/${id}/file${opts.inline ? '?inline=1' : ''}`,
    versionFileUrl: (id: string, n: number) => `/api/documents/${id}/versions/${n}/file`,
  },
  categoriesApi: { list: vi.fn() },
  documentTypesApi: { list: vi.fn() },
}));

const mockApi = vi.mocked(api);
const mockCategories = vi.mocked(categoriesApi);
const mockTypes = vi.mocked(documentTypesApi);

const DOC: DocumentDTO = {
  id: 'd1',
  documentName: 'Old Name',
  type: 'report',
  category: null,
  tags: [],
  documentDate: '2026-05-01',
  invoiceDate: null,
  amount: null,
  currency: null,
  filename: 'f.pdf',
  originalName: 'f.pdf',
  mimeType: 'application/pdf',
  sizeBytes: 1024,
  createdAt: '2026-05-01T00:00:00.000Z',
};

function currentVersion(versionNo: number, doc: DocumentDTO): FileVersionDTO {
  return {
    versionNo,
    originalName: doc.originalName,
    mimeType: doc.mimeType,
    sizeBytes: doc.sizeBytes,
    uploadedAt: doc.createdAt,
    isCurrent: true,
  };
}

const V1_ARCHIVED: FileVersionDTO = {
  versionNo: 1,
  originalName: 'scan.jpg',
  mimeType: 'image/jpeg',
  sizeBytes: 2048,
  uploadedAt: '2026-04-01T00:00:00.000Z',
  isCurrent: false,
};

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/documents/d1']}>
      <Routes>
        <Route path="/documents/:id" element={<DocumentDetailPage />} />
        <Route path="/" element={<p>documents list</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('DocumentDetailPage edit', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockApi.getById.mockResolvedValue(DOC);
    mockApi.update.mockResolvedValue({ ...DOC, documentName: 'New Name' });
    mockApi.revisions.mockResolvedValue({ items: [] });
    mockApi.listVersions.mockResolvedValue({ items: [currentVersion(1, DOC)] });
    mockCategories.list.mockResolvedValue({ items: [] });
    mockTypes.list.mockResolvedValue({
      items: [
        {
          id: 'report',
          label: 'Report',
          requiresFinancial: false,
          sortOrder: 0,
          disabledAt: null,
          createdAt: '',
        },
        {
          id: 'invoice',
          label: 'Invoice',
          requiresFinancial: true,
          sortOrder: 0,
          disabledAt: null,
          createdAt: '',
        },
      ],
    });
  });

  it('saves an edited name via api.update', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Document name'), { target: { value: 'New Name' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() =>
      expect(mockApi.update).toHaveBeenCalledWith(
        'd1',
        expect.objectContaining({ documentName: 'New Name' }),
      ),
    );
  });

  it('sends the category only when it was changed, so an old form never moves a document', async () => {
    const office = { id: 'office', name: 'Office', isRestricted: false } as CategoryDTO;
    mockCategories.list.mockResolvedValue({ items: [office] });
    renderPage();
    const save = async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
      await screen.findByRole('button', { name: 'Edit' });
      return mockApi.update.mock.calls.at(-1)![1];
    };
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText(/^Note/), { target: { value: 'typo' } });
    expect(await save()).not.toHaveProperty('categoryId');

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    await screen.findByRole('option', { name: 'Office' });
    fireEvent.change(screen.getByLabelText(/^Category/), { target: { value: 'office' } });
    expect(await save()).toHaveProperty('categoryId', 'office');
  });

  it('moves focus into the form on Edit, and back to Edit on Cancel', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    expect(document.activeElement).toBe(screen.getByLabelText('Document name'));

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit' }));
  });

  it('returns focus to Edit after saving', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    const edit = await screen.findByRole('button', { name: 'Edit' });
    await waitFor(() => expect(document.activeElement).toBe(edit));
  });

  it('leaves focus alone when the page opens', async () => {
    renderPage();
    await screen.findByRole('button', { name: 'Edit' });
    expect(document.activeElement).toBe(document.body);
  });

  it('renders the history panel from api.revisions', async () => {
    mockApi.revisions.mockResolvedValue({
      items: [
        {
          id: 'r1',
          documentId: 'd1',
          field: 'documentName',
          oldValue: 'Old Name',
          newValue: 'New Name',
          changedBy: null,
          changedByName: null,
          changedAt: '2026-06-20T00:00:00.000Z',
        },
      ],
    });
    renderPage();
    const entry = (await screen.findByText(/Name changed from/)).closest('li');
    expect(entry?.textContent).toContain('Old Name');
    expect(entry?.textContent).toContain('New Name');
  });

  it('shows the title once as the page heading with readable metadata', async () => {
    mockApi.getById.mockResolvedValue({
      ...DOC,
      type: 'invoice',
      invoiceDate: '2026-04-15',
      amount: 1999900,
      currency: 'THB',
      category: { id: 'c1', name: 'Finance', isRestricted: false },
      tags: [{ id: 't1', name: 'q2' }],
    });
    renderPage();
    expect(await screen.findByRole('heading', { level: 1, name: 'Old Name' })).toBeTruthy();
    expect(screen.getAllByRole('heading', { name: 'Old Name' })).toHaveLength(1);
    expect(screen.getByText('19,999.00 THB')).toBeTruthy();
    expect(screen.getByText('15 Apr 2026')).toBeTruthy();
    expect(screen.getByText('Finance')).toBeTruthy();
    expect(screen.getByText('q2')).toBeTruthy();
    expect(screen.getByText('1.0 KB')).toBeTruthy();
    await waitFor(() => expect(screen.getByText('Invoice')).toBeTruthy());
    expect(document.title).toBe('Old Name · Inhouse DMS');
  });

  it('rejects an invalid amount when editing a financial document', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    await waitFor(() => expect(screen.getByRole('option', { name: 'Invoice' })).toBeTruthy());
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'invoice' } });
    fireEvent.change(screen.getByLabelText('Invoice date'), { target: { value: '2026-04-15' } });
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: 'lots' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Enter an amount like 1,250.00')).toBeTruthy();
    expect(mockApi.update).not.toHaveBeenCalled();
  });

  it('says when a new category shows the document to everyone', async () => {
    const WARNING =
      'Everyone will be able to see this document, with its history and old versions.';
    const payroll = { id: 'pay', name: 'Payroll', isRestricted: true };
    vi.mocked(categoriesApi.list).mockResolvedValue({
      items: [
        payroll,
        { id: 'legal', name: 'Legal', isRestricted: true },
        { id: 'office', name: 'Office', isRestricted: false },
      ] as CategoryDTO[],
    });
    mockApi.getById.mockResolvedValue({ ...DOC, category: payroll });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const field = screen.getByLabelText<HTMLSelectElement>(/^Category/);
    await waitFor(() =>
      expect([...field.options].map((o) => o.text)).toEqual([
        'None',
        'Payroll (restricted)',
        'Legal (restricted)',
        'Office',
      ]),
    );
    for (const [value, isShown] of [
      ['office', true],
      ['pay', false],
      ['', true],
      ['legal', false],
    ] as const) {
      fireEvent.change(field, { target: { value } });
      expect(screen.queryByText(WARNING) !== null, value).toBe(isShown);
    }
  });

  it('confirms before deleting, then returns to the list', async () => {
    mockApi.remove.mockResolvedValue(undefined);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Delete “Old Name”?' });
    expect(dialog.textContent).toContain(
      'It moves to the recycle bin, where you can restore it for 30 days.',
    );
    expect(dialog).toBeTruthy();
    expect(mockApi.remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete document' }));
    expect(await screen.findByText('documents list')).toBeTruthy();
    expect(mockApi.remove).toHaveBeenCalledWith('d1');
  });

  it('keeps the dialog open with an error when delete fails', async () => {
    mockApi.remove.mockRejectedValue({ code: 'DB_BUSY', message: 'busy' });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete document' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/busy/i);
    expect(screen.getByRole('alertdialog')).toBeTruthy();
  });

  it('shows a not-found state for a missing document', async () => {
    mockApi.getById.mockRejectedValue({ code: 'NOT_FOUND', message: 'document not found' });
    renderPage();
    expect(await screen.findByText('Document not found')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to documents' })).toBeTruthy();
  });
});

describe('DocumentDetailPage file versions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockApi.getById.mockResolvedValue(DOC);
    mockApi.revisions.mockResolvedValue({ items: [] });
    mockCategories.list.mockResolvedValue({ items: [] });
    mockTypes.list.mockResolvedValue({ items: [] });
  });

  it('hides the Versions panel and the v-number while there is one version', async () => {
    mockApi.listVersions.mockResolvedValue({ items: [currentVersion(1, DOC)] });
    renderPage();
    await screen.findByRole('heading', { level: 1, name: 'Old Name' });
    await waitFor(() => expect(mockApi.listVersions).toHaveBeenCalledWith('d1'));
    expect(screen.queryByRole('heading', { name: 'Versions' })).toBeNull();
    expect(screen.queryByText(/^v1 ·/)).toBeNull();
  });

  it('shows the Versions panel and v-number in the File row when there are several versions', async () => {
    mockApi.listVersions.mockResolvedValue({ items: [currentVersion(2, DOC), V1_ARCHIVED] });
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Versions' })).toBeTruthy();
    expect(screen.getByText('v2 ·')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Download version 1 (scan.jpg)' })).toBeTruthy();
  });

  it('after a replacement it reloads versions and history, announces the new version, and cache-busts the preview', async () => {
    const replaced: DocumentDTO = { ...DOC, filename: 'n.pdf', originalName: 'new.pdf' };
    mockApi.listVersions
      .mockResolvedValueOnce({ items: [currentVersion(1, DOC)] })
      .mockResolvedValue({ items: [currentVersion(2, replaced), V1_ARCHIVED] });
    mockApi.replaceFile.mockResolvedValue(replaced);
    renderPage();
    await screen.findByRole('heading', { level: 1, name: 'Old Name' });

    const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
    fireEvent.change(input, {
      target: { files: [new File(['%PDF'], 'new.pdf', { type: 'application/pdf' })] },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Replace' }));

    expect(await screen.findByText('File replaced. Version 2 is now current.')).toBeTruthy();
    expect(mockApi.revisions).toHaveBeenCalledTimes(2);
    expect(await screen.findByRole('heading', { name: 'Versions' })).toBeTruthy();
    const preview = document.querySelector('iframe, object, embed');
    expect(preview?.getAttribute('src') ?? preview?.getAttribute('data')).toContain('v=2');
  });
});
