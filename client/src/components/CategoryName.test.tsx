import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CategoryName } from './CategoryName.js';

describe('CategoryName', () => {
  it('has a lock that says "Restricted" only when it is', () => {
    const { container, rerender } = render(
      <CategoryName category={{ name: 'Payroll', isRestricted: true }} />,
    );
    expect(container.textContent!.trim()).toBe('Payroll');
    expect(screen.getByRole('img', { name: 'Restricted' })).toBeTruthy();
    rerender(<CategoryName category={{ name: 'Office', isRestricted: false }} />);
    expect(container.textContent).toBe('Office');
    expect(screen.queryByRole('img')).toBeNull();
  });
});
