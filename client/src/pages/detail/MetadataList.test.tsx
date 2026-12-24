import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { DocumentDTO } from '../../types.js';
import { MetadataList } from './MetadataList.js';

const DOC: DocumentDTO = {
  id: 'd1',
  documentName: 'Lease',
  type: 'contract',
  category: null,
  tags: [],
  documentDate: '2026-05-01',
  invoiceDate: null,
  amount: null,
  currency: null,
  filename: 'f.pdf',
  originalName: 'lease.pdf',
  mimeType: 'application/pdf',
  sizeBytes: 1,
  createdAt: '2026-05-01T00:00:00.000Z',
};

function terms(patch: Partial<DocumentDTO> = {}): string[] {
  render(<MetadataList doc={{ ...DOC, ...patch }} typeLabel="Contract" />);
  return screen.getAllByRole('term').map((el) => el.textContent!);
}

describe('MetadataList', () => {
  it('starts with the amount and the invoice date', () => {
    const all = terms({ amount: 4850000, currency: 'THB', invoiceDate: '2026-12-18' });
    expect(all.slice(0, 3)).toEqual(['Amount', 'Invoice date', 'Type']);
    expect(new Set(all).size).toBe(all.length);
    expect(screen.getByText('48,500.00 THB')).toBeTruthy();
    expect(screen.getByText('18 Dec 2026')).toBeTruthy();
  });

  it('starts with the one of the two that there is', () => {
    expect(terms({ invoiceDate: '2026-12-18' }).slice(0, 2)).toEqual(['Invoice date', 'Type']);
  });

  it('starts with the type without them', () => {
    expect(terms()).toEqual(['Type', 'Category', 'Tags', 'File', 'Uploaded']);
  });

  it('shows that the category is restricted', () => {
    terms({ category: { id: 'c1', name: 'Payroll', isRestricted: true } });
    expect(screen.getByText('Payroll')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Restricted' })).toBeTruthy();
  });

  it('has the document date only when it is not the day of the upload', () => {
    expect(terms({ documentDate: '2026-04-20' })).toContain('Document date');
    expect(screen.getByText('20 Apr 2026')).toBeTruthy();
  });
});
