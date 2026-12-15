import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { FinancialFields, formatAmountInput, parseAmount } from './FinancialFields.js';

describe('parseAmount', () => {
  it('parses plain and grouped amounts into minor units', () => {
    expect(parseAmount('199.99')).toBe(19999);
    expect(parseAmount('1,250.5')).toBe(125050);
    expect(parseAmount(' 3 ')).toBe(300);
  });

  it('rejects negatives, text and too many decimals', () => {
    expect(parseAmount('-1')).toBeNull();
    expect(parseAmount('abc')).toBeNull();
    expect(parseAmount('1.234')).toBeNull();
    expect(parseAmount('')).toBeNull();
  });
});

describe('formatAmountInput', () => {
  it('groups digits for valid amounts and leaves invalid text untouched', () => {
    expect(formatAmountInput('1234567.8')).toBe('1,234,567.80');
    expect(formatAmountInput('abc')).toBe('abc');
  });
});

describe('FinancialFields', () => {
  it('renders the trio in a labelled group and reformats the amount on blur', () => {
    const onAmount = vi.fn();
    render(
      <FinancialFields
        idPrefix="t"
        invoiceDate="2026-04-15"
        amount="1500"
        currency="THB"
        onInvoiceDate={() => {}}
        onAmount={onAmount}
        onCurrency={() => {}}
      />,
    );
    expect(screen.getByRole('group', { name: 'Financial details' })).toBeTruthy();
    const amount = screen.getByLabelText('Amount');
    expect(amount.getAttribute('inputmode')).toBe('decimal');
    fireEvent.blur(amount);
    expect(onAmount).toHaveBeenCalledWith('1,500.00');
  });
});
