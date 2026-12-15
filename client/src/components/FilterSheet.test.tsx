import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { FilterSheet } from './FilterSheet.js';

describe('FilterSheet', () => {
  it('renders nothing when closed', () => {
    render(
      <FilterSheet open={false} onClose={() => {}}>
        panel
      </FilterSheet>,
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('renders content and footer, focusing the close button', () => {
    render(
      <FilterSheet open onClose={() => {}} footer={<button>Show results</button>}>
        panel content
      </FilterSheet>,
    );
    expect(screen.getByRole('dialog', { name: 'Filters' })).toBeTruthy();
    expect(screen.getByText('panel content')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Show results' })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close filters' }));
  });

  it('closes via the close button, the backdrop and Escape, but not inner clicks', () => {
    const onClose = vi.fn();
    render(
      <FilterSheet open onClose={onClose}>
        panel content
      </FilterSheet>,
    );
    fireEvent.click(screen.getByText('panel content'));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Close filters' }));
    fireEvent.click(screen.getByTestId('sheet-backdrop'));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(3);
  });
});
