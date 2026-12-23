import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { sniffOrThrow } from '../src/middleware/upload.js';
import { OFFICE_MIME } from '../../shared/fileTypes.js';
import { makeTestEnv } from './helpers.js';

const fixture = (name: string) => readFileSync(path.resolve('e2e/fixtures', name));
const DOCX = fixture('sample.docx');
const XLSX = fixture('sample.xlsx');
const PPTX = fixture('sample.pptx');
/** The start of the container that .doc, .xls, .ppt and password-protected files share. */
const CFB = Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.alloc(504)]);
const PROGRAM = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200)]);
/** A ZIP with one empty file, notes.txt. */
const ZIP = Buffer.concat([
  Buffer.from('504b0304140000000000000000000000000000000000000000000900', 'hex'),
  Buffer.from('0000'),
  Buffer.from('notes.txt'),
]);

const refused = { status: 415, code: 'UNSUPPORTED_MEDIA_TYPE' };

describe('Office files', () => {
  it.each([
    ['report.docx', DOCX, 'docx'],
    ['Report.DOCX', DOCX, 'docx'],
    ['report.doc', DOCX, 'docx'],
    ['book.xlsx', XLSX, 'xlsx'],
    ['book.xls', XLSX, 'xlsx'],
    ['slides.pptx', PPTX, 'pptx'],
    ['slides.ppt', PPTX, 'pptx'],
    ['old.doc', CFB, 'doc'],
    ['old.xls', CFB, 'xls'],
    ['old.ppt', CFB, 'ppt'],
    ['locked.docx', CFB, 'docx'],
    ['locked.xlsx', CFB, 'xlsx'],
    ['locked.pptx', CFB, 'pptx'],
  ] as const)('accepts %s', async (name, bytes, ext) => {
    expect(await sniffOrThrow(bytes, name)).toEqual({ mime: OFFICE_MIME[ext], ext });
  });

  it.each([
    ['macros.xlsm', XLSX],
    ['macros.docm', DOCX],
    ['macros.pptm', PPTX],
    ['book.docx', XLSX],
    ['report.pdf', DOCX],
    ['docx', DOCX],
    ['mail.msg', CFB],
    ['archive.xlsx', ZIP],
    ['program.xlsx', PROGRAM],
    ['notes.docx', Buffer.from('plain text')],
  ])('refuses %s when the contents or the name are something else', async (name, bytes) => {
    await expect(sniffOrThrow(bytes, name)).rejects.toMatchObject(refused);
  });

  it('refuses an Office file without a name', async () => {
    await expect(sniffOrThrow(DOCX)).rejects.toMatchObject(refused);
  });

  it.each([
    ['a table', Buffer.from('<table><tr><td>1</td></tr></table>')],
    ['a page', Buffer.from('\ufeff\r\n<!DOCTYPE html><html><body>1</body></html>')],
    ['a page with comments first', Buffer.from('<!-- a --><!-- b --><HTML xmlns:x="x">')],
    ['an XHTML page', Buffer.from('<?xml version="1.0"?>\n<html xmlns="x"></html>')],
    ['a UTF-16 page', Buffer.from('\ufeff<html><body>1</body></html>', 'utf16le')],
    ['a web archive', Buffer.from('MIME-Version: 1.0\r\nContent-Type: multipart/related')],
  ])('says so when an .xls is really %s', async (_kind, bytes) => {
    await expect(sniffOrThrow(bytes, 'export.XLS')).rejects.toMatchObject({
      status: 415,
      code: 'OFFICE_WEB_PAGE',
      message: 'This .xls file is really a web page. Open it in Excel and save it as .xlsx.',
    });
  });

  it('names the program that fits the file', async () => {
    await expect(sniffOrThrow(Buffer.from('<html>'), 'letter.doc')).rejects.toMatchObject({
      message: 'This .doc file is really a web page. Open it in Word and save it as .docx.',
    });
  });

  it('gives no web page advice for other files', async () => {
    const xmlWorkbook = Buffer.from('<?xml version="1.0"?><Workbook xmlns="x"></Workbook>');
    await expect(sniffOrThrow(xmlWorkbook, 'book.xls')).rejects.toMatchObject(refused);
    await expect(sniffOrThrow(Buffer.from('<html>'), 'page.html')).rejects.toMatchObject(refused);
  });

  it('answers quickly for a file full of comments', async () => {
    const comments = Buffer.from('<!---->'.repeat(100_000));
    const startedAt = Date.now();
    await expect(sniffOrThrow(comments, 'book.xls')).rejects.toMatchObject(refused);
    expect(Date.now() - startedAt).toBeLessThan(1000);
  });
});

describe('Office files over the API', () => {
  let env: ReturnType<typeof makeTestEnv>;
  beforeEach(() => {
    env = makeTestEnv();
  });
  afterEach(() => env.cleanup());

  const upload = (bytes: Buffer, fileName: string) =>
    request(env.app)
      .post('/api/documents')
      .field('metadata', JSON.stringify({ documentName: 'Doc', type: 'contract' }))
      .attach('file', bytes, fileName);

  it('gives the file back with its Thai name, type and bytes', async () => {
    const created = await upload(DOCX, 'สัญญาเช่า 2569.docx');
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      originalName: 'สัญญาเช่า 2569.docx',
      mimeType: OFFICE_MIME.docx,
    });
    const res = await request(env.app)
      .get(`/api/documents/${created.body.id}/file`)
      .buffer(true)
      .parse((r, done) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => done(null, Buffer.concat(chunks)));
      });
    expect(res.headers['content-type']).toBe(OFFICE_MIME.docx);
    expect(res.headers['content-disposition']).toContain(
      `filename*=UTF-8''${encodeURIComponent('สัญญาเช่า 2569.docx')}`,
    );
    expect((res.body as Buffer).equals(DOCX)).toBe(true);
  });

  it('replaces a PDF with a Word file', async () => {
    const created = await upload(env.fixtures.PDF_MIN, 'lease.pdf');
    const res = await request(env.app)
      .post(`/api/documents/${created.body.id}/file`)
      .attach('file', DOCX, 'lease.docx');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ originalName: 'lease.docx', mimeType: OFFICE_MIME.docx });
  });

  it('stores nothing when an .xls is a web page', async () => {
    const res = await upload(Buffer.from('<html><table></table></html>'), 'export.xls');
    expect(res.status).toBe(415);
    expect(res.body.error.code).toBe('OFFICE_WEB_PAGE');
    expect((await request(env.app).get('/api/documents')).body.total).toBe(0);
  });
});
