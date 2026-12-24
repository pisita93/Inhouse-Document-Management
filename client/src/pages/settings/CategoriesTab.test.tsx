import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { CategoryDTO } from '../../types.js';
import { CategoriesTab } from './CategoriesTab.js';
import { categoriesApi } from '../../api.js';

vi.mock('../../api.js', () => ({
  categoriesApi: {
    list: vi.fn(),
    create: vi.fn(),
    patch: vi.fn(),
    remove: vi.fn(),
  },
  usersApi: { list: vi.fn(() => Promise.resolve([])) },
}));

const mockApi = vi.mocked(categoriesApi);

const FINANCE: CategoryDTO = {
  id: 'c1',
  name: 'Finance',
  sortOrder: 0,
  disabledAt: null,
  createdAt: '2026-01-01',
  isRestricted: false,
};

describe('CategoriesTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockApi.list.mockResolvedValue({ items: [FINANCE] });
  });

  it('renders categories from list including disabled, with a status', async () => {
    render(<CategoriesTab />);
    expect(await screen.findByText('Finance')).toBeTruthy();
    expect(screen.getByText('Active')).toBeTruthy();
    expect(mockApi.list).toHaveBeenCalledWith(true);
  });

  it('shows an empty state when there are no categories', async () => {
    mockApi.list.mockResolvedValue({ items: [] });
    render(<CategoriesTab />);
    expect(await screen.findByText('No categories yet')).toBeTruthy();
  });

  it('New category creates a category from an inline row', async () => {
    mockApi.list.mockResolvedValue({ items: [] });
    mockApi.create.mockResolvedValue(FINANCE);
    render(<CategoriesTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'New category' }));
    fireEvent.change(screen.getByLabelText('Category name'), { target: { value: ' Finance ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() =>
      expect(mockApi.create).toHaveBeenCalledWith(expect.objectContaining({ name: 'Finance' })),
    );
  });

  it('rename uses an action named after the category and calls patch', async () => {
    mockApi.patch.mockResolvedValue({ ...FINANCE, name: 'Ops' });
    render(<CategoriesTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Finance' }));
    fireEvent.change(screen.getByLabelText('Category name'), { target: { value: 'Ops' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(mockApi.patch).toHaveBeenCalledWith('c1', expect.objectContaining({ name: 'Ops' })),
    );
  });

  it('disable calls patch with a non-null disabledAt for an active row', async () => {
    mockApi.patch.mockResolvedValue({ ...FINANCE, disabledAt: '2026-05-26T00:00:00.000Z' });
    render(<CategoriesTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'Disable Finance' }));
    await waitFor(() => expect(mockApi.patch).toHaveBeenCalled());
    const [id, patch] = mockApi.patch.mock.calls[0]!;
    expect(id).toBe('c1');
    expect(patch.disabledAt).toEqual(expect.any(String));
  });

  it('delete asks for confirmation in a dialog, then calls remove', async () => {
    mockApi.remove.mockResolvedValue(undefined);
    render(<CategoriesTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Finance' }));
    expect(screen.getByRole('alertdialog', { name: 'Delete category “Finance”?' })).toBeTruthy();
    expect(mockApi.remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete category' }));
    await waitFor(() => expect(mockApi.remove).toHaveBeenCalledWith('c1'));
  });

  it('marks a restricted category, and changes who can see it', async () => {
    const restricted = { ...FINANCE, isRestricted: true, memberIds: [], documentCount: 0 };
    const open = { items: [{ ...FINANCE, memberIds: [], documentCount: 0 }] };
    mockApi.list
      .mockResolvedValueOnce(open)
      .mockResolvedValueOnce(open)
      .mockResolvedValue({ items: [restricted] });
    mockApi.patch.mockResolvedValue(restricted);
    render(<CategoriesTab />);
    const button = await screen.findByRole('button', { name: 'Who can see Finance' });
    expect(screen.queryByRole('img', { name: 'Restricted' })).toBeNull();
    fireEvent.click(button);
    fireEvent.click(await screen.findByRole('radio', { name: 'Only these people' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('img', { name: 'Restricted' })).toBeTruthy();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(mockApi.patch).toHaveBeenCalledWith('c1', { isRestricted: true, memberIds: [] });
  });

  it('asks with the documents that are there now, not when the page was opened', async () => {
    const restricted = { ...FINANCE, isRestricted: true, memberIds: [] };
    mockApi.list
      .mockResolvedValueOnce({ items: [{ ...restricted, documentCount: 0 }] })
      .mockResolvedValue({ items: [{ ...restricted, documentCount: 3 }] });
    render(<CategoriesTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'Who can see Finance' }));
    fireEvent.click(await screen.findByRole('radio', { name: 'Everyone' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('alertdialog', { name: 'Show 3 documents to everyone?' })).toBeTruthy();
    expect(mockApi.patch).not.toHaveBeenCalled();
  });

  it('says so when the category is gone', async () => {
    mockApi.list.mockResolvedValueOnce({ items: [FINANCE] }).mockResolvedValue({ items: [] });
    render(<CategoriesTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'Who can see Finance' }));
    expect((await screen.findByRole('alert')).textContent).toContain('no longer exists');
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('says what to do before a restricted category can be deleted', async () => {
    mockApi.remove.mockRejectedValue({ code: 'CATEGORY_IN_USE', message: 'x' });
    render(<CategoriesTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Finance' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete category' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Move its documents to another category first, also those in the recycle bin.',
    );
  });

  it('explains a duplicate name in words, not an error code', async () => {
    mockApi.list.mockResolvedValue({ items: [] });
    mockApi.create.mockRejectedValue({ code: 'NAME_TAKEN', message: 'category already exists' });
    render(<CategoriesTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'New category' }));
    fireEvent.change(screen.getByLabelText('Category name'), { target: { value: 'Finance' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('A category with this name already exists.');
  });
});
