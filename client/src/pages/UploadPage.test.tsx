import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { CategoryDTO, DocumentTypeDTO } from '../types.js';
import { UploadPage } from './UploadPage.js';
import { api, documentTypesApi, categoriesApi, tagsApi } from '../api.js';

vi.mock('../api.js', () => ({
  api: { upload: vi.fn() },
  documentTypesApi: { list: vi.fn() },
  categoriesApi: { list: vi.fn() },
  tagsApi: { list: vi.fn() },
}));

const mockApi = vi.mocked(api);
const mockTypes = vi.mocked(documentTypesApi);
const mockCategories = vi.mocked(categoriesApi);
const mockTags = vi.mocked(tagsApi);

const CATEGORY_ID = '11111111-1111-1111-1111-111111111111';

function typeDTO(id: string, label: string, requiresFinancial: boolean): DocumentTypeDTO {
  return { id, label, requiresFinancial, sortOrder: 0, disabledAt: null, createdAt: '2026-01-01' };
}

const FINANCE_CATEGORY: CategoryDTO = {
  id: CATEGORY_ID,
  name: 'Finance',
  sortOrder: 0,
  disabledAt: null,
  createdAt: '2026-01-01',
};

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/upload']}>
      <Routes>
        <Route path="/upload" element={<UploadPage />} />
        <Route path="/documents/:id" element={<p>detail page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

function attachFile(container: HTMLElement, name = 'doc.pdf') {
  const input = container.querySelector('input[type="file"]') as HTMLInputElement;
  const file = new File(['data'], name, { type: 'application/pdf' });
  fireEvent.change(input, { target: { files: [file] } });
  return file;
}

describe('UploadPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTypes.list.mockResolvedValue({
      items: [typeDTO('invoice', 'Invoice', true), typeDTO('contract', 'Contract', false)],
    });
    mockCategories.list.mockResolvedValue({ items: [FINANCE_CATEGORY] });
    mockTags.list.mockResolvedValue({ items: [] });
  });

  it('populates the type dropdown from documentTypesApi.list', async () => {
    renderPage();
    expect(await screen.findByRole('option', { name: 'Invoice' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Contract' })).toBeTruthy();
    expect(mockTypes.list).toHaveBeenCalled();
  });

  it('shows the financial trio when the selected type requires it', async () => {
    renderPage();
    await screen.findByRole('option', { name: 'Invoice' });
    // invoice is first and requires financial → trio visible by default
    expect(await screen.findByLabelText('Amount')).toBeTruthy();
  });

  it('hides the financial trio for a non-financial type', async () => {
    renderPage();
    const select = (await screen.findByLabelText('Type')) as HTMLSelectElement;
    // Types load asynchronously; changing the value before the option exists is a no-op.
    await screen.findByRole('option', { name: 'Contract' });
    fireEvent.change(select, { target: { value: 'contract' } });
    await waitFor(() => expect(screen.queryByLabelText('Amount')).toBeNull());
  });

  it('populates the category dropdown from categoriesApi.list', async () => {
    renderPage();
    expect(await screen.findByRole('option', { name: 'Finance' })).toBeTruthy();
    expect(mockCategories.list).toHaveBeenCalled();
  });

  it('renders the tag chip input', async () => {
    renderPage();
    await screen.findByRole('option', { name: 'Invoice' });
    expect(screen.getByPlaceholderText('Add tag…')).toBeTruthy();
  });

  it('submits metadata with type, categoryId and tagNames', async () => {
    mockApi.upload.mockResolvedValue({ id: 'doc-1' } as never);
    const { container } = renderPage();

    const typeSelect = (await screen.findByLabelText('Type')) as HTMLSelectElement;
    // Types load asynchronously; changing the value before the option exists is a no-op.
    await screen.findByRole('option', { name: 'Contract' });
    fireEvent.change(typeSelect, { target: { value: 'contract' } });

    fireEvent.change(screen.getByLabelText('Document name'), { target: { value: 'My Contract' } });

    const categorySelect = screen.getByLabelText(/^Category/) as HTMLSelectElement;
    fireEvent.change(categorySelect, { target: { value: CATEGORY_ID } });

    const tagInput = screen.getByPlaceholderText('Add tag…');
    fireEvent.change(tagInput, { target: { value: 'q2' } });
    fireEvent.keyDown(tagInput, { key: 'Enter' });

    attachFile(container);

    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));

    await waitFor(() => expect(mockApi.upload).toHaveBeenCalled());
    const [, meta] = mockApi.upload.mock.calls[0]!;
    expect(meta).toEqual(
      expect.objectContaining({
        type: 'contract',
        categoryId: CATEGORY_ID,
        tagNames: ['q2'],
      }),
    );
  });

  it('pre-fills the document name from the file name until the user edits it', async () => {
    const { container } = renderPage();
    await screen.findByRole('option', { name: 'Invoice' });
    attachFile(container, 'Q3 invoice.final.pdf');
    expect((screen.getByLabelText('Document name') as HTMLInputElement).value).toBe(
      'Q3 invoice.final',
    );
    expect(screen.getByText('Q3 invoice.final.pdf')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Document name'), { target: { value: 'Mine' } });
    fireEvent.click(screen.getByRole('button', { name: 'Choose another file' }));
    attachFile(container, 'other.pdf');
    expect((screen.getByLabelText('Document name') as HTMLInputElement).value).toBe('Mine');
  });

  it('rejects an amount that is not a number', async () => {
    const { container } = renderPage();
    await screen.findByLabelText('Amount');
    attachFile(container);
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: 'abc' } });
    fireEvent.submit(container.querySelector('form')!);
    expect(await screen.findByText('Enter an amount like 1,250.00')).toBeTruthy();
    expect(mockApi.upload).not.toHaveBeenCalled();
  });

  it('sends grouped amounts as minor units and opens the new document', async () => {
    mockApi.upload.mockResolvedValue({ id: 'doc-9' } as never);
    const { container } = renderPage();
    await screen.findByLabelText('Amount');
    attachFile(container);
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '1,250.50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    await waitFor(() => expect(mockApi.upload).toHaveBeenCalled());
    expect(mockApi.upload.mock.calls[0]![1]).toEqual(
      expect.objectContaining({ amount: 125050, currency: 'THB' }),
    );
    expect(await screen.findByText('detail page')).toBeTruthy();
  });

  it('shows progress while uploading and can cancel', async () => {
    let reject: (e: unknown) => void = () => {};
    mockApi.upload.mockImplementation((_f, _m, opts) => {
      opts?.onProgress?.({ loaded: 50, total: 100, percent: 50 });
      opts?.signal?.addEventListener('abort', () => reject({ code: 'ABORTED' }));
      return new Promise((_res, rej) => {
        reject = rej;
      });
    });
    const { container } = renderPage();
    await screen.findByRole('option', { name: 'Invoice' });
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'contract' } });
    attachFile(container);
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    expect(await screen.findByText('50%')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel upload' }));
    expect(await screen.findByText(/Upload cancelled/)).toBeTruthy();
  });

  it('shows a readable server error', async () => {
    mockApi.upload.mockRejectedValue({ code: 'UNSUPPORTED_MEDIA_TYPE', message: 'x' });
    const { container } = renderPage();
    await screen.findByRole('option', { name: 'Invoice' });
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'contract' } });
    attachFile(container);
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/isn't supported/);
  });
});
