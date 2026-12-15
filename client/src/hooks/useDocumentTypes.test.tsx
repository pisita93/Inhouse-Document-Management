import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { useDocumentTypes, humanizeTypeId } from './useDocumentTypes.js';
import { documentTypesApi } from '../api.js';

vi.mock('../api.js', () => ({ documentTypesApi: { list: vi.fn() } }));
const mockApi = vi.mocked(documentTypesApi);

const base = { requiresFinancial: false, sortOrder: 0, createdAt: '2026-01-01' };

describe('useDocumentTypes', () => {
  beforeEach(() => vi.clearAllMocks());

  it('loads every type, exposes active ones and resolves labels', async () => {
    mockApi.list.mockResolvedValue({
      items: [
        { ...base, id: 'invoice', label: 'Invoice', disabledAt: null },
        { ...base, id: 'old_type', label: 'Old type', disabledAt: '2026-02-01' },
      ],
    });
    const { result } = renderHook(() => useDocumentTypes());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(mockApi.list).toHaveBeenCalledWith(true);
    expect(result.current.all).toHaveLength(2);
    expect(result.current.active.map((t) => t.id)).toEqual(['invoice']);
    expect(result.current.labelFor('old_type')).toBe('Old type');
    expect(result.current.labelFor('tax_form')).toBe('Tax form');
  });

  it('surfaces a load error', async () => {
    mockApi.list.mockRejectedValue({ code: 'X', message: 'down' });
    const { result } = renderHook(() => useDocumentTypes());
    await waitFor(() => expect(result.current.error).toBe('down'));
  });
});

describe('humanizeTypeId', () => {
  it('turns snake_case into a sentence-case label', () => {
    expect(humanizeTypeId('meeting_minutes')).toBe('Meeting minutes');
  });
});
