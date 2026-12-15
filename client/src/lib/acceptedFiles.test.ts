import { describe, it, expect } from 'vitest';
import { ACCEPT_ATTRIBUTE, isAcceptedFileName, stripExtension } from './acceptedFiles.js';

describe('acceptedFiles', () => {
  it('accepts known extensions case-insensitively', () => {
    expect(isAcceptedFileName('Scan.PDF')).toBe(true);
    expect(isAcceptedFileName('memo.m4a')).toBe(true);
  });

  it('rejects unknown extensions', () => {
    expect(isAcceptedFileName('setup.exe')).toBe(false);
  });

  it('lists explicit extensions in the accept attribute', () => {
    for (const ext of ['.m4a', '.wav', '.mov']) expect(ACCEPT_ATTRIBUTE).toContain(ext);
  });

  it('strips only the last extension', () => {
    expect(stripExtension('Q3 invoice.final.pdf')).toBe('Q3 invoice.final');
    expect(stripExtension('README')).toBe('README');
    expect(stripExtension('.env')).toBe('.env');
  });
});
