import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import type { DocumentDTO } from '../types.js';
import { DocumentDetailPage } from './DocumentDetailPage.js';
import { api, categoriesApi, documentTypesApi } from '../api.js';

vi.mock('../api.js', () => ({
  api: {
    getById: vi.fn(),
    update: vi.fn(),
    revisions: vi.fn(),
    remove: vi.fn(),
    fileUrl: (id: string) => `/api/documents/${id}/file`,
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

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/documents/d1']}>
      <Routes>
        <Route path="/documents/:id" element={<DocumentDetailPage />} />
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
    fireEvent.click(await screen.findByRole('button', { name: /edit/i }));
    fireEvent.change(screen.getByLabelText('Document Name'), { target: { value: 'New Name' } });
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    await waitFor(() =>
      expect(mockApi.update).toHaveBeenCalledWith(
        'd1',
        expect.objectContaining({ documentName: 'New Name' }),
      ),
    );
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
          changedAt: '2026-06-20T00:00:00.000Z',
        },
      ],
    });
    renderPage();
    const entry = (await screen.findByText(/documentName/)).closest('li');
    expect(entry?.textContent).toContain('Old Name');
    expect(entry?.textContent).toContain('New Name');
  });
});
