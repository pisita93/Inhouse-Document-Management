import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { makeTestEnv } from './helpers.js';

async function uploadInvoice(env: ReturnType<typeof makeTestEnv>, name: string) {
  const res = await request(env.app)
    .post('/api/documents')
    .field(
      'metadata',
      JSON.stringify({
        documentName: name,
        type: 'invoice',
        invoiceDate: '2026-01-01',
        amount: 1000,
        currency: 'THB',
        tagNames: ['a'],
      }),
    )
    .attach('file', env.fixtures.PDF_MIN, 'x.pdf');
  expect(res.status).toBe(201);
  return res.body.id as string;
}

describe('PATCH /api/documents/:id', () => {
  it('updates metadata and returns the new DTO', async () => {
    const env = makeTestEnv();
    try {
      const id = await uploadInvoice(env, 'Old');
      const res = await request(env.app)
        .patch(`/api/documents/${id}`)
        .send({ documentName: 'New' });
      expect(res.status).toBe(200);
      expect(res.body.documentName).toBe('New');
      const revs = await request(env.app).get(`/api/documents/${id}/revisions`);
      expect(revs.body.items[0].field).toBe('documentName');
    } finally {
      env.cleanup();
    }
  });

  it('404s for an unknown id', async () => {
    const env = makeTestEnv();
    try {
      const res = await request(env.app)
        .patch('/api/documents/11111111-1111-4111-8111-111111111111')
        .send({ documentName: 'X' });
      expect(res.status).toBe(404);
    } finally {
      env.cleanup();
    }
  });

  it('rejects switching to a non-financial type while financial fields remain', async () => {
    const env = makeTestEnv();
    try {
      const id = await uploadInvoice(env, 'Doc');
      const res = await request(env.app).patch(`/api/documents/${id}`).send({ type: 'report' });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('FINANCIAL_FIELDS_NOT_ALLOWED');
    } finally {
      env.cleanup();
    }
  });

  it('allows switching to a non-financial type when financial fields are cleared', async () => {
    const env = makeTestEnv();
    try {
      const id = await uploadInvoice(env, 'Doc');
      const res = await request(env.app)
        .patch(`/api/documents/${id}`)
        .send({ type: 'report', invoiceDate: null, amount: null, currency: null });
      expect(res.status).toBe(200);
      expect(res.body.type).toBe('report');
      expect(res.body.amount).toBeNull();
    } finally {
      env.cleanup();
    }
  });

  it('reflects an edited name in full-text search', async () => {
    const env = makeTestEnv();
    try {
      const id = await uploadInvoice(env, 'Alpha');
      await request(env.app).patch(`/api/documents/${id}`).send({ documentName: 'Zeta' });
      const found = await request(env.app).get('/api/documents?q=Zeta');
      expect(found.body.items.map((d: { id: string }) => d.id)).toContain(id);
      const gone = await request(env.app).get('/api/documents?q=Alpha');
      expect(gone.body.items.map((d: { id: string }) => d.id)).not.toContain(id);
    } finally {
      env.cleanup();
    }
  });
});
