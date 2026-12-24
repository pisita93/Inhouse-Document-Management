import { localISODate } from '@shared/dates.js';
import type { ScanPage } from './preparePage.js';

/** The long side of A4, in points. */
const PAGE_LONG_SIDE = 842;

/** Where the photo's bottom left corner goes, so that the turned photo fills the page. */
const ORIGIN: Record<ScanPage['turns'], (w: number, h: number) => { x: number; y: number }> = {
  0: () => ({ x: 0, y: 0 }),
  1: (w) => ({ x: 0, y: w }),
  2: (w, h) => ({ x: w, y: h }),
  3: (_w, h) => ({ x: h, y: 0 }),
};

const pad2 = (n: number) => String(n).padStart(2, '0');

/** For example "Scan 2026-12-23 14.05.pdf". Windows allows no colon in a file name. */
export const scanFileName = (now: Date): string =>
  `Scan ${localISODate(now)} ${pad2(now.getHours())}.${pad2(now.getMinutes())}.pdf`;

/** Joins the photos into one PDF, a page for each. */
export async function buildPdf(pages: ScanPage[], name: string): Promise<File> {
  // Large, and only needed here.
  const { PDFDocument, degrees } = await import('@cantoo/pdf-lib');
  const pdf = await PDFDocument.create();
  for (const { image, width, height, turns } of pages) {
    const photo = await pdf.embedJpg(await image.arrayBuffer());
    const scale = PAGE_LONG_SIDE / Math.max(width, height);
    const w = width * scale;
    const h = height * scale;
    const page = pdf.addPage(turns % 2 === 0 ? [w, h] : [h, w]);
    // A PDF counts turns to the left.
    page.drawImage(photo, {
      ...ORIGIN[turns](w, h),
      width: w,
      height: h,
      rotate: degrees(-90 * turns),
    });
  }
  return new File([await pdf.save()], name, { type: 'application/pdf' });
}
