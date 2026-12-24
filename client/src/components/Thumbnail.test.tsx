import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { OFFICE_MIME } from '@shared/fileTypes.js';
import { Thumbnail } from './Thumbnail.js';

describe('Thumbnail', () => {
  it('renders an <img> at the inline endpoint for image types', () => {
    render(<Thumbnail id="abc" mimeType="image/png" originalName="pic.png" />);
    const img = screen.getByAltText('pic.png');
    expect(img.tagName).toBe('IMG');
    expect(img.getAttribute('src')).toContain('/api/documents/abc/file');
  });

  it.each([
    ['application/pdf', 'PDF', 'PDF document'],
    [OFFICE_MIME.xlsx, 'XLS', 'Excel workbook'],
    [OFFICE_MIME.doc, 'DOC', 'Word document'],
    [OFFICE_MIME.pptx, 'PPT', 'PowerPoint presentation'],
    ['text/plain', 'TXT', 'Text file'],
    ['image/tiff', 'IMG', 'Image'],
    ['audio/mpeg', 'AUD', 'Audio file'],
    ['video/mp4', 'VID', 'Video file'],
    ['application/zip', 'FILE', 'File'],
  ])('shows %s as %s and reads it out as %s', (mimeType, letters, name) => {
    render(<Thumbnail id="abc" mimeType={mimeType} originalName="d" />);
    expect(screen.getByRole('img', { name }).textContent).toBe(letters);
  });
});
