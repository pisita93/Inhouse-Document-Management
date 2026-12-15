import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Dropzone } from './Dropzone.js';

describe('Dropzone', () => {
  it('renders prompt text', () => {
    render(<Dropzone onFile={() => {}} />);
    expect(screen.getByText(/Drag & drop/i)).toBeTruthy();
  });

  it('lists audio/video extensions explicitly in accept so iOS does not grey them out', () => {
    const { container } = render(<Dropzone onFile={() => {}} />);
    const input = container.querySelector('input[type="file"]');
    const accept = input?.getAttribute('accept') ?? '';
    // iOS honors explicit extensions, not bare audio/*/video/* wildcards in the Files picker.
    for (const ext of ['.m4a', '.wav', '.mov', '.aac', '.flac']) {
      expect(accept).toContain(ext);
    }
  });

  it('is a keyboard-focusable button that opens the file picker', () => {
    const { container } = render(<Dropzone onFile={() => {}} />);
    const zone = screen.getByRole('button', { name: /Drag & drop/i });
    zone.focus();
    expect(document.activeElement).toBe(zone);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    let clicked = false;
    input.addEventListener('click', () => (clicked = true));
    fireEvent.click(zone);
    expect(clicked).toBe(true);
  });

  it('calls onFile when a file is picked from the input', () => {
    const onFile = vi.fn();
    const { container } = render(<Dropzone onFile={onFile} />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['x'], 'b.png', { type: 'image/png' });
    fireEvent.change(input, { target: { files: [file] } });
    expect(onFile).toHaveBeenCalledWith(file);
  });

  it('shows a drag-over state', () => {
    render(<Dropzone onFile={() => {}} />);
    const zone = screen.getByTestId('dropzone');
    fireEvent.dragOver(zone);
    expect(zone.className).toContain('is-dragging');
    fireEvent.dragLeave(zone);
    expect(zone.className).not.toContain('is-dragging');
  });

  it('calls onFile when a file is dropped', () => {
    const onFile = vi.fn();
    render(<Dropzone onFile={onFile} />);
    const file = new File(['x'], 'a.pdf', { type: 'application/pdf' });
    const zone = screen.getByTestId('dropzone');
    fireEvent.drop(zone, { dataTransfer: { files: [file] } });
    expect(onFile).toHaveBeenCalledWith(file);
  });

  it('accepts an audio file (.m4a)', () => {
    const onFile = vi.fn();
    render(<Dropzone onFile={onFile} />);
    const file = new File(['x'], 'memo.m4a', { type: 'audio/mp4' });
    fireEvent.drop(screen.getByTestId('dropzone'), { dataTransfer: { files: [file] } });
    expect(onFile).toHaveBeenCalledWith(file);
  });

  it('accepts a video file (.mp4)', () => {
    const onFile = vi.fn();
    render(<Dropzone onFile={onFile} />);
    const file = new File(['x'], 'clip.mp4', { type: 'video/mp4' });
    fireEvent.drop(screen.getByTestId('dropzone'), { dataTransfer: { files: [file] } });
    expect(onFile).toHaveBeenCalledWith(file);
  });

  it('rejects files with disallowed extensions', () => {
    const onFile = vi.fn();
    render(<Dropzone onFile={onFile} />);
    const file = new File(['x'], 'a.exe', { type: 'application/x-msdownload' });
    fireEvent.drop(screen.getByTestId('dropzone'), { dataTransfer: { files: [file] } });
    expect(onFile).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toMatch(/Unsupported file type/i);
  });
});
