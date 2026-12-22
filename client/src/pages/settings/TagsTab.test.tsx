import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { TagDTO } from '../../types.js';
import { TagsTab } from './TagsTab.js';
import { tagsApi } from '../../api.js';

vi.mock('../../api.js', () => ({
  tagsApi: {
    list: vi.fn(),
    rename: vi.fn(),
    remove: vi.fn(),
  },
}));

const mockApi = vi.mocked(tagsApi);

const FINANCE: TagDTO = {
  id: 't1',
  name: 'finance',
  createdAt: '2026-01-01',
  usageCount: 3,
};

describe('TagsTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockApi.list.mockResolvedValue({ items: [FINANCE] });
  });

  it('renders tags with their usage count', async () => {
    render(<TagsTab />);
    expect(await screen.findByText('finance')).toBeTruthy();
    expect(screen.getByText('3 documents')).toBeTruthy();
  });

  it('shows an empty state with no tags', async () => {
    mockApi.list.mockResolvedValue({ items: [] });
    render(<TagsTab />);
    expect(await screen.findByText('No tags yet')).toBeTruthy();
  });

  it('rename calls tagsApi.rename with the new name', async () => {
    mockApi.rename.mockResolvedValue({ ...FINANCE, name: 'fin' });
    render(<TagsTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'Rename finance' }));
    fireEvent.change(screen.getByLabelText('Tag name'), { target: { value: 'fin' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mockApi.rename).toHaveBeenCalledWith('t1', 'fin'));
  });

  it('delete confirms with the usage count, then calls remove', async () => {
    mockApi.remove.mockResolvedValue(undefined);
    render(<TagsTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete finance' }));
    const text = screen.getByRole('alertdialog').textContent;
    expect(text).toContain('3 documents, and from any in the recycle bin');
    fireEvent.click(screen.getByRole('button', { name: 'Delete tag' }));
    await waitFor(() => expect(mockApi.remove).toHaveBeenCalledWith('t1'));
  });

  it('shows a readable error when rename collides', async () => {
    mockApi.rename.mockRejectedValue({ code: 'NAME_TAKEN', message: 'x' });
    render(<TagsTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'Rename finance' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'A tag with this name already exists.',
    );
  });
});
