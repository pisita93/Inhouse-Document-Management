import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { UploadProgress } from './UploadProgress.js';

describe('UploadProgress', () => {
  it('shows an indeterminate bar before the first progress event', () => {
    render(<UploadProgress fileName="a.pdf" progress={null} onCancel={() => {}} />);
    const bar = screen.getByLabelText('Uploading a.pdf') as HTMLProgressElement;
    expect(bar.hasAttribute('value')).toBe(false);
    expect(screen.getByText('Starting…')).toBeTruthy();
  });

  it('shows percentage and transferred bytes, and cancels', () => {
    const onCancel = vi.fn();
    render(
      <UploadProgress
        fileName="a.pdf"
        progress={{ loaded: 1024 * 1024, total: 4 * 1024 * 1024, percent: 25 }}
        onCancel={onCancel}
      />,
    );
    expect((screen.getByLabelText('Uploading a.pdf') as HTMLProgressElement).value).toBe(25);
    expect(screen.getByText('25%')).toBeTruthy();
    expect(screen.getByText('1.0 MB of 4.0 MB')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel upload' }));
    expect(onCancel).toHaveBeenCalled();
  });

  it('switches to a processing message at 100% and hides cancel', () => {
    render(
      <UploadProgress
        fileName="a.pdf"
        progress={{ loaded: 10, total: 10, percent: 100 }}
        onCancel={() => {}}
      />,
    );
    expect(screen.getByLabelText('Processing a.pdf…')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cancel upload' })).toBeNull();
  });
});
