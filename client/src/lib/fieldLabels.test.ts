import { describe, it, expect } from 'vitest';
import { fieldLabel, formatRevisionValue } from './fieldLabels.js';

describe('fieldLabel', () => {
  it('maps known fields', () => {
    expect(fieldLabel('documentName')).toBe('Name');
    expect(fieldLabel('invoiceDate')).toBe('Invoice date');
    expect(fieldLabel('file')).toBe('File');
  });

  it('humanises unknown camelCase and snake_case fields', () => {
    expect(fieldLabel('someNewField')).toBe('Some new field');
    expect(fieldLabel('legacy_value')).toBe('Legacy value');
  });
});

describe('formatRevisionValue', () => {
  const label = (id: string) => (id === 'invoice' ? 'Invoice' : id);

  it('returns null for empty values', () => {
    expect(formatRevisionValue('note', null, label)).toBeNull();
    expect(formatRevisionValue('note', '', label)).toBeNull();
  });

  it('formats types, dates and amounts', () => {
    expect(formatRevisionValue('type', 'invoice', label)).toBe('Invoice');
    expect(formatRevisionValue('invoiceDate', '2026-04-15', label)).toBe('15 Apr 2026');
    expect(formatRevisionValue('amount', '123456', label)).toBe('1,234.56');
    expect(formatRevisionValue('amount', 'x', label)).toBe('x');
  });

  it('passes other values through', () => {
    expect(formatRevisionValue('category', 'Finance', label)).toBe('Finance');
  });
});
