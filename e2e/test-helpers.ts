import { readFileSync } from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { test as base, expect, request, type Page } from '@playwright/test';

export const test = base.extend({
  page: async ({ page, baseURL }, use) => {
    const ctx = await request.newContext({ baseURL });
    const res = await ctx.post('/api/test/reset');
    if (!res.ok()) {
      throw new Error(`test reset failed: ${res.status()} ${await res.text()}`);
    }
    await ctx.dispose();
    await use(page);
  },
});

/** What axe finds at WCAG A/AA, once colours have stopped changing: halfway, contrast is too low. */
export async function analyze(page: Page, within = 'html') {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity) // a spinner never ends
        .map((a) => a.finished.catch(() => {})),
    ),
  );
  return (
    new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .include(within)
      // The embedded PDF viewer is the browser's own UI, not ours.
      .exclude('iframe')
      .analyze()
  );
}

/** The sample PDF with a comment added: a file of its own, so it isn't refused as a duplicate. */
export function samplePdf(comment: string): { name: string; mimeType: string; buffer: Buffer } {
  const sample = readFileSync(path.resolve('e2e/fixtures/sample.pdf'));
  return {
    name: 'sample.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.concat([sample, Buffer.from(`\n% ${comment}\n`)]),
  };
}

interface PhotoOptions {
  width: number;
  height: number;
  colour: string;
  /** Which corner is black. */
  black?: 'top left' | 'bottom left';
}

/** A photo in one colour with a black corner, so that it shows which side is up. */
export async function takePhoto(
  page: Page,
  { width, height, colour, black = 'top left' }: PhotoOptions,
): Promise<Buffer> {
  const base64 = await page.evaluate(
    ({ width, height, colour, black }) => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d')!;
      context.fillStyle = colour;
      context.fillRect(0, 0, width, height);
      context.fillStyle = 'black';
      context.fillRect(0, black === 'top left' ? 0 : height / 2, width / 2, height / 2);
      return canvas.toDataURL('image/jpeg', 0.9).split(',')[1]!;
    },
    { width, height, colour, black },
  );
  return Buffer.from(base64, 'base64');
}

export { expect };
