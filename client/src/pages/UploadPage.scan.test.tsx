import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { api, categoriesApi, documentTypesApi, tagsApi } from '../api.js';
import { buildPdf } from '../lib/scan/buildPdf.js';
import { preparePage, UnreadablePhotoError } from '../lib/scan/preparePage.js';
import { UploadPage } from './UploadPage.js';

vi.mock('../api.js', () => ({
  api: { upload: vi.fn() },
  documentTypesApi: { list: vi.fn() },
  categoriesApi: { list: vi.fn() },
  tagsApi: { list: vi.fn() },
}));
vi.mock('../lib/scan/preparePage.js', async (original) => ({
  ...(await original<object>()),
  preparePage: vi.fn(),
}));
vi.mock('../lib/scan/buildPdf.js', async (original) => ({
  ...(await original<object>()),
  buildPdf: vi.fn(),
}));
const build = vi.mocked(buildPdf);
const upload = vi.mocked(api.upload);

const photo = (name: string) => new File([name], name, { type: 'image/jpeg' });
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const input = (id: string) => document.getElementById(id) as HTMLInputElement;
/** The turns of each page, in order. */
const pageList = () =>
  [...document.querySelectorAll<HTMLElement>('.scanner__page')].map((li) => li.dataset.turns);

async function addPhotos(...names: string[]) {
  fireEvent.change(input('scan-photos'), { target: { files: names.map(photo) } });
  await waitFor(() => expect(screen.queryByText(/^Reading/)).toBeNull());
}

async function openScanner(...names: string[]) {
  render(
    <BrowserRouter>
      <Link to="/other">Elsewhere</Link>
      <Routes>
        <Route path="/upload" element={<UploadPage />} />
        <Route path="/documents/:id" element={<p>detail page</p>} />
        <Route path="/other" element={<p>other page</p>} />
      </Routes>
    </BrowserRouter>,
  );
  await screen.findByRole('option', { name: 'Contract' });
  click('Scan pages');
  if (names.length > 0) await addPhotos(...names);
}

async function makePdf() {
  click('Make PDF');
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Make PDF' })).toBeNull());
}

describe('UploadPage scanning', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState(null, '', '/upload');
    URL.createObjectURL = vi.fn(() => 'blob:preview');
    URL.revokeObjectURL = vi.fn();
    vi.mocked(documentTypesApi.list).mockResolvedValue({
      items: [
        {
          id: 'contract',
          label: 'Contract',
          requiresFinancial: false,
          sortOrder: 0,
          disabledAt: null,
          createdAt: '2026-01-01',
        },
      ],
    });
    vi.mocked(categoriesApi.list).mockResolvedValue({ items: [] });
    vi.mocked(tagsApi.list).mockResolvedValue({ items: [] });
    vi.mocked(preparePage).mockImplementation(async (file) => {
      if (!file.name.endsWith('.jpg')) throw new UnreadablePhotoError(file.name);
      return { image: file, preview: file, width: 4, height: 3 };
    });
    build.mockImplementation(async (_pages, name) => new File(['%PDF'], name));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('shows the scanner in place of the drop area', async () => {
    await openScanner();
    expect(screen.queryByTestId('dropzone')).toBeNull();
    expect(input('scan-camera')).toHaveAttribute('accept', 'image/*');
    expect(input('scan-camera')).toHaveAttribute('capture', 'environment');
    expect(input('scan-camera').multiple).toBe(false);
    expect(input('scan-photos')).toHaveAttribute('accept', 'image/*');
    expect(input('scan-photos')).not.toHaveAttribute('capture');
    expect(input('scan-photos').multiple).toBe(true);
    expect(button('Make PDF')).toBeDisabled();
    expect(button('Add page')).toHaveFocus();
  });

  it('opens the camera at once on a phone, but not on a computer', async () => {
    const opened = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
    await openScanner();
    expect(opened).not.toHaveBeenCalled();
    click('Cancel scan');
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    click('Scan pages');
    expect(opened.mock.contexts).toEqual([input('scan-camera')]);
    opened.mockRestore();
  });

  it('makes a PDF of the pages as arranged and hands it to the form', async () => {
    await openScanner('a.jpg', 'b.jpg', 'c.jpg');
    click('Rotate page 2');
    expect(pageList()).toEqual(['0', '1', '0']);
    click('Move page 2 up');
    click('Remove page 3');
    await makePdf();

    const [pages, name] = build.mock.calls[0]!;
    expect(pages.map((p) => (p.image as File).name)).toEqual(['b.jpg', 'a.jpg']);
    expect(pages.map((p) => p.turns)).toEqual([1, 0]);
    expect(name).toMatch(/^Scan \d{4}-\d\d-\d\d \d\d\.\d\d\.pdf$/);
    expect(screen.getByText(name)).toBeInTheDocument();
    expect(screen.getByLabelText('Document name')).toHaveValue(name.replace('.pdf', ''));
  });

  it('cannot move the first page up or the last one down', async () => {
    await openScanner('a.jpg', 'b.jpg');
    expect(button('Move page 1 up')).toBeDisabled();
    expect(button('Move page 1 down')).toBeEnabled();
    expect(button('Move page 2 down')).toBeDisabled();
  });

  it('keeps the focus on the page that was moved, and near one that was removed', async () => {
    await openScanner('a.jpg', 'b.jpg', 'c.jpg');
    button('Move page 1 down').focus();
    click('Move page 1 down');
    expect(button('Move page 2 down')).toHaveFocus();
    click('Move page 2 down');
    expect(button('Move page 3 up')).toHaveFocus(); // the last can't go further down
    click('Remove page 2');
    expect(button('Remove page 2')).toHaveFocus();
    click('Remove page 2');
    expect(button('Remove page 1')).toHaveFocus();
    click('Remove page 1');
    expect(button('Add page')).toHaveFocus();
  });

  it('names a photo it cannot read and keeps the others', async () => {
    await openScanner('a.jpg', 'x.heic');
    expect(screen.getByRole('alert')).toHaveTextContent("x.heic can't be read as a photo.");
    expect(pageList()).toHaveLength(1);
  });

  it('stops at 30 pages and says why', async () => {
    await openScanner(...Array.from({ length: 30 }, (_, i) => `${i}.jpg`));
    expect(button('Add page')).toBeDisabled();
    expect(button('Choose photos')).toBeDisabled();
    expect(screen.getByText(/A scan can have 30 pages\. Make the PDF/)).toBeInTheDocument();
  });

  it('keeps the pages when the PDF cannot be made', async () => {
    build.mockRejectedValueOnce(new Error('offline'));
    await openScanner('a.jpg');
    click('Make PDF');
    expect(await screen.findByRole('alert')).toHaveTextContent("The PDF couldn't be made.");
    expect(pageList()).toHaveLength(1);
    await makePdf();
  });

  it('asks before cancelling, but only when there are pages', async () => {
    await openScanner('a.jpg');
    click('Cancel scan');
    const dialog = screen.getByRole('alertdialog', { name: 'Discard these pages?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep' }));
    expect(pageList()).toHaveLength(1);
    click('Cancel scan');
    click('Discard');
    expect(screen.getByTestId('dropzone')).toBeInTheDocument();
    expect(button('Scan pages')).toHaveFocus();
    click('Scan pages');
    expect(pageList()).toHaveLength(0);
    click('Cancel scan');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByTestId('dropzone')).toBeInTheDocument();
  });

  it('asks before the page is left with unsaved pages', async () => {
    await openScanner();
    fireEvent.click(screen.getByRole('link', { name: 'Elsewhere' }));
    expect(await screen.findByText('other page')).toBeInTheDocument();
  });

  it.each(['pages', 'PDF'])('asks before the page is left with an unsaved %s', async (what) => {
    await openScanner('a.jpg');
    if (what === 'PDF') await makePdf();
    fireEvent.click(screen.getByRole('link', { name: 'Elsewhere' }));
    expect(
      screen.getByRole('alertdialog', { name: 'Leave without saving these pages?' }),
    ).toBeInTheDocument();
    click('Leave');
    expect(await screen.findByText('other page')).toBeInTheDocument();
  });

  it('asks before a scan is swapped for another file', async () => {
    await openScanner('a.jpg');
    await makePdf();
    click('Choose another file');
    click('Keep');
    expect(screen.getByText(/^Scan .*\.pdf$/)).toBeInTheDocument();
    click('Choose another file');
    click('Discard');
    expect(screen.getByTestId('dropzone')).toBeInTheDocument();
  });

  it('opens the document after a scan is uploaded, without asking', async () => {
    upload.mockResolvedValue({ id: 'd1' } as never);
    await openScanner('a.jpg');
    await makePdf();
    click('Upload');
    expect(await screen.findByText('detail page')).toBeInTheDocument();
    expect(upload.mock.calls[0]![0].name).toMatch(/^Scan .*\.pdf$/);
  });

  describe('next to a list of files', () => {
    async function openWithList() {
      await openScanner();
      click('Cancel scan');
      const files = ['x.pdf', 'y.pdf'].map((n) => new File([n], n));
      fireEvent.change(input('dropzone-file'), { target: { files } });
      click('Scan pages');
    }

    it('adds the scan to the list, and asks until it is uploaded', async () => {
      upload.mockResolvedValue({ id: 'd1' } as never);
      await openWithList();
      await addPhotos('a.jpg');
      await makePdf();
      expect(screen.getByRole('group', { name: /^Scan .*\.pdf$/ })).toBeInTheDocument();
      const elsewhere = screen.getByRole('link', { name: 'Elsewhere' });
      fireEvent.click(elsewhere);
      click('Stay');
      click('Upload 3 files');
      expect(await screen.findByText('3 of 3 uploaded')).toBeInTheDocument();
      fireEvent.click(elsewhere);
      expect(await screen.findByText('other page')).toBeInTheDocument();
    });

    it('does not upload the list while there are pages without a PDF', async () => {
      await openWithList();
      await addPhotos('a.jpg');
      click('Upload 2 files');
      expect(await screen.findByText(/Make the PDF first/)).toBeInTheDocument();
      expect(upload).not.toHaveBeenCalled();
    });
  });
});
