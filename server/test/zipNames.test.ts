import { describe, it, expect } from 'vitest';
import { zipNames } from '../src/lib/zipNames.js';

const names = (...documentNames: string[]) =>
  zipNames(documentNames.map((documentName) => ({ documentName, ext: 'pdf' })));

describe('zipNames', () => {
  it('names files after their documents, Thai included', () => {
    expect(names('สัญญาเช่า 2569', 'Lease v1.2')).toEqual(['สัญญาเช่า 2569.pdf', 'Lease v1.2.pdf']);
  });

  it('replaces what Windows does not allow', () => {
    expect(names('a<b>c:d"e/f\\g|h?i*j\u0000k\u001fl\u007fm')).toEqual([
      'a_b_c_d_e_f_g_h_i_j_k_l_m.pdf',
    ]);
  });

  it('stays inside the folder', () => {
    expect(names('../x', '/etc/passwd', 'C:\\x')).toEqual([
      '.._x.pdf',
      '_etc_passwd.pdf',
      'C__x.pdf',
    ]);
  });

  it('has no spaces around a name, and no dots at its end', () => {
    expect(names('  Lease. . ')).toEqual(['Lease.pdf']);
  });

  it('gives a name to what has none left', () => {
    expect(names('...', ' ')).toEqual(['Document.pdf', 'Document (2).pdf']);
  });

  it('cuts long names, without breaking a character', () => {
    expect(names('a'.repeat(200))).toEqual([`${'a'.repeat(150)}.pdf`]);
    expect(names('😀'.repeat(200))).toEqual([`${'😀'.repeat(150)}.pdf`]);
    expect(names(`${'a'.repeat(149)} b`)).toEqual([`${'a'.repeat(149)}.pdf`]);
  });

  it('avoids the names Windows keeps for devices', () => {
    expect(names('CON', 'nul.2026', 'com1', 'Contract')).toEqual([
      '_CON.pdf',
      '_nul.2026.pdf',
      '_com1.pdf',
      'Contract.pdf',
    ]);
  });

  it('numbers equal names, in any case and however the letters are stored', () => {
    expect(names('Lease', 'lease', 'LEASE', 'Lease (2)')).toEqual([
      'Lease.pdf',
      'lease (2).pdf',
      'LEASE (3).pdf',
      'Lease (2) (2).pdf',
    ]);
    expect(names('café', 'cafe\u0301')).toEqual(['café.pdf', 'café (2).pdf']);
  });

  it('leaves equal names with another ending alone', () => {
    expect(
      zipNames([
        { documentName: 'Lease', ext: 'pdf' },
        { documentName: 'Lease', ext: 'docx' },
      ]),
    ).toEqual(['Lease.pdf', 'Lease.docx']);
  });
});
