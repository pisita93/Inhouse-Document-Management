import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useDocumentTitle } from './useDocumentTitle.js';

describe('useDocumentTitle', () => {
  it('prefixes the page name', () => {
    renderHook(() => useDocumentTitle('Q3 invoice'));
    expect(document.title).toBe('Q3 invoice · Inhouse DMS');
  });

  it('uses the app name alone when no page is given', () => {
    renderHook(() => useDocumentTitle(null));
    expect(document.title).toBe('Inhouse DMS');
  });
});
