import type { ListQuery } from '../types.js';

export type TagMatch = 'all' | 'any';

export interface BrowseFilters {
  q: string;
  type: string;
  categoryId: string;
  /** Tag names (readable in the URL); mapped to ids for the API. */
  tags: string[];
  tagMatch: TagMatch;
  shortNote: string;
  invoiceFrom: string;
  invoiceTo: string;
  uploadFrom: string;
  uploadTo: string;
  page: number;
}

export const EMPTY_FILTERS: BrowseFilters = {
  q: '',
  type: '',
  categoryId: '',
  tags: [],
  tagMatch: 'all',
  shortNote: '',
  invoiceFrom: '',
  invoiceTo: '',
  uploadFrom: '',
  uploadTo: '',
  page: 1,
};

export const PAGE_SIZE = 20;

/** The list with only this category, as linked from the menu. */
export function categoryPath(id: string): string {
  return `/?categoryId=${encodeURIComponent(id)}`;
}

type StringKey = Exclude<keyof BrowseFilters, 'tags' | 'tagMatch' | 'page'>;
const STRING_KEYS: StringKey[] = [
  'q',
  'type',
  'categoryId',
  'shortNote',
  'invoiceFrom',
  'invoiceTo',
  'uploadFrom',
  'uploadTo',
];

export function parseFilters(sp: URLSearchParams): BrowseFilters {
  const strings = Object.fromEntries(STRING_KEYS.map((k) => [k, sp.get(k) ?? ''])) as Record<
    StringKey,
    string
  >;
  const page = Number(sp.get('page'));
  return {
    ...strings,
    tags: sp.getAll('tag').filter(Boolean),
    tagMatch: sp.get('tagMatch') === 'any' ? 'any' : 'all',
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
}

/** Only non-default values are written, so a clean view has a clean URL. */
export function serializeFilters(f: BrowseFilters): URLSearchParams {
  const sp = new URLSearchParams();
  for (const k of STRING_KEYS) if (f[k]) sp.set(k, f[k]);
  for (const t of f.tags) sp.append('tag', t);
  if (f.tagMatch === 'any' && f.tags.length > 0) sp.set('tagMatch', 'any');
  if (f.page > 1) sp.set('page', String(f.page));
  return sp;
}

/** The id of no tag, so that a filter for a tag that isn't there finds nothing. */
export const NO_TAG_ID = '00000000-0000-4000-8000-000000000000';

export function toListQuery(
  f: BrowseFilters,
  tagIdByName: Map<string, string>,
): Partial<ListQuery> {
  const known = f.tags.map((n) => tagIdByName.get(n)).filter((id): id is string => !!id);
  // Leaving an unknown tag out would show documents the filter doesn't match.
  const isImpossible = known.length < f.tags.length && (f.tagMatch === 'all' || !known.length);
  const tagIds = isImpossible ? [...known, NO_TAG_ID] : known;
  return {
    q: f.q.trim() || undefined,
    type: f.type || undefined,
    categoryId: f.categoryId || undefined,
    tagIds: tagIds.length ? tagIds : undefined,
    tagMatch: f.tagMatch,
    shortNote: f.shortNote.trim() || undefined,
    invoiceDateFrom: f.invoiceFrom || undefined,
    invoiceDateTo: f.invoiceTo || undefined,
    uploadDateFrom: f.uploadFrom || undefined,
    uploadDateTo: f.uploadTo || undefined,
    page: f.page,
    pageSize: PAGE_SIZE,
  };
}

/** How many filters are set that the filter bar doesn't show: short note and the two dates. */
export function countMoreFilters(f: BrowseFilters): number {
  return [f.shortNote, f.invoiceFrom || f.invoiceTo, f.uploadFrom || f.uploadTo].filter(Boolean)
    .length;
}

/** Number of filters set (search box excluded). */
export function countActiveFilters(f: BrowseFilters): number {
  return [f.type, f.categoryId].filter(Boolean).length + f.tags.length + countMoreFilters(f);
}

export function hasAnyFilter(f: BrowseFilters): boolean {
  return countActiveFilters(f) > 0 || f.q.trim().length > 0;
}

/** "1–20 of 143" */
export function rangeLabel(page: number, total: number, pageSize = PAGE_SIZE): string {
  if (total === 0) return '0 of 0';
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, total);
  return `${start}–${end} of ${total}`;
}
