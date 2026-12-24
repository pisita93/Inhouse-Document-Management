import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { categoriesApi } from '../api.js';
import type { CategoryDTO } from '../types.js';
import { useNavCategories } from './useNavCategories.js';

const category = (id: string, name: string) => ({ id, name }) as CategoryDTO;

function renderNav() {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter>{children}</MemoryRouter>
  );
  return renderHook(() => ({ categories: useNavCategories(), navigate: useNavigate() }), {
    wrapper,
  });
}

const names = (items: CategoryDTO[]) => items.map((c) => c.name);

describe('useNavCategories', () => {
  afterEach(() => vi.restoreAllMocks());

  it('loads the enabled categories, and again when the path changes', async () => {
    const list = vi
      .spyOn(categoriesApi, 'list')
      .mockResolvedValueOnce({ items: [category('c1', 'Finance')] })
      .mockResolvedValue({ items: [category('c1', 'Finance'), category('c2', 'Legal')] });
    const { result } = renderNav();
    await waitFor(() => expect(names(result.current.categories)).toEqual(['Finance']));
    expect(list).toHaveBeenCalledWith();

    act(() => result.current.navigate('/settings'));
    await waitFor(() => expect(names(result.current.categories)).toEqual(['Finance', 'Legal']));

    act(() => result.current.navigate('/settings?x=1'));
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('is empty when loading fails', async () => {
    const list = vi.spyOn(categoriesApi, 'list').mockRejectedValue(new Error('offline'));
    const { result } = renderNav();
    await waitFor(() => expect(list).toHaveBeenCalled());
    await act(async () => {});
    expect(result.current.categories).toEqual([]);
  });

  it('ignores an answer that comes after a newer one', async () => {
    let answerFirst!: (value: { items: CategoryDTO[] }) => void;
    vi.spyOn(categoriesApi, 'list')
      .mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)))
      .mockResolvedValue({ items: [category('c2', 'New')] });
    const { result } = renderNav();
    act(() => result.current.navigate('/settings'));
    await waitFor(() => expect(names(result.current.categories)).toEqual(['New']));
    await act(async () => answerFirst({ items: [category('c1', 'Old')] }));
    expect(names(result.current.categories)).toEqual(['New']);
  });
});
