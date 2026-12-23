import type { makeTestEnv } from './helpers.js';

type Env = Pick<ReturnType<typeof makeTestEnv>, 'repo' | 'store'>;

export const CREATED_AT = '2026-01-15T00:00:00.000Z';

export interface AddDocumentOptions {
  id: string;
  name?: string;
  /** Stored under the document's folder, unless null. */
  bytes?: Buffer | null;
  sizeBytes?: number;
  tagNames?: string[];
}

/** Inserts a document row and stores its file, without going through HTTP. */
export async function addDocument(env: Env, opts: AddDocumentOptions): Promise<void> {
  const bytes = opts.bytes === undefined ? Buffer.from(`bytes of ${opts.id}`) : opts.bytes;
  env.repo.insertWithRelations({
    dto: {
      id: opts.id,
      documentName: opts.name ?? 'Document',
      type: 'other',
      documentDate: '2026-01-15',
      invoiceDate: null,
      amount: null,
      currency: null,
      shortNote: null,
      note: null,
      filename: `${opts.id}.pdf`,
      originalName: 'original.pdf',
      mimeType: 'application/pdf',
      sizeBytes: opts.sizeBytes ?? bytes?.length ?? 5,
      fileHash: 'not-read',
      createdAt: CREATED_AT,
    },
    categoryId: null,
    tagNames: opts.tagNames ?? [],
  });
  if (bytes) await env.store.write(opts.id, 'pdf', CREATED_AT, bytes);
}

/** A valid v4 UUID that is easy to tell apart: uuid(1), uuid(2), … */
export const uuid = (n: number): string =>
  `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111`;
