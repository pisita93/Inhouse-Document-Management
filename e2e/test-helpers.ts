import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test as base, expect, request } from '@playwright/test';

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

/** The sample PDF with a comment added: a file of its own, so it isn't refused as a duplicate. */
export function samplePdf(comment: string): { name: string; mimeType: string; buffer: Buffer } {
  const sample = readFileSync(path.resolve('e2e/fixtures/sample.pdf'));
  return {
    name: 'sample.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.concat([sample, Buffer.from(`\n% ${comment}\n`)]),
  };
}

export { expect };
