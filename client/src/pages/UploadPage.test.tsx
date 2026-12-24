import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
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
  isRestricted: false,
};

const DUPLICATE = {
  code: 'DUPLICATE_FILE',
  status: 409,
  fields: { documentId: 'd1', documentName: 'Lease 2026' },
};

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/upload']}>
      <Routes>
        <Route path="/upload" element={<UploadPage />} />
        <Route path="/documents/:id" element={<p>detail page</p>} />
        <Route path="/" element={<p>documents page</p>} />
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

/** The form with the details is there once there is a file. */
async function renderWithFile(name?: string) {
  const { container } = renderPage();
  attachFile(container, name);
  await screen.findByRole('option', { name: 'Contract' });
  return container;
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

  it('says which categories are restricted', async () => {
    mockCategories.list.mockResolvedValue({
      items: [{ ...FINANCE_CATEGORY, name: 'Payroll', isRestricted: true }],
    });
    const { container } = renderPage();
    attachFile(container);
    expect(await screen.findByRole('option', { name: 'Payroll (restricted)' })).toBeTruthy();
  });

  it('shows the details only once there is a file', async () => {
    const { container } = renderPage();
    expect(screen.queryByRole('region', { name: 'Details' })).toBeNull();
    attachFile(container);
    expect(screen.getByRole('region', { name: 'Details' })).toBeTruthy();
    await screen.findByRole('option', { name: 'Contract' });
  });

  it('populates the type dropdown from documentTypesApi.list', async () => {
    await renderWithFile();
    expect(screen.getByRole('option', { name: 'Invoice' })).toBeTruthy();
    expect(mockTypes.list).toHaveBeenCalled();
  });

  it('has chosen the first type as soon as the types are there', async () => {
    const chosenAtFirst: boolean[] = [];
    const observer = new MutationObserver(() => {
      if (screen.queryByRole('option', { name: 'Invoice' })) {
        chosenAtFirst.push(screen.queryByLabelText('Amount') !== null);
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    await renderWithFile();
    observer.disconnect();
    expect(chosenAtFirst[0]).toBe(true);
  });

  it('shows the financial trio when the selected type requires it', async () => {
    await renderWithFile();
    // invoice is first and requires financial → trio visible by default
    expect(await screen.findByLabelText('Amount')).toBeTruthy();
  });

  it('hides the financial trio for a non-financial type', async () => {
    await renderWithFile();
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'contract' } });
    await waitFor(() => expect(screen.queryByLabelText('Amount')).toBeNull());
  });

  it('populates the category dropdown from categoriesApi.list', async () => {
    await renderWithFile();
    expect(await screen.findByRole('option', { name: 'Finance' })).toBeTruthy();
    expect(mockCategories.list).toHaveBeenCalled();
  });

  it('renders the tag chip input', async () => {
    await renderWithFile();
    expect(screen.getByPlaceholderText('Add tag…')).toBeTruthy();
  });

  it('submits metadata with type, categoryId and tagNames', async () => {
    mockApi.upload.mockResolvedValue({ id: 'doc-1' } as never);
    await renderWithFile();
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'contract' } });

    fireEvent.change(screen.getByLabelText('Document name'), { target: { value: 'My Contract' } });

    await screen.findByRole('option', { name: 'Finance' });
    const categorySelect = screen.getByLabelText(/^Category/) as HTMLSelectElement;
    fireEvent.change(categorySelect, { target: { value: CATEGORY_ID } });

    const tagInput = screen.getByPlaceholderText('Add tag…');
    fireEvent.change(tagInput, { target: { value: 'q2' } });
    fireEvent.keyDown(tagInput, { key: 'Enter' });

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
    const container = await renderWithFile('Q3 invoice.final.pdf');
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
    const container = await renderWithFile();
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: 'abc' } });
    fireEvent.submit(container.querySelector('form')!);
    expect(await screen.findByText('Enter an amount like 1,250.00')).toBeTruthy();
    expect(mockApi.upload).not.toHaveBeenCalled();
  });

  it('sends grouped amounts as minor units and opens the new document', async () => {
    mockApi.upload.mockResolvedValue({ id: 'doc-9' } as never);
    await renderWithFile();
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
    await renderWithFile();
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'contract' } });
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    expect(await screen.findByText('50%')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel upload' }));
    expect(await screen.findByText(/Upload cancelled/)).toBeTruthy();
  });

  it('shows a readable server error', async () => {
    mockApi.upload.mockRejectedValue({ code: 'UNSUPPORTED_MEDIA_TYPE', message: 'x' });
    await renderWithFile();
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'contract' } });
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/isn't supported/);
  });

  async function sendContract() {
    await renderWithFile();
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'contract' } });
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
  }

  it('says where a file is stored already, and stores it again only when asked', async () => {
    mockApi.upload.mockRejectedValueOnce(DUPLICATE);
    mockApi.upload.mockResolvedValue({ id: 'doc-2' } as never);
    await sendContract();

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('This file is already stored as “Lease 2026”.');
    const link = within(alert).getByRole('link', { name: 'Lease 2026' });
    expect(link.getAttribute('href')).toBe('/documents/d1');
    expect(link.getAttribute('target')).toBe('_blank');
    // The error carries the other document's name: it isn't a problem with this one's.
    expect(screen.getByLabelText('Document name').getAttribute('aria-invalid')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Upload anyway' }));
    expect(await screen.findByText('detail page')).toBeTruthy();
    expect(mockApi.upload.mock.calls.map(([, meta]) => meta.allowDuplicate)).toEqual([
      undefined,
      true,
    ]);
  });

  it('forgets about the stored copy when another file is chosen', async () => {
    mockApi.upload.mockRejectedValue(DUPLICATE);
    await sendContract();
    await screen.findByText(/already stored/);
    fireEvent.click(screen.getByRole('button', { name: 'Choose another file' }));
    expect(screen.queryByText(/already stored/)).toBeNull();
  });

  it.each([
    ['the connection dropped after the last byte', { code: 'NETWORK' }],
    ['the proxy gave up', { code: 'INTERNAL', status: 504 }],
  ])('when %s, says how to find out whether the file arrived', async (_name, error) => {
    mockApi.upload.mockImplementationOnce((_f, _m, opts) => {
      opts?.onProgress?.({ loaded: 1, total: 1, percent: 100 });
      return Promise.reject(error);
    });
    mockApi.upload.mockRejectedValueOnce(DUPLICATE);
    await sendContract();
    expect((await screen.findByRole('alert')).textContent).toBe(
      "The file may have arrived. Press Upload again to check: a file that is stored already isn't stored twice.",
    );
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    expect(await screen.findByText(/This file is already stored/)).toBeTruthy();
    expect(screen.queryByText(/may have arrived/)).toBeNull();
  });

  it('treats an unreadable answer as lost too', async () => {
    mockApi.upload.mockResolvedValue(null as never);
    await sendContract();
    expect((await screen.findByRole('alert')).textContent).toMatch(/may have arrived/);
  });

  it('checks the details again before uploading anyway', async () => {
    mockApi.upload.mockRejectedValue(DUPLICATE);
    await sendContract();
    await screen.findByText(/already stored/);
    fireEvent.change(screen.getByLabelText('Document name'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Upload anyway' }));
    expect(mockApi.upload).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/already stored/)).toBeTruthy();
  });
});

describe('UploadPage with several files', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTypes.list.mockResolvedValue({
      items: [typeDTO('contract', 'Contract', false), typeDTO('invoice', 'Invoice', true)],
    });
    mockCategories.list.mockResolvedValue({ items: [FINANCE_CATEGORY] });
    mockTags.list.mockResolvedValue({ items: [] });
  });

  async function choose(...names: string[]) {
    const { container } = renderPage();
    const files = names.map((n) => new File(['data'], n, { type: 'application/pdf' }));
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files } });
    await screen.findByRole('option', { name: 'Invoice' });
    return files;
  }
  const row = (name: string) => within(screen.getByRole('group', { name }));
  const submit = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

  it('sends each file as its own document with the shared details', async () => {
    mockApi.upload.mockImplementation((f) => Promise.resolve({ id: `id-${f.name}` } as never));
    const files = await choose('a.pdf', 'b.pdf');
    expect(screen.queryByLabelText('Document name')).toBeNull();
    expect(screen.getByText('These details are used for every file.')).toBeTruthy();
    fireEvent.change(row('b.pdf').getByLabelText(/^Document name/), { target: { value: 'Bee' } });
    fireEvent.change(screen.getByLabelText(/^Category/), { target: { value: CATEGORY_ID } });
    fireEvent.change(screen.getByLabelText(/^Note/), { target: { value: 'same' } });
    submit('Upload 2 files');

    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('2 of 2 uploaded'));
    const shared = { type: 'contract', categoryId: CATEGORY_ID, note: 'same', tagNames: [] };
    expect(mockApi.upload.mock.calls.map(([f, meta]) => [f, meta])).toEqual([
      [files[0], expect.objectContaining({ ...shared, documentName: 'a' })],
      [files[1], expect.objectContaining({ ...shared, documentName: 'Bee' })],
    ]);
    expect(row('b.pdf').getByRole('link', { name: 'Bee' }).getAttribute('href')).toBe(
      '/documents/id-b.pdf',
    );
    fireEvent.click(screen.getByRole('link', { name: 'Go to Documents' }));
    expect(screen.getByText('documents page')).toBeTruthy();
  });

  it('starts again with an empty list after all are done', async () => {
    mockApi.upload.mockResolvedValue({ id: 'x' } as never);
    await choose('a.pdf', 'b.pdf');
    submit('Upload 2 files');
    fireEvent.click(await screen.findByRole('button', { name: 'Upload more files' }));
    expect(screen.queryByRole('group', { name: 'a.pdf' })).toBeNull();
    expect(screen.getByTestId('dropzone')).toBeTruthy();
  });

  it('marks rows with a missing name or amount and sends nothing', async () => {
    await choose('a.pdf', 'b.pdf');
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'invoice' } });
    fireEvent.change(row('a.pdf').getByLabelText(/^Amount/), { target: { value: '1,250.50' } });
    fireEvent.change(row('b.pdf').getByLabelText(/^Document name/), { target: { value: ' ' } });
    fireEvent.change(row('b.pdf').getByLabelText(/^Invoice date/), { target: { value: '' } });
    submit('Upload 2 files');
    expect(row('a.pdf').queryByText(/^Enter/)).toBeNull();
    expect(row('b.pdf').getByText('Enter a name')).toBeTruthy();
    expect(row('b.pdf').getByText('Enter a date')).toBeTruthy();
    expect(row('b.pdf').getByText('Enter an amount like 1,250.00')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('Some files need more details.');
    expect(document.activeElement).toBe(row('b.pdf').getByLabelText(/^Document name/));
    expect(mockApi.upload).not.toHaveBeenCalled();
  });

  it('gives each row its own date and amount, in the shared currency', async () => {
    mockApi.upload.mockResolvedValue({ id: 'x' } as never);
    await choose('a.pdf', 'b.pdf');
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'invoice' } });
    for (const [name, date, amount] of [
      ['a.pdf', '2026-01-02', '10'],
      ['b.pdf', '2026-03-04', '20.5'],
    ] as const) {
      fireEvent.change(row(name).getByLabelText(/^Invoice date/), { target: { value: date } });
      fireEvent.change(row(name).getByLabelText(/^Amount/), { target: { value: amount } });
    }
    fireEvent.change(screen.getByLabelText('Currency'), { target: { value: 'USD' } });
    submit('Upload 2 files');
    await waitFor(() => expect(mockApi.upload).toHaveBeenCalledTimes(2));
    expect(mockApi.upload.mock.calls.map(([, m]) => [m.invoiceDate, m.amount, m.currency])).toEqual(
      [
        ['2026-01-02', 1000, 'USD'],
        ['2026-03-04', 2050, 'USD'],
      ],
    );
  });

  it('shows why a file failed, and Try again sends only that one', async () => {
    mockApi.upload
      .mockRejectedValueOnce({ code: 'UNSUPPORTED_MEDIA_TYPE' })
      .mockResolvedValue({ id: 'x' } as never);
    await choose('a.pdf', 'b.pdf');
    submit('Upload 2 files');
    expect(await row('a.pdf').findByText("This file type isn't supported.")).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe('1 of 2 uploaded, 1 failed'),
    );
    submit('Try again');
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('2 of 2 uploaded'));
    expect(mockApi.upload.mock.calls.map(([f]) => f.name)).toEqual(['a.pdf', 'b.pdf', 'a.pdf']);
  });

  it('removes a file from the list, and names those left out', async () => {
    await choose('a.pdf', 'b.pdf', 'c.exe');
    expect(screen.getByRole('alert').textContent).toContain('1 file was left out: c.exe.');
    fireEvent.click(screen.getByRole('button', { name: 'Remove a.pdf' }));
    expect(screen.queryByRole('group', { name: 'a.pdf' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Upload 1 file' })).toBeTruthy();
  });

  it('says what was left out when only one file remains', async () => {
    await choose('a.pdf', 'c.exe');
    expect(screen.getByLabelText('Document name')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('1 file was left out: c.exe.');
  });

  it('keeps the message about too many files when the list is full', async () => {
    await choose(...Array.from({ length: 51 }, (_, i) => `${i}.pdf`));
    expect(screen.queryByTestId('dropzone')).toBeNull();
    expect(screen.getByText('You can upload 50 files at a time, so 1 was left out.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Upload 50 files' })).toBeTruthy();
  });

  it('asks before leaving while files are uploading', async () => {
    mockApi.upload.mockImplementation(
      (_f, _m, opts) =>
        new Promise((_res, reject) => {
          opts?.signal?.addEventListener('abort', () => reject({ code: 'ABORTED' }));
        }),
    );
    await choose('a.pdf', 'b.pdf');
    submit('Upload 2 files');
    fireEvent.click(screen.getByRole('link', { name: 'Documents' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Leave while uploading?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stay' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel upload' }));
    expect(await screen.findByRole('button', { name: 'Upload 2 files' })).toBeTruthy();
    submit('Upload 2 files');
    fireEvent.click(screen.getByRole('link', { name: 'Documents' }));
    fireEvent.click(screen.getByRole('button', { name: 'Leave' }));
    expect(screen.getByText('documents page')).toBeTruthy();
  });

  it('Enter in a text box does not upload the list', async () => {
    await choose('a.pdf', 'b.pdf');
    // fireEvent returns false when the default action (sending the form) was stopped.
    expect(fireEvent.keyDown(row('a.pdf').getByLabelText(/^Document name/), { key: 'Enter' })).toBe(
      false,
    );
    expect(fireEvent.keyDown(screen.getByLabelText(/^Short note/), { key: 'Enter' })).toBe(false);
    expect(fireEvent.keyDown(screen.getByLabelText(/^Note/), { key: 'Enter' })).toBe(true);
    const button = screen.getByRole('button', { name: 'Upload 2 files' });
    expect(fireEvent.keyDown(button, { key: 'Enter' })).toBe(true);
  });

  it('checks the shared details before sending anything', async () => {
    await choose('a.pdf', 'b.pdf');
    fireEvent.change(screen.getByLabelText(/^Note/), { target: { value: 'x'.repeat(2001) } });
    submit('Upload 2 files');
    expect(screen.getByRole('alert').textContent).toBe('The note can have up to 2,000 characters.');
    expect(mockApi.upload).not.toHaveBeenCalled();
  });

  it('says so when a file may have arrived, and sends it again only when asked', async () => {
    mockApi.upload.mockImplementationOnce((_f, _m, opts) => {
      opts?.onProgress?.({ loaded: 1, total: 1, percent: 100 });
      return Promise.reject({ code: 'INTERNAL', status: 504 });
    });
    mockApi.upload.mockResolvedValue({ id: 'x' } as never);
    await choose('a.pdf', 'b.pdf');
    submit('Upload 2 files');
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe('1 of 2 uploaded, 1 to check'),
    );
    expect(row('a.pdf').getByText(/may have arrived/)).toBeTruthy();
    const check = row('a.pdf').getByRole('link', { name: 'Check Documents' });
    expect(check.getAttribute('target')).toBe('_blank');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    fireEvent.click(row('a.pdf').getByRole('button', { name: 'Send again: a.pdf' }));
    submit('Upload 1 file');
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('2 of 2 uploaded'));
  });

  describe('one of which is stored already', () => {
    beforeEach(() => {
      mockApi.upload.mockImplementation((f, meta) =>
        f.name === 'b.pdf' && !meta.allowDuplicate
          ? Promise.reject(DUPLICATE)
          : Promise.resolve({ id: `id-${f.name}` } as never),
      );
    });
    const status = () => screen.getByRole('status').textContent;

    it('uploads the others and says where that one is', async () => {
      await choose('a.pdf', 'b.pdf', 'c.pdf', 'd.pdf');
      submit('Upload 4 files');
      await waitFor(() => expect(status()).toBe('3 of 4 uploaded, 1 already stored'));
      const link = row('b.pdf').getByRole('link', { name: 'Lease 2026' });
      expect(link.getAttribute('href')).toBe('/documents/d1');
      expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
      expect(screen.getByRole('link', { name: 'Go to Documents' })).toBeTruthy();
    });

    it('uploads it anyway, under the name in its row', async () => {
      await choose('a.pdf', 'b.pdf');
      submit('Upload 2 files');
      await waitFor(() => expect(status()).toBe('1 of 2 uploaded, 1 already stored'));
      fireEvent.change(row('b.pdf').getByLabelText(/^Document name/), { target: { value: 'Bee' } });
      submit('Upload anyway: b.pdf');
      await waitFor(() => expect(status()).toBe('2 of 2 uploaded'));
      expect(mockApi.upload).toHaveBeenCalledTimes(3);
      expect(mockApi.upload.mock.calls[2]![1]).toMatchObject({
        documentName: 'Bee',
        allowDuplicate: true,
      });
    });

    it('checks its details before uploading it anyway', async () => {
      await choose('a.pdf', 'b.pdf');
      submit('Upload 2 files');
      await waitFor(() => expect(status()).toBe('1 of 2 uploaded, 1 already stored'));
      fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'invoice' } });
      submit('Upload anyway: b.pdf');
      expect(row('b.pdf').getByText('Enter an amount like 1,250.00')).toBeTruthy();
      expect(document.activeElement).toBe(row('b.pdf').getByLabelText(/^Amount/));
      expect(mockApi.upload).toHaveBeenCalledTimes(2);
    });
  });

  it('keeps an error until that field is changed, or its row is removed', async () => {
    await choose('a.pdf', 'b.pdf');
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'invoice' } });
    fireEvent.change(row('b.pdf').getByLabelText(/^Amount/), { target: { value: '5' } });
    submit('Upload 2 files');
    fireEvent.blur(row('a.pdf').getByLabelText(/^Amount/));
    fireEvent.change(row('a.pdf').getByLabelText(/^Document name/), { target: { value: 'A' } });
    expect(row('a.pdf').getByText('Enter an amount like 1,250.00')).toBeTruthy();
    expect(screen.getByText('Some files need more details.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove a.pdf' }));
    expect(screen.queryByText('Some files need more details.')).toBeNull();
  });

  it('forgets missing amounts when the type no longer needs them', async () => {
    await choose('a.pdf', 'b.pdf');
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'invoice' } });
    submit('Upload 2 files');
    expect(screen.getByText('Some files need more details.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'contract' } });
    expect(screen.queryByText('Some files need more details.')).toBeNull();
  });

  it('still asks for a missing name after the type was changed', async () => {
    await choose('a.pdf', 'b.pdf');
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'invoice' } });
    fireEvent.change(row('a.pdf').getByLabelText(/^Document name/), { target: { value: '' } });
    submit('Upload 2 files');
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'contract' } });
    expect(row('a.pdf').getByText('Enter a name')).toBeTruthy();
    expect(screen.getByText('Some files need more details.')).toBeTruthy();
  });

  it('moves focus to the next file after removing one', async () => {
    await choose('a.pdf', 'b.pdf', 'c.pdf');
    const remove = (name: string) => screen.getByRole('button', { name: `Remove ${name}` });
    fireEvent.click(remove('b.pdf'));
    expect(document.activeElement).toBe(remove('c.pdf'));
    fireEvent.click(remove('c.pdf'));
    expect(document.activeElement).toBe(remove('a.pdf'));
    fireEvent.click(remove('a.pdf'));
    expect(document.activeElement).toBe(screen.getByTestId('dropzone'));
  });

  it('still says how far it is after cancelling the first file', async () => {
    mockApi.upload.mockImplementation(
      (_f, _m, opts) =>
        new Promise((_res, reject) => {
          opts?.signal?.addEventListener('abort', () => reject({ code: 'ABORTED' }));
        }),
    );
    await choose('a.pdf', 'b.pdf');
    submit('Upload 2 files');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel upload' }));
    await screen.findByRole('button', { name: 'Upload 2 files' });
    expect(screen.getByRole('status').textContent).toBe('0 of 2 uploaded');
  });

  it('uses a name, date and amount typed before the files were chosen', async () => {
    const container = await renderWithFile('wrong.pdf');
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'invoice' } });
    fireEvent.change(screen.getByLabelText('Document name'), { target: { value: 'Typed' } });
    fireEvent.change(screen.getByLabelText('Invoice date'), { target: { value: '2026-02-03' } });
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '12.50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Choose another file' }));
    const pick = (...names: string[]) =>
      fireEvent.change(container.querySelector('input[type="file"]')!, {
        target: { files: names.map((n) => new File(['data'], n)) },
      });
    const values = (name: string) =>
      [/^Document name/, /^Invoice date/, /^Amount/].map(
        (label) => (row(name).getByLabelText(label) as HTMLInputElement).value,
      );
    pick('a.pdf', 'b.pdf');
    pick('c.pdf');
    expect(values('a.pdf')).toEqual(['Typed', '2026-02-03', '12.50']);
    expect(values('b.pdf')).toEqual(['b', '2026-02-03', '']);
    expect(values('c.pdf')).toEqual(['c', '2026-02-03', '']);

    for (const name of ['a.pdf', 'b.pdf', 'c.pdf']) {
      fireEvent.click(screen.getByRole('button', { name: `Remove ${name}` }));
    }
    pick('d.pdf', 'e.pdf');
    expect(values('d.pdf')[0]).toBe('d');
  });

  it('does not add the same file twice', async () => {
    const { container } = renderPage();
    const [a, b] = [new File(['data'], 'a.pdf'), new File(['data'], 'b.pdf')];
    const input = container.querySelector('input[type="file"]')!;
    fireEvent.change(input, { target: { files: [a, b] } });
    fireEvent.change(input, { target: { files: [a] } });
    expect(screen.getAllByRole('button', { name: /^Remove/ })).toHaveLength(2);
    expect(screen.getByText('1 file is in the list already: a.pdf.')).toBeTruthy();
  });
});
