import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { CategoryDTO, DocumentDTO } from '../../types.js';
import { BrowsePage } from '../BrowsePage.js';
import {
  api,
  bulkApi,
  categoriesApi,
  documentTypesApi,
  maintenanceApi,
  tagsApi,
} from '../../api.js';
import { SignedIn } from '../../test/renderSignedIn.js';

vi.mock('../../api.js', () => ({
  api: { list: vi.fn(), fileUrl: (id: string) => `/api/documents/${id}/file` },
  bulkApi: { change: vi.fn(), zipUrl: (ids: string[]) => `/zip?ids=${ids.join(',')}` },
  categoriesApi: { list: vi.fn() },
  tagsApi: { list: vi.fn() },
  documentTypesApi: { list: vi.fn() },
  maintenanceApi: { backupStatus: vi.fn() },
}));

const list = vi.mocked(api.list);
const change = vi.mocked(bulkApi.change);
const CAT_ID = '11111111-1111-4111-8111-111111111111';

const doc = (n: number, documentName = `Doc ${n}`): DocumentDTO => ({
  id: `d${n}`,
  documentName,
  type: 'contract',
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
});
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => doc(from + i));

let stored: DocumentDTO[];

beforeEach(() => {
  vi.clearAllMocks();
  stored = range(1, 3);
  list.mockImplementation(async ({ page = 1, pageSize = 20 }) => ({
    items: stored.slice((page - 1) * pageSize, page * pageSize),
    total: stored.length,
    page,
    pageSize,
  }));
  vi.mocked(categoriesApi.list).mockResolvedValue({
    items: [
      {
        id: CAT_ID,
        name: 'Finance',
        sortOrder: 0,
        disabledAt: null,
        createdAt: '',
        isRestricted: false,
      },
    ],
  });
  vi.mocked(tagsApi.list).mockResolvedValue({ items: [] });
  vi.mocked(documentTypesApi.list).mockResolvedValue({ items: [] });
  vi.mocked(maintenanceApi.backupStatus).mockRejectedValue(new Error('not needed'));
});

async function open(url = '/') {
  render(
    <MemoryRouter initialEntries={[url]}>
      <SignedIn>
        <Routes>
          <Route path="/" element={<BrowsePage />} />
          <Route path="/documents/:id" element={<p>detail page</p>} />
        </Routes>
      </SignedIn>
    </MemoryRouter>,
  );
  await screen.findByRole('table');
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2)); // again once the tags are known
  list.mockClear();
}
const box = (name: string) => screen.getByRole<HTMLInputElement>('checkbox', { name });
const pageBox = () => box('Select all on this page');
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const bar = () => screen.queryByRole('region', { name: 'Selected documents' });
const dialog = () => within(screen.getByRole('alertdialog'));
async function select(...names: string[]) {
  for (const n of names) fireEvent.click(box(`Select ${n}`));
}

describe('selecting documents', () => {
  it('shows the bar only with a selection, and does not open the document', async () => {
    await open();
    expect(bar()).toBeNull();
    await select('Doc 1');
    expect(screen.queryByText('detail page')).toBeNull();
    expect(within(bar()!).getByText('1 selected')).toBeTruthy();
    fireEvent.click(box('Select Doc 1').closest('td')!);
    expect(screen.queryByText('detail page')).toBeNull();
    click('Clear');
    expect(bar()).toBeNull();
    expect(box('Select Doc 1').checked).toBe(false);
  });

  it('selects the page, and shows when only some are selected', async () => {
    await open();
    await select('Doc 2');
    expect(pageBox().indeterminate).toBe(true);
    expect(pageBox().checked).toBe(false);
    fireEvent.click(pageBox());
    expect(pageBox().checked).toBe(true);
    expect(pageBox().indeterminate).toBe(false);
    expect(screen.getByText('3 selected')).toBeTruthy();
    fireEvent.click(pageBox());
    expect(bar()).toBeNull();
  });

  it('keeps the selection on the next page, and drops it when a filter changes', async () => {
    stored = range(1, 25);
    await open();
    await select('Doc 1');
    click('Next page');
    await screen.findByRole('checkbox', { name: 'Select Doc 21' });
    expect(pageBox().indeterminate).toBe(false);
    await select('Doc 21');
    expect(screen.getByText('2 selected')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Download ZIP' }).getAttribute('href')).toBe(
      '/zip?ids=d1,d21',
    );
    fireEvent.change(screen.getAllByLabelText('Category')[0]!, { target: { value: CAT_ID } });
    await waitFor(() => expect(bar()).toBeNull());
  });

  it('allows 100 at most', async () => {
    stored = range(1, 120);
    await open();
    for (let page = 1; page <= 5; page += 1) {
      fireEvent.click(pageBox());
      click('Next page');
      await screen.findByRole('checkbox', { name: `Select Doc ${page * 20 + 1}` });
    }
    expect(screen.getByText('100 selected')).toBeTruthy();
    expect(screen.getByText('You can select up to 100 documents.')).toBeTruthy();
    expect(box('Select Doc 101').disabled).toBe(true);
    expect(pageBox().disabled).toBe(true);
    click('Previous page');
    await screen.findByRole('checkbox', { name: 'Select Doc 81' });
    await select('Doc 81');
    expect(screen.getByText('99 selected')).toBeTruthy();
    expect(screen.queryByText('You can select up to 100 documents.')).toBeNull();
  });
});

describe('changing the selected documents', () => {
  it('sets a category', async () => {
    change.mockResolvedValue({ done: 2, skipped: [] });
    await open();
    await select('Doc 1', 'Doc 2');
    click('Set category');
    const field = dialog().getByLabelText('Category');
    fireEvent.click(dialog().getByRole('button', { name: 'Set category' }));
    expect(dialog().getByText('Choose a category.')).toBeTruthy();
    expect(change).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: CAT_ID } });
    fireEvent.click(dialog().getByRole('button', { name: 'Set category' }));
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe('2 documents changed.'),
    );
    expect(change).toHaveBeenCalledWith(['d1', 'd2'], { kind: 'category', categoryId: CAT_ID });
    expect(list).toHaveBeenCalledTimes(1);
    expect(bar()).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('status'));
  });

  describe('from a restricted category', () => {
    const WARNING =
      'Everyone will be able to see the documents that are restricted now, with their history and old versions.';
    const PAYROLL = { id: 'pay', name: 'Payroll', isRestricted: true };

    async function ask(...names: string[]) {
      stored = [{ ...doc(1), category: PAYROLL }, doc(2)];
      vi.mocked(categoriesApi.list).mockResolvedValue({
        items: [{ id: CAT_ID, name: 'Finance', isRestricted: false }, PAYROLL] as CategoryDTO[],
      });
      await open();
      await select(...names);
      click('Set category');
      return dialog().getByLabelText<HTMLSelectElement>('Category');
    }

    it('says so when a document would become visible to everyone', async () => {
      const field = await ask('Doc 1', 'Doc 2');
      expect([...field.options].map((o) => o.text)).toEqual([
        'Choose…',
        'Finance',
        'Payroll (restricted)',
        'No category',
      ]);
      expect(dialog().queryByText(WARNING)).toBeNull();
      for (const [value, isShown] of [
        [CAT_ID, true],
        ['pay', false],
        ['none', true],
      ] as const) {
        fireEvent.change(field, { target: { value } });
        expect(dialog().queryByText(WARNING) !== null, value).toBe(isShown);
      }
      expect(field.getAttribute('aria-describedby')).toBe(dialog().getByText(WARNING).id);
    });

    it('says nothing when none of them is restricted', async () => {
      const field = await ask('Doc 2');
      fireEvent.change(field, { target: { value: CAT_ID } });
      expect(dialog().queryByText(WARNING)).toBeNull();
    });
  });

  it('can take the category away', async () => {
    change.mockResolvedValue({ done: 1, skipped: [] });
    await open();
    await select('Doc 1');
    click('Set category');
    const field = dialog().getByLabelText<HTMLSelectElement>('Category');
    const none = [...field.options].find((o) => o.text === 'No category')!;
    fireEvent.change(field, { target: { value: none.value } });
    fireEvent.click(dialog().getByRole('button', { name: 'Set category' }));
    await waitFor(() =>
      expect(change).toHaveBeenCalledWith(['d1'], { kind: 'category', categoryId: null }),
    );
  });

  it('adds tags, says what was skipped, and keeps that selected', async () => {
    change.mockResolvedValue({
      done: 1,
      skipped: [
        { id: 'd2', reason: 'TOO_MANY_TAGS' },
        { id: 'd3', reason: 'GONE' },
      ],
    });
    await open();
    await select('Doc 1', 'Doc 2', 'Doc 3');
    click('Add tags');
    fireEvent.click(dialog().getByRole('button', { name: 'Add tags' }));
    expect(dialog().getByText('Add at least one tag.')).toBeTruthy();
    const input = dialog().getByLabelText('Tags');
    fireEvent.change(input, { target: { value: 'Paid' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.click(dialog().getByRole('button', { name: 'Add tags' }));
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe(
        '1 document changed, 2 skipped: Doc 3 was deleted by someone else. ' +
          'Doc 2 would have more than 20 tags.',
      ),
    );
    expect(change).toHaveBeenCalledWith(['d1', 'd2', 'd3'], {
      kind: 'addTags',
      tagNames: ['paid'],
    });
    expect(tagsApi.list).toHaveBeenCalledWith(); // a new tag can be used as a filter at once
    expect(screen.getByText('1 selected')).toBeTruthy();
    expect(box('Select Doc 2').checked).toBe(true);
  });

  it('takes a tag that was typed without pressing Enter', async () => {
    change.mockResolvedValue({ done: 1, skipped: [] });
    await open();
    await select('Doc 1');
    click('Add tags');
    const input = dialog().getByLabelText('Tags');
    fireEvent.change(input, { target: { value: 'Paid' } });
    fireEvent.blur(input);
    fireEvent.click(dialog().getByRole('button', { name: 'Add tags' }));
    await waitFor(() =>
      expect(change).toHaveBeenCalledWith(['d1'], { kind: 'addTags', tagNames: ['paid'] }),
    );
  });

  it('asks before deleting, and shows the page before when this one is empty', async () => {
    stored = range(1, 21);
    change.mockImplementation(async (ids) => {
      stored = stored.filter((d) => !ids.includes(d.id));
      return { done: ids.length, skipped: [] };
    });
    await open('/?page=2');
    await select('Doc 21');
    click('Delete');
    expect(
      screen.getByRole('alertdialog', { name: 'Move 1 document to the recycle bin?' }),
    ).toBeTruthy();
    fireEvent.click(dialog().getByRole('button', { name: 'Delete' }));
    expect(await screen.findByRole('checkbox', { name: 'Select Doc 1' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('1 document moved to the recycle bin.');
  });

  it('keeps the selection when it fails', async () => {
    change.mockRejectedValue({ code: 'NETWORK', message: 'x' });
    await open();
    await select('Doc 1', 'Doc 2');
    click('Delete');
    expect(screen.getByRole('alertdialog', { name: 'Move 2 documents to the recycle bin?' }));
    fireEvent.click(dialog().getByRole('button', { name: 'Delete' }));
    expect((await dialog().findByRole('alert')).textContent).toMatch(/Could not reach the server/);
    fireEvent.click(dialog().getByRole('button', { name: 'Cancel' }));
    expect(screen.getByText('2 selected')).toBeTruthy();
    expect(list).not.toHaveBeenCalled();
  });
});
