import { describe, it, expect } from 'vitest';
import { contentDisposition } from '../src/routes/fileResponse.js';

describe('contentDisposition', () => {
  it('quotes an ASCII name and adds the RFC 5987 form', () => {
    expect(contentDisposition('attachment', 'a "b".pdf')).toBe(
      `attachment; filename="a b.pdf"; filename*=UTF-8''a%20%22b%22.pdf`,
    );
  });

  it('gives a non-ASCII name an ASCII fallback and an exact UTF-8 form', () => {
    const header = contentDisposition('inline', 'ใบเสนอราคา.pdf');
    const [fallback, extended] = header.split("; filename*=UTF-8''");
    expect(fallback).toMatch(/^inline; filename="[\x20-\x7e]+"$/);
    expect(decodeURIComponent(extended!)).toBe('ใบเสนอราคา.pdf');
  });

  it("escapes characters encodeURIComponent leaves alone: ' ( ) *", () => {
    expect(contentDisposition('attachment', "it's (1)*.pdf")).toContain(
      "filename*=UTF-8''it%27s%20%281%29%2A.pdf",
    );
  });
});
