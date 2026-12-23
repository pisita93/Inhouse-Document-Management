import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import type { DocumentDTO } from '../../shared/schemas.js';
import { makeTestEnv } from './helpers.js';

interface DocInput {
  name: string;
  note?: string;
  shortNote?: string;
  originalName?: string;
  tags?: string[];
  categoryId?: string;
  date?: string;
  type?: string;
}

describe('search', () => {
  let env: ReturnType<typeof makeTestEnv>;

  beforeEach(() => {
    env = makeTestEnv();
  });
  afterEach(() => env.cleanup());

  function add(doc: DocInput): void {
    const id = uuidv4();
    env.repo.insertWithRelations({
      dto: {
        id,
        documentName: doc.name,
        type: doc.type ?? 'other',
        documentDate: doc.date ?? '2026-01-01',
        invoiceDate: null,
        amount: null,
        currency: null,
        shortNote: doc.shortNote ?? null,
        note: doc.note ?? null,
        filename: `${id}.pdf`,
        originalName: doc.originalName ?? 'scan.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 1,
        fileHash: 'not-read',
        createdAt: `${doc.date ?? '2026-01-01'}T00:00:00.000Z`,
      },
      categoryId: doc.categoryId ?? null,
      tagNames: doc.tags ?? [],
    });
  }

  async function list(q: string, extra: Record<string, string> = {}) {
    const res = await request(env.app)
      .get('/api/documents')
      .query({ q, ...extra });
    expect(res.status).toBe(200);
    return {
      names: (res.body.items as DocumentDTO[]).map((d) => d.documentName),
      total: res.body.total as number,
    };
  }
  const find = async (q: string) => (await list(q)).names;

  describe('Thai', () => {
    const ROOF = 'ใบเสนอราคา งานซ่อมหลังคา';
    const LEASE = 'สัญญาเช่าคลังสินค้า 2569';
    const POWER = 'ใบแจ้งหนี้ค่าไฟฟ้า พฤศจิกายน';
    const CAR = 'กรมธรรม์ประกันรถยนต์';

    beforeEach(() => {
      for (const name of [ROOF, LEASE, POWER, CAR]) add({ name });
    });

    it.each([
      ['เสนอราคา', ROOF],
      ['ราคา', ROOF],
      ['ซ่อม', ROOF],
      ['หลังคา', ROOF],
      ['คลังสินค้า', LEASE],
      ['เช่า', LEASE],
      ['ค่าไฟ', POWER],
      ['ไฟฟ้า', POWER],
      ['ประกัน', CAR],
      ['รถ', CAR],
      ['2569 เช่า', LEASE],
    ])('%s finds only its document', async (q, name) => {
      expect(await find(q)).toEqual([name]);
    });

    it('treats every way of storing ำ as the same letter', async () => {
      const spellings = ['น\u0E49\u0E33', 'น\u0E49\u0E4D\u0E32', 'น\u0E4D\u0E49\u0E32'];
      for (const name of spellings) add({ name });
      for (const q of spellings) expect((await list(q)).total).toBe(3);
    });
  });

  it.each(['INV-2026', 'C++', 'a:b', '100%', 'a_b', '"quoted"', 'x*y', 'back\\slash', "it's"])(
    'takes the symbols in %s literally',
    async (q) => {
      add({ name: `Has ${q} inside` });
      add({ name: 'INV 2026, C, a b, 100, aXb, quoted, xzy, backslash, its' });
      expect(await find(q)).toEqual([`Has ${q} inside`]);
    },
  );

  it.each(['%', '_', '++', '"'])('%s alone finds only names that contain it', async (q) => {
    add({ name: 'Plain' });
    expect(await find(q)).toEqual([]);
    add({ name: `With ${q}` });
    expect(await find(q)).toEqual([`With ${q}`]);
  });

  it('only spaces gives the full list', async () => {
    add({ name: 'One' });
    add({ name: 'Two' });
    expect((await list('   ')).total).toBe(2);
  });

  it('ignores upper and lower case, and finds the middle of a word', async () => {
    add({ name: 'Warehouse lease' });
    expect(await find('WAREHOUSE')).toEqual(['Warehouse lease']);
    expect(await find('house')).toEqual(['Warehouse lease']);
  });

  it.each([
    ['a zero-width space inside', 'ค่า\u200Bไฟ', 'ค่าไฟ'],
    ['a zero-width space at the end', 'ค่าไฟ', 'ค่าไฟ\u200B'],
    ['a text direction mark', 'Lease', '\u200ELease'],
    ['a soft hyphen', 'ware\u00ADhouse', 'warehouse'],
    ['a non-breaking space between words', 'Alpha\u00A0Beta', 'alpha beta'],
    ['a missing accent', 'Café', 'cafe'],
    ['an accented capital', 'école', 'ÉCOLE'],
    ['an accent stored separately', 'Cafe\u0301', 'Café'],
  ])('finds a name despite %s', async (_, name, q) => {
    add({ name });
    expect(await find(q)).toEqual([name]);
    expect(await find(name)).toEqual([name]);
  });

  it('keeps Thai tone marks and vowels apart', async () => {
    add({ name: 'ข้าว' });
    expect(await find('ข่าว')).toEqual([]);
    expect(await find('ขาว')).toEqual([]);
  });

  it('looks in every field, and needs every word', async () => {
    const category = env.categoriesRepo.create({ name: 'Property', sortOrder: 1 });
    add({
      name: 'Alpha',
      note: 'roof repair',
      shortNote: 'urgent',
      tags: ['finance'],
      categoryId: category.id,
      originalName: 'IMG_0042.pdf',
    });
    add({ name: 'Beta' });
    for (const q of ['repair', 'urgent', 'financ', 'propert', 'IMG_0042', 'finance alpha urgent']) {
      expect(await find(q), q).toEqual(['Alpha']);
    }
    expect(await find('alpha beta')).toEqual([]);
  });

  it('does not find a word made from the end of one field and the start of the next', async () => {
    add({ name: 'car', note: 'pet' });
    expect(await find('carpet')).toEqual([]);
  });

  it('needs every word of a long search', async () => {
    const words = Array.from({ length: 12 }, (_, i) => `w${i}x`);
    add({ name: words.slice(0, 11).join(' ') });
    expect(await find(words.join(' '))).toEqual([]);
    expect(await find(words.slice(0, 11).join(' '))).toHaveLength(1);
  });

  it('follows a renamed tag and category', async () => {
    const category = env.categoriesRepo.create({ name: 'Oldcat', sortOrder: 1 });
    add({ name: 'Alpha', tags: ['oldtag'], categoryId: category.id });
    env.tagsRepo.rename(env.tagsRepo.getByName('oldtag')!.id, 'newtag');
    env.categoriesRepo.patch(category.id, { name: 'Newcat' });
    expect(await find('newtag newcat')).toEqual(['Alpha']);
    expect(await find('oldtag')).toEqual([]);
    expect(await find('oldcat')).toEqual([]);
  });

  it('puts name matches first, then the newest, with a correct total', async () => {
    add({ name: 'Lease old', date: '2026-01-01' });
    add({ name: 'Lease new', date: '2026-01-02' });
    add({ name: 'Letter', note: 'about the lease', date: '2026-01-03' });
    add({ name: 'Lease report', type: 'report', date: '2026-01-04' });
    add({ name: 'Unrelated', date: '2026-01-05' });

    const filter = { type: 'other', pageSize: '2' };
    const first = await list('lease', { ...filter, page: '1' });
    const second = await list('lease', { ...filter, page: '2' });
    expect(first).toEqual({ names: ['Lease new', 'Lease old'], total: 3 });
    expect(second).toEqual({ names: ['Letter'], total: 3 });
  });

  it('counts as a name match only when every word is in the name', async () => {
    add({ name: 'Warehouse lease', date: '2026-01-01' });
    add({ name: 'Warehouse', note: 'lease', date: '2026-01-02' });
    expect(await find('lease warehouse')).toEqual(['Warehouse lease', 'Warehouse']);
  });
});
