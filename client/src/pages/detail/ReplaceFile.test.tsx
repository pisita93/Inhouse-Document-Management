import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { api } from '../../api.js';
import type { UploadOptions } from '../../api.js';
import type { DocumentDTO } from '../../types.js';
import { ReplaceFile } from './ReplaceFile.js';

vi.mock('../../api.js', () => ({ api: { replaceFile: vi.fn(), getById: vi.fn() } }));
const mockApi = vi.mocked(api);

const DOC: DocumentDTO = {
  id: 'd1',
  documentName: 'Scan',
  type: 'report',
  category: null,
  tags: [],
  documentDate: '2026-05-01',
  invoiceDate: null,
  amount: null,
  currency: null,
  filename: 'f.jpg',
  originalName: 'invoice.jpg',
  mimeType: 'image/jpeg',
  sizeBytes: 2 * 1024 * 1024,
  createdAt: '2026-05-01T00:00:00.000Z',
};

const pdf = () =>
  new File([new Uint8Array(640 * 1024)], 'invoice.pdf', { type: 'application/pdf' });

function setup(currentVersionNo = 1) {
  const onReplaced = vi.fn();
  render(<ReplaceFile doc={DOC} currentVersionNo={currentVersionNo} onReplaced={onReplaced} />);
  const button = screen.getByRole('button', { name: 'Replace file' });
  const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
  return { onReplaced, button, input };
}

function pick(input: HTMLInputElement, file: File) {
  fireEvent.change(input, { target: { files: [file] } });
}

const dialog = () => screen.getByRole('alertdialog', { name: 'Replace file?' });

describe('ReplaceFile', () => {
  beforeEach(() => vi.clearAllMocks());

  it('the button opens the file picker, which accepts the shared list of types', () => {
    const { button, input } = setup();
    const click = vi.spyOn(input, 'click');
    fireEvent.click(button);
    expect(click).toHaveBeenCalled();
    expect(input.getAttribute('accept')).toContain('.pdf');
  });

  it('choosing a file opens the dialog with the current and new file', () => {
    const { button, input } = setup(2);
    button.focus();
    pick(input, pdf());

    const d = dialog();
    expect(d.textContent).toContain('invoice.jpg');
    expect(d.textContent).toContain('2.0 MB');
    expect(d.textContent).toContain('invoice.pdf');
    expect(d.textContent).toContain('640.0 KB');
    expect(d.textContent).toContain('The current file is kept as version 2.');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
  });

  it('shows the format-change note only when the format differs', () => {
    const { input } = setup();
    pick(input, pdf());
    expect(dialog().textContent).toContain('The new file is a different format (JPG → PDF).');

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    pick(input, new File(['x'], 'rescan.JPEG', { type: 'image/jpeg' }));
    expect(dialog().textContent).not.toContain('different format');
  });

  it('rejects an unsupported file without calling the API', () => {
    const { input } = setup();
    pick(input, new File(['MZ'], 'tool.exe', { type: 'application/x-msdownload' }));
    expect(screen.getByRole('alert').textContent).toBe("This file type isn't supported.");
    fireEvent.click(screen.getByRole('button', { name: 'Replace' }));
    expect(mockApi.replaceFile).not.toHaveBeenCalled();
  });

  it('Replace uploads with progress and reports the result', async () => {
    let finish: (dto: DocumentDTO) => void = () => {};
    let opts: UploadOptions = {};
    mockApi.replaceFile.mockImplementation((_id, _file, o) => {
      opts = o ?? {};
      return new Promise((resolve) => (finish = resolve));
    });
    const { onReplaced, input } = setup();
    const file = pdf();
    pick(input, file);
    fireEvent.click(screen.getByRole('button', { name: 'Replace' }));

    expect(mockApi.replaceFile).toHaveBeenCalledWith('d1', file, expect.anything());
    act(() => opts.onProgress?.({ loaded: 320 * 1024, total: 640 * 1024, percent: 50 }));
    expect(screen.getByRole('progressbar')).toBeTruthy();
    expect(dialog().textContent).toContain('50%');

    const updated = { ...DOC, originalName: 'invoice.pdf' };
    await act(async () => finish(updated));
    expect(onReplaced).toHaveBeenCalledWith(updated);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('Cancel upload aborts and keeps the dialog open with a notice', async () => {
    let signal: AbortSignal | undefined;
    mockApi.replaceFile.mockImplementation(
      (_id, _file, o) =>
        new Promise((_resolve, reject) => {
          signal = o?.signal;
          signal?.addEventListener('abort', () => reject({ code: 'ABORTED', message: 'aborted' }));
        }),
    );
    const { input, onReplaced } = setup();
    pick(input, pdf());
    fireEvent.click(screen.getByRole('button', { name: 'Replace' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel upload' }));

    await waitFor(() =>
      expect(dialog().textContent).toContain('Upload cancelled. Nothing was changed.'),
    );
    expect(signal?.aborted).toBe(true);
    expect(onReplaced).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Replace' })).toBeTruthy();
  });

  it('a server error shows inline and Choose another file re-opens the picker', async () => {
    mockApi.replaceFile.mockRejectedValue({ code: 'FILE_TOO_LARGE', message: 'too big' });
    const { input } = setup();
    pick(input, pdf());
    fireEvent.click(screen.getByRole('button', { name: 'Replace' }));

    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe(
        'This file is larger than the 4 GB limit.',
      ),
    );
    const click = vi.spyOn(input, 'click');
    fireEvent.click(screen.getByRole('button', { name: 'Choose another file' }));
    expect(click).toHaveBeenCalled();
  });

  it('shows the new file when an earlier try did arrive, but its answer was lost', async () => {
    const updated = { ...DOC, filename: 'g.pdf', originalName: 'invoice.pdf' };
    mockApi.replaceFile
      .mockRejectedValueOnce({ code: 'NETWORK' })
      .mockRejectedValueOnce({ code: 'SAME_FILE', message: 'x' });
    mockApi.getById.mockResolvedValue(updated);
    const { input, onReplaced } = setup();
    pick(input, pdf());
    fireEvent.click(screen.getByRole('button', { name: 'Replace' }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Replace' }));
    await waitFor(() => expect(onReplaced).toHaveBeenCalledWith(updated));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it.each([
    ['is the one shown', () => Promise.resolve(DOC)],
    ["can't be looked up", () => Promise.reject({ code: 'NETWORK' })],
  ])('says so when the document already has the file, and it %s', async (_name, lookUp) => {
    mockApi.replaceFile.mockRejectedValue({ code: 'SAME_FILE', message: 'x' });
    mockApi.getById.mockImplementation(lookUp);
    const { input, onReplaced } = setup();
    pick(input, pdf());
    fireEvent.click(screen.getByRole('button', { name: 'Replace' }));
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe(
        'This is the file the document already has.',
      ),
    );
    expect(onReplaced).not.toHaveBeenCalled();
  });

  it('focus returns to Replace file when the dialog closes', () => {
    const { button, input } = setup();
    button.focus();
    pick(input, pdf());
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(document.activeElement).toBe(button);
  });
});
