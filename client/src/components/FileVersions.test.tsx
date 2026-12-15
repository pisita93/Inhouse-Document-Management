import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { FileVersions } from './FileVersions.js';
import type { FileVersionDTO } from '../types.js';

const DOC = 'd1';

function version(versionNo: number, overrides: Partial<FileVersionDTO> = {}): FileVersionDTO {
  return {
    versionNo,
    originalName: `file-v${versionNo}.pdf`,
    mimeType: 'application/pdf',
    sizeBytes: 2048,
    uploadedAt: `2026-0${Math.min(versionNo, 9)}-01T10:00:00.000Z`,
    isCurrent: false,
    ...overrides,
  };
}

/** Newest first, the first one current — the shape GET /versions returns. */
function versions(count: number): FileVersionDTO[] {
  return Array.from({ length: count }, (_, i) => {
    const n = count - i;
    return version(n, { isCurrent: i === 0 });
  });
}

describe('FileVersions', () => {
  it('renders nothing for a single version', () => {
    const { container } = render(<FileVersions documentId={DOC} versions={versions(1)} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('lists versions newest first with a Current badge', () => {
    render(<FileVersions documentId={DOC} versions={versions(3)} />);
    expect(screen.getByRole('heading', { name: 'Versions' })).toBeInTheDocument();
    const rows = screen.getAllByRole('listitem');
    expect(rows.map((r) => within(r).getByText(/^v\d$/).textContent)).toEqual(['v3', 'v2', 'v1']);
    expect(within(rows[0]!).getByText('Current')).toBeInTheDocument();
    expect(within(rows[1]!).queryByText('Current')).toBeNull();
    expect(within(rows[1]!).getByText('file-v2.pdf')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('2.0 KB')).toBeInTheDocument();
    expect(within(rows[1]!).getByText(/1 Feb 2026/)).toBeInTheDocument();
  });

  it('download links have accessible names and the right URLs', () => {
    render(
      <FileVersions
        documentId={DOC}
        versions={[
          version(2, { isCurrent: true, originalName: 'invoice.pdf' }),
          version(1, { originalName: 'invoice.jpg', mimeType: 'image/jpeg' }),
        ]}
      />,
    );
    expect(screen.getByRole('link', { name: 'Download version 1 (invoice.jpg)' })).toHaveAttribute(
      'href',
      '/api/documents/d1/versions/1/file',
    );
    expect(screen.getByRole('link', { name: 'Download version 2 (invoice.pdf)' })).toHaveAttribute(
      'href',
      '/api/documents/d1/file',
    );
  });

  it('collapses after 5 versions', () => {
    render(<FileVersions documentId={DOC} versions={versions(7)} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(5);
    fireEvent.click(screen.getByRole('button', { name: 'Show all 7 versions' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(7);
    expect(screen.queryByRole('button', { name: /Show all/ })).toBeNull();
  });

  it('long names keep the full name in a tooltip', () => {
    const long = 'a-very-long-scanned-invoice-name-from-the-office-copier-2026.pdf';
    render(
      <FileVersions
        documentId={DOC}
        versions={[version(2, { isCurrent: true }), version(1, { originalName: long })]}
      />,
    );
    expect(screen.getByText(long)).toHaveAttribute('title', long);
  });
});
