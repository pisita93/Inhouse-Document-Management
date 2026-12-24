import { describe, it, expect } from 'vitest';
import {
  EMPTY_FILTERS,
  countActiveFilters,
  countMoreFilters,
  hasAnyFilter,
  parseFilters,
  rangeLabel,
  serializeFilters,
  NO_TAG_ID,
  toListQuery,
} from './browseQuery.js';

describe('parseFilters', () => {
  it('returns defaults for an empty URL', () => {
    expect(parseFilters(new URLSearchParams())).toEqual(EMPTY_FILTERS);
  });

  it('reads every field, repeated tags and tagMatch', () => {
    const f = parseFilters(
      new URLSearchParams(
        'q=beta&type=invoice&categoryId=c1&tag=a&tag=b&tagMatch=any&shortNote=x&invoiceFrom=2026-01-01&invoiceTo=2026-02-01&uploadFrom=2026-03-01&uploadTo=2026-04-01&page=3',
      ),
    );
    expect(f).toEqual({
      q: 'beta',
      type: 'invoice',
      categoryId: 'c1',
      tags: ['a', 'b'],
      tagMatch: 'any',
      shortNote: 'x',
      invoiceFrom: '2026-01-01',
      invoiceTo: '2026-02-01',
      uploadFrom: '2026-03-01',
      uploadTo: '2026-04-01',
      page: 3,
    });
  });

  it('falls back to page 1 for invalid pages', () => {
    expect(parseFilters(new URLSearchParams('page=0')).page).toBe(1);
    expect(parseFilters(new URLSearchParams('page=abc')).page).toBe(1);
    expect(parseFilters(new URLSearchParams('page=1.5')).page).toBe(1);
  });
});

describe('serializeFilters', () => {
  it('writes nothing for defaults', () => {
    expect(serializeFilters(EMPTY_FILTERS).toString()).toBe('');
  });

  it('round-trips through parseFilters', () => {
    const f = { ...EMPTY_FILTERS, q: 'x', tags: ['a', 'b'], tagMatch: 'any' as const, page: 2 };
    expect(parseFilters(serializeFilters(f))).toEqual(f);
  });

  it('keeps a Thai tag through the address bar', () => {
    const url = serializeFilters({ ...EMPTY_FILTERS, tags: ['ประกันภัย'] }).toString();
    expect(parseFilters(new URLSearchParams(url)).tags).toEqual(['ประกันภัย']);
  });

  it('drops tagMatch when there are no tags', () => {
    expect(serializeFilters({ ...EMPTY_FILTERS, tagMatch: 'any' }).toString()).toBe('');
  });
});

describe('toListQuery', () => {
  it('maps tag names to ids, trims text and omits empty values', () => {
    const q = toListQuery(
      { ...EMPTY_FILTERS, q: '  beta ', tags: ['alpha'], type: 'tax_form' },
      new Map([['alpha', 'id-a']]),
    );
    expect(q).toEqual(
      expect.objectContaining({
        q: 'beta',
        type: 'tax_form',
        tagIds: ['id-a'],
        tagMatch: 'all',
        page: 1,
        pageSize: 20,
      }),
    );
    expect(q.categoryId).toBeUndefined();
    expect(q.shortNote).toBeUndefined();
  });

  it('finds nothing for a tag that is not there, instead of leaving the filter out', () => {
    const ids = new Map([['alpha', 'id-a']]);
    const tagIds = (tags: string[], tagMatch: 'all' | 'any') =>
      toListQuery({ ...EMPTY_FILTERS, tags, tagMatch }, ids).tagIds;
    expect(tagIds(['gone'], 'all')).toEqual([NO_TAG_ID]);
    expect(tagIds(['gone'], 'any')).toEqual([NO_TAG_ID]);
    expect(tagIds(['alpha', 'gone'], 'all')).toEqual(['id-a', NO_TAG_ID]);
    expect(tagIds(['alpha', 'gone'], 'any')).toEqual(['id-a']);
    expect(tagIds([], 'all')).toBeUndefined();
  });
});

describe('countActiveFilters / hasAnyFilter', () => {
  it('counts each set filter, date ranges once, and each tag', () => {
    const f = {
      ...EMPTY_FILTERS,
      type: 'invoice',
      invoiceFrom: '2026-01-01',
      invoiceTo: '2026-02-01',
      tags: ['a', 'b'],
    };
    expect(countActiveFilters(f)).toBe(4);
    expect(hasAnyFilter(f)).toBe(true);
  });

  it('treats a search term as a filter for empty-state purposes only', () => {
    const f = { ...EMPTY_FILTERS, q: 'x' };
    expect(countActiveFilters(f)).toBe(0);
    expect(hasAnyFilter(f)).toBe(true);
    expect(hasAnyFilter(EMPTY_FILTERS)).toBe(false);
  });
});

describe('countMoreFilters', () => {
  it('leaves out what the filter bar shows itself', () => {
    const f = { ...EMPTY_FILTERS, q: 'x', type: 'invoice', categoryId: 'c1', tags: ['a', 'b'] };
    expect(countMoreFilters(f)).toBe(0);
  });

  it('counts the short note and each date range once, also with one end', () => {
    const f = { ...EMPTY_FILTERS, shortNote: 'paid', invoiceFrom: '2026-01-01' };
    expect(countMoreFilters(f)).toBe(2);
    expect(countMoreFilters({ ...f, invoiceTo: '2026-02-01', uploadTo: '2026-03-01' })).toBe(3);
  });
});

describe('rangeLabel', () => {
  it('formats the visible range', () => {
    expect(rangeLabel(1, 143)).toBe('1–20 of 143');
    expect(rangeLabel(8, 143)).toBe('141–143 of 143');
    expect(rangeLabel(1, 0)).toBe('0 of 0');
  });
});
