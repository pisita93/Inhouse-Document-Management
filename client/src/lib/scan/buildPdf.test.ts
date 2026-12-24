// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { decodePDFRawStream, PDFDocument, PDFRawStream, type PDFPage } from '@cantoo/pdf-lib';
import { buildPdf, scanFileName } from './buildPdf.js';
import type { ScanPage } from './preparePage.js';

/** Only as much of a JPEG as a PDF needs to know: its size and that it is in colour. */
function jpeg(width: number, height: number): Blob {
  const size = [height >> 8, height & 255, width >> 8, width & 255];
  const frame = [0xff, 0xc0, 0, 17, 8, ...size, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0];
  return new Blob([new Uint8Array([0xff, 0xd8, ...frame, 0xff, 0xd9])], { type: 'image/jpeg' });
}

const scan = (width: number, height: number, turns: ScanPage['turns'] = 0): ScanPage => ({
  key: `${width}x${height}-${turns}`,
  image: jpeg(width, height),
  preview: new Blob(),
  width,
  height,
  turns,
});

const pagesOf = async (file: File) => (await PDFDocument.load(await file.arrayBuffer())).getPages();

const sizeOf = (page: PDFPage) => {
  const { width, height } = page.getSize();
  return [Math.round(width), Math.round(height)];
};

/** Where a point of the photo (0..1 from its bottom left) lands on the page. */
function placeOnPage(page: PDFPage, x: number, y: number): [number, number] {
  const contents = page.node.normalizedEntries().Contents!;
  const code = contents
    .asArray()
    .map((ref) => page.doc.context.lookup(ref))
    .filter((stream) => stream instanceof PDFRawStream) // the library adds empty ones
    .map((stream) => Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1'))
    .join('\n');
  // The matrix written last is applied first.
  const matrices = [...code.matchAll(/^(.+) cm$/gm)].map((m) => m[1]!.split(' ').map(Number));
  return matrices.reduceRight<[number, number]>(
    ([px, py], [a, b, c, d, e, f]) => [a! * px + c! * py + e!, b! * px + d! * py + f!],
    [x, y],
  );
}

describe('buildPdf', () => {
  it('makes one PDF file with the given name', async () => {
    const file = await buildPdf([scan(800, 600)], 'Scan.pdf');
    expect(file.name).toBe('Scan.pdf');
    expect(file.type).toBe('application/pdf');
  });

  it('gives each photo a page, in order, in its own shape and as long as A4', async () => {
    const file = await buildPdf([scan(2400, 1800), scan(1000, 2000), scan(500, 500)], 'a.pdf');
    expect((await pagesOf(file)).map(sizeOf)).toEqual([
      [842, 632],
      [421, 842],
      [842, 842],
    ]);
  });

  it('swaps width and height for a quarter turn, but not for a half turn', async () => {
    const pages = [scan(2400, 1800, 1), scan(2400, 1800, 2), scan(2400, 1800, 3)];
    const sizes = (await pagesOf(await buildPdf(pages, 'a.pdf'))).map(sizeOf);
    expect(sizes).toEqual([
      [632, 842],
      [842, 632],
      [632, 842],
    ]);
  });

  it.each([
    [0, 'top left', [0, 1]],
    [1, 'top right', [1, 1]],
    [2, 'bottom right', [1, 0]],
    [3, 'bottom left', [0, 0]],
  ] as const)(
    'after %i turns to the right, the top left of the photo is at the %s',
    async (turns, _where, [right, top]) => {
      const [page] = await pagesOf(await buildPdf([scan(2400, 1800, turns)], 'a.pdf'));
      const { width, height } = page!.getSize();
      const [x, y] = placeOnPage(page!, 0, 1);
      expect(x).toBeCloseTo(right * width, 3);
      expect(y).toBeCloseTo(top * height, 3);
      // The opposite corner too, so that the photo fills the page.
      const [oppositeX, oppositeY] = placeOnPage(page!, 1, 0);
      expect(oppositeX).toBeCloseTo((1 - right) * width, 3);
      expect(oppositeY).toBeCloseTo((1 - top) * height, 3);
    },
  );
});

it('names a scan after the time it was made', () => {
  expect(scanFileName(new Date(2026, 11, 3, 14, 5))).toBe('Scan 2026-12-03 14.05.pdf');
});
