import { describe, it, expect } from 'vitest';
import {
  ACCEPT_ATTRIBUTE,
  chooseFiles,
  isAcceptedFileName,
  stripExtension,
} from './acceptedFiles.js';

describe('acceptedFiles', () => {
  it('accepts known extensions case-insensitively', () => {
    expect(isAcceptedFileName('Scan.PDF')).toBe(true);
    expect(isAcceptedFileName('memo.m4a')).toBe(true);
  });

  it('accepts Word, Excel and PowerPoint files, but none with macros', () => {
    for (const ext of ['.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx']) {
      expect(isAcceptedFileName(`Report${ext.toUpperCase()}`)).toBe(true);
      expect(ACCEPT_ATTRIBUTE.split(',')).toContain(ext);
    }
    for (const ext of ['.docm', '.xlsm', '.pptm']) {
      expect(isAcceptedFileName(`Report${ext}`)).toBe(false);
    }
    expect(chooseFiles([new File(['x'], 'macros.xlsm')], 1).leftOut).toBe(
      'Unsupported file type. Use PDF, Word, Excel, PowerPoint, JPG, PNG, TXT, or an audio or video file.',
    );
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
