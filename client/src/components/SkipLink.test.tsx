import { describe, it, expect } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { SkipLink } from './SkipLink.js';

describe('SkipLink', () => {
  it('moves focus to the content without adding a step to the history', () => {
    render(
      <>
        <SkipLink />
        <main id="main" tabIndex={-1} />
      </>,
    );
    const link = screen.getByRole('link', { name: 'Skip to content' });
    expect(link.getAttribute('href')).toBe('#main');
    // fireEvent returns false when the default action (going to #main) was stopped.
    expect(fireEvent.click(link)).toBe(false);
    expect(document.activeElement).toBe(screen.getByRole('main'));
  });
});
