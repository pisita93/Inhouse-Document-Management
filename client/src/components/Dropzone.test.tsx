import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Dropzone } from './Dropzone.js';

describe('Dropzone', () => {
  it('renders prompt text', () => {
    render(<Dropzone onFiles={() => {}} />);
    expect(screen.getByText(/Drag & drop/i)).toBeTruthy();
    expect(screen.getByRole('button')).toHaveAccessibleDescription(
      /^PDF, Word, Excel, PowerPoint, images/,
    );
  });

  it('lists audio/video extensions explicitly in accept so iOS does not grey them out', () => {
    const { container } = render(<Dropzone onFiles={() => {}} />);
    const input = container.querySelector('input[type="file"]');
    const accept = input?.getAttribute('accept') ?? '';
    // iOS honors explicit extensions, not bare audio/*/video/* wildcards in the Files picker.
    for (const ext of ['.m4a', '.wav', '.mov', '.aac', '.flac']) {
      expect(accept).toContain(ext);
    }
  });

  it('is a keyboard-focusable button that opens the file picker', () => {
    const { container } = render(<Dropzone onFiles={() => {}} />);
    const zone = screen.getByRole('button', { name: /Drag & drop/i });
    zone.focus();
    expect(document.activeElement).toBe(zone);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    let clicked = false;
    input.addEventListener('click', () => (clicked = true));
    fireEvent.click(zone);
    expect(clicked).toBe(true);
  });

  it('calls onFiles when a file is picked from the input', () => {
    const onFiles = vi.fn();
    const { container } = render(<Dropzone onFiles={onFiles} />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['x'], 'b.png', { type: 'image/png' });
    fireEvent.change(input, { target: { files: [file] } });
    expect(onFiles).toHaveBeenCalledWith([file], null);
  });

  it('shows a drag-over state', () => {
    render(<Dropzone onFiles={() => {}} />);
    const zone = screen.getByTestId('dropzone');
    fireEvent.dragOver(zone);
    expect(zone.className).toContain('is-dragging');
    fireEvent.dragLeave(zone);
    expect(zone.className).not.toContain('is-dragging');
  });

  it('calls onFiles when a file is dropped', () => {
    const onFiles = vi.fn();
    render(<Dropzone onFiles={onFiles} />);
    const file = new File(['x'], 'a.pdf', { type: 'application/pdf' });
    const zone = screen.getByTestId('dropzone');
    fireEvent.drop(zone, { dataTransfer: { files: [file] } });
    expect(onFiles).toHaveBeenCalledWith([file], null);
  });

  it('accepts an audio file (.m4a)', () => {
    const onFiles = vi.fn();
    render(<Dropzone onFiles={onFiles} />);
    const file = new File(['x'], 'memo.m4a', { type: 'audio/mp4' });
    fireEvent.drop(screen.getByTestId('dropzone'), { dataTransfer: { files: [file] } });
    expect(onFiles).toHaveBeenCalledWith([file], null);
  });

  it('accepts a video file (.mp4)', () => {
    const onFiles = vi.fn();
    render(<Dropzone onFiles={onFiles} />);
    const file = new File(['x'], 'clip.mp4', { type: 'video/mp4' });
    fireEvent.drop(screen.getByTestId('dropzone'), { dataTransfer: { files: [file] } });
    expect(onFiles).toHaveBeenCalledWith([file], null);
  });

  it('rejects files with disallowed extensions', () => {
    const onFiles = vi.fn();
    render(<Dropzone onFiles={onFiles} />);
    const file = new File(['x'], 'a.exe', { type: 'application/x-msdownload' });
    fireEvent.drop(screen.getByTestId('dropzone'), { dataTransfer: { files: [file] } });
    expect(onFiles).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toMatch(/Unsupported file type/i);
  });

  it('without multiple, takes only the first file', () => {
    const onFiles = vi.fn();
    const { container } = render(<Dropzone onFiles={onFiles} />);
    expect(container.querySelector('input')!.multiple).toBe(false);
    const [a, b] = [new File(['x'], 'a.pdf'), new File(['x'], 'b.pdf')];
    fireEvent.drop(screen.getByTestId('dropzone'), { dataTransfer: { files: [a, b] } });
    expect(onFiles).toHaveBeenCalledWith([a], null);
  });

  describe('multiple', () => {
    const named = (...names: string[]) => names.map((n) => new File(['x'], n));
    function drop(files: File[], maxFiles?: number, chosen?: File[]) {
      const onFiles = vi.fn();
      const { container } = render(
        <Dropzone multiple maxFiles={maxFiles} chosen={chosen} onFiles={onFiles} />,
      );
      expect(container.querySelector('input')!.multiple).toBe(true);
      fireEvent.drop(screen.getByTestId('dropzone'), { dataTransfer: { files } });
      return onFiles;
    }

    it('passes every accepted file', () => {
      const files = named('a.pdf', 'b.jpg', 'c.txt');
      expect(drop(files)).toHaveBeenCalledWith(files, null);
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('names the files it leaves out', () => {
      const files = named('a.exe', 'ok.pdf', 'b.zip');
      const text =
        '2 files were left out: a.exe, b.zip. Use PDF, Word, Excel, PowerPoint, JPG, PNG, TXT, or an audio or video file.';
      expect(drop(files)).toHaveBeenCalledWith([files[1]], text);
      expect(screen.getByRole('alert').textContent).toBe(text);
    });

    it('shortens a long list of files it leaves out', () => {
      drop(named('1.exe', '2.exe', '3.exe', '4.exe', '5.exe', '6.exe', '7.exe'));
      expect(screen.getByRole('alert').textContent).toContain(
        '7 files were left out: 1.exe, 2.exe, 3.exe, 4.exe, 5.exe and 2 more.',
      );
    });

    it('keeps the first 50 and says so', () => {
      const files = named(...Array.from({ length: 52 }, (_, i) => `${i}.pdf`));
      const onFiles = drop(files);
      expect(onFiles.mock.calls[0]![0]).toEqual(files.slice(0, 50));
      expect(screen.getByRole('alert').textContent).toBe(
        'You can upload 50 files at a time, so 2 were left out.',
      );
    });

    it('leaves out files that are in the list already', () => {
      const at = (name: string, lastModified: number) => new File(['x'], name, { lastModified });
      const files = [at('a.pdf', 1), at('a.pdf', 2), at('b.pdf', 1)];
      const onFiles = drop(files, 50, [at('a.pdf', 1), at('b.pdf', 1)]);
      expect(onFiles.mock.calls[0]![0]).toEqual([files[1]]);
      expect(screen.getByRole('alert').textContent).toBe(
        '2 files are in the list already: a.pdf, b.pdf.',
      );
    });

    it('counts the files that were chosen before', () => {
      const files = named('a.pdf', 'b.pdf');
      expect(drop(files, 1).mock.calls[0]![0]).toEqual([files[0]]);
      expect(screen.getByRole('alert').textContent).toMatch(/so 1 was left out/);
    });
  });
});
