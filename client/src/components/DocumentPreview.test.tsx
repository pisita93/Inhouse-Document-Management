import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { DocumentPreview } from './DocumentPreview.js';
import type { DocumentDTO } from '../types.js';

const baseDoc: DocumentDTO = {
  id: 'doc-1',
  documentName: 'Sample',
  type: 'invoice',
  documentDate: '2026-05-21',
  invoiceDate: null,
  amount: null,
  currency: null,
  filename: 'sample.pdf',
  originalName: 'sample.pdf',
  mimeType: 'application/pdf',
  sizeBytes: 1024,
  createdAt: '2026-05-21T00:00:00.000Z',
  category: null,
  tags: [],
};

describe('DocumentPreview', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('renders an <img> for image MIME types pointing at the inline endpoint', () => {
    render(
      <DocumentPreview doc={{ ...baseDoc, mimeType: 'image/png', originalName: 'pic.png' }} />,
    );
    const img = screen.getByRole('img');
    expect(img.getAttribute('src')).toBe('/api/documents/doc-1/file?inline=1');
    expect(img.getAttribute('alt')).toBe('pic.png');
  });

  it('renders an <iframe> for application/pdf pointing at the inline endpoint', () => {
    render(<DocumentPreview doc={baseDoc} />);
    const frame = screen.getByTitle('sample.pdf');
    expect(frame.getAttribute('src')).toBe('/api/documents/doc-1/file?inline=1');
  });

  it.each([true, undefined])('has "Open PDF" and the PDF when the viewer is %s', (isEnabled) => {
    vi.stubGlobal('navigator', { pdfViewerEnabled: isEnabled });
    const { container } = render(<DocumentPreview doc={baseDoc} cacheKey={2} />);
    const link = screen.getByRole('link', { name: 'Open PDF' });
    expect(link.getAttribute('href')).toBe('/api/documents/doc-1/file?inline=1&v=2');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(container.querySelector('iframe')).toBeTruthy();
  });

  it('has only "Open PDF" when the browser cannot show a PDF in a page', () => {
    vi.stubGlobal('navigator', { pdfViewerEnabled: false });
    const { container } = render(<DocumentPreview doc={baseDoc} />);
    expect(screen.getAllByRole('link', { name: 'Open PDF' })).toHaveLength(1);
    expect(container.querySelector('iframe')).toBeNull();
  });

  it('has no "Open PDF" for an image', () => {
    render(<DocumentPreview doc={{ ...baseDoc, mimeType: 'image/png' }} />);
    expect(screen.queryByRole('link', { name: 'Open PDF' })).toBeNull();
  });

  it('renders a download fallback for unsupported MIME types', () => {
    render(
      <DocumentPreview
        doc={{
          ...baseDoc,
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          originalName: 'memo.docx',
        }}
      />,
    );
    expect(screen.getByText('No preview for this file type')).toBeTruthy();
    expect(screen.getByText(/^Word document · open it in another app/)).toBeTruthy();
    expect(screen.getByRole('link', { name: /Download memo.docx/ }).getAttribute('href')).toBe(
      '/api/documents/doc-1/file',
    );
  });

  it('does NOT inline image/svg+xml (script-execution risk) — offers download only', () => {
    const { container } = render(
      <DocumentPreview doc={{ ...baseDoc, mimeType: 'image/svg+xml', originalName: 'icon.svg' }} />,
    );
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('No preview for this file type')).toBeTruthy();
  });

  it('appends a cache key to the inline URL', () => {
    render(<DocumentPreview doc={baseDoc} cacheKey={3} />);
    expect(screen.getByTitle('sample.pdf').getAttribute('src')).toBe(
      '/api/documents/doc-1/file?inline=1&v=3',
    );
  });

  it('falls back to a default iframe title when originalName is empty', () => {
    render(<DocumentPreview doc={{ ...baseDoc, originalName: '' }} />);
    expect(screen.getByTitle('PDF preview')).toBeTruthy();
  });

  it('renders an <audio> player for playable audio MIME types', () => {
    const { container } = render(
      <DocumentPreview doc={{ ...baseDoc, mimeType: 'audio/mpeg', originalName: 'memo.mp3' }} />,
    );
    const audio = container.querySelector('audio');
    expect(audio).not.toBeNull();
    expect(audio!.getAttribute('src')).toBe('/api/documents/doc-1/file?inline=1');
  });

  it('renders a <video> player for playable video MIME types', () => {
    const { container } = render(
      <DocumentPreview doc={{ ...baseDoc, mimeType: 'video/mp4', originalName: 'clip.mp4' }} />,
    );
    const video = container.querySelector('video');
    expect(video).not.toBeNull();
    expect(video!.getAttribute('src')).toBe('/api/documents/doc-1/file?inline=1');
  });

  it('renders a download fallback (no media element) for non-playable media types', () => {
    const { container } = render(
      <DocumentPreview doc={{ ...baseDoc, mimeType: 'video/x-matroska', originalName: 'v.mkv' }} />,
    );
    expect(container.querySelector('audio')).toBeNull();
    expect(container.querySelector('video')).toBeNull();
    const link = container.querySelector('a');
    expect(link).not.toBeNull();
    expect(link!.getAttribute('href')).toBe('/api/documents/doc-1/file');
  });
});
