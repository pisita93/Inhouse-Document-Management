import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { TypeChip } from './TypeChip.js';

describe('TypeChip', () => {
  it('renders the given label', () => {
    render(<TypeChip type="hr_document" label="HR Document" />);
    expect(screen.getByText('HR Document').className).toBe('dms-chip');
  });

  it('falls back to a humanised id for custom types without a label', () => {
    render(<TypeChip type="tax_form" />);
    expect(screen.getByText('Tax form')).toBeTruthy();
  });
});
