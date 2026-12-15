import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { DocumentTypeDTO } from '../../types.js';
import { DocumentTypesTab, suggestTypeId } from './DocumentTypesTab.js';
import { documentTypesApi } from '../../api.js';

vi.mock('../../api.js', () => ({
  documentTypesApi: {
    list: vi.fn(),
    create: vi.fn(),
    patch: vi.fn(),
  },
}));

const mockApi = vi.mocked(documentTypesApi);

const INVOICE: DocumentTypeDTO = {
  id: 'invoice',
  label: 'Invoice',
  requiresFinancial: true,
  sortOrder: 0,
  disabledAt: null,
  createdAt: '2026-01-01',
};

describe('DocumentTypesTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockApi.list.mockResolvedValue({ items: [INVOICE] });
  });

  it('renders rows from documentTypesApi.list including disabled', async () => {
    render(<DocumentTypesTab />);
    expect(await screen.findByText('Invoice')).toBeTruthy();
    expect(screen.getByText('invoice')).toBeTruthy();
    expect(mockApi.list).toHaveBeenCalledWith(true);
  });

  it('shows requires-financial as a read-only value with an explanation', async () => {
    render(<DocumentTypesTab />);
    await screen.findByText('Invoice');
    expect(screen.getByText('Yes')).toBeTruthy();
    expect(screen.getByText(/can't be changed/)).toBeTruthy();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('New type suggests an id from the label and sends the checkbox value', async () => {
    mockApi.list.mockResolvedValue({ items: [] });
    mockApi.create.mockResolvedValue(INVOICE);
    render(<DocumentTypesTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'New type' }));
    fireEvent.change(screen.getByLabelText('Label'), { target: { value: 'Tax Form' } });
    expect((screen.getByLabelText(/^ID/) as HTMLInputElement).value).toBe('tax_form');
    const cb = screen.getByRole('checkbox', { name: /Requires financial details/ });
    fireEvent.click(cb);
    fireEvent.click(screen.getByRole('button', { name: 'Create type' }));
    await waitFor(() =>
      expect(mockApi.create).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'tax_form', label: 'Tax Form', requiresFinancial: true }),
      ),
    );
  });

  it('defaults a new type to sort after the existing ones', async () => {
    mockApi.list.mockResolvedValue({ items: [{ ...INVOICE, sortOrder: 99 }] });
    render(<DocumentTypesTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'New type' }));
    expect((screen.getByLabelText('Sort order') as HTMLInputElement).value).toBe('109');
  });

  it('keeps a manually edited id', async () => {
    mockApi.list.mockResolvedValue({ items: [] });
    render(<DocumentTypesTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'New type' }));
    fireEvent.change(screen.getByLabelText(/^ID/), { target: { value: 'custom' } });
    fireEvent.change(screen.getByLabelText('Label'), { target: { value: 'Something' } });
    expect((screen.getByLabelText(/^ID/) as HTMLInputElement).value).toBe('custom');
  });

  it('rename calls patch with the new label', async () => {
    mockApi.patch.mockResolvedValue({ ...INVOICE, label: 'Bill' });
    render(<DocumentTypesTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'Rename Invoice' }));
    fireEvent.change(screen.getByLabelText('Type label'), { target: { value: 'Bill' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mockApi.patch).toHaveBeenCalledWith('invoice', { label: 'Bill' }));
  });

  it('disable calls patch with a non-null disabledAt for an active row', async () => {
    mockApi.patch.mockResolvedValue({ ...INVOICE, disabledAt: '2026-05-26T00:00:00.000Z' });
    render(<DocumentTypesTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'Disable Invoice' }));
    await waitFor(() => expect(mockApi.patch).toHaveBeenCalled());
    const [id, patch] = mockApi.patch.mock.calls[0]!;
    expect(id).toBe('invoice');
    expect(patch.disabledAt).toEqual(expect.any(String));
  });

  it('explains a duplicate id in words', async () => {
    mockApi.list.mockResolvedValue({ items: [] });
    mockApi.create.mockRejectedValue({ code: 'NAME_TAKEN', message: 'type id already exists' });
    render(<DocumentTypesTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'New type' }));
    fireEvent.change(screen.getByLabelText('Label'), { target: { value: 'Invoice' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create type' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'A document type with this ID already exists.',
    );
  });
});

describe('suggestTypeId', () => {
  it('slugifies labels to the server id rule', () => {
    expect(suggestTypeId('Tax Form (2026)')).toBe('tax_form_2026');
    expect(suggestTypeId('  2026 Receipts ')).toBe('receipts');
    expect(suggestTypeId('ใบเสร็จ')).toBe('');
    expect(suggestTypeId('a'.repeat(60))).toHaveLength(40);
  });
});

describe('nextSortOrder', () => {
  it('starts at 10 and steps past the current maximum', async () => {
    const { nextSortOrder } = await import('./common.js');
    expect(nextSortOrder([])).toBe(10);
    expect(nextSortOrder([{ sortOrder: 40 }, { sortOrder: 99 }])).toBe(109);
  });
});
