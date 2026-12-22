import { tidyText } from '../../../shared/text.js';

/** The accents on Latin letters. Thai vowels and tone marks are not among them. */
const ACCENTS = /[\u0300-\u036F]/g;

function searchForm(text: string): string {
  return tidyText(text.toLowerCase().normalize('NFD').replace(ACCENTS, ''));
}

/** The words of a search, split at whitespace. */
function searchWords(q: string): string[] {
  return searchForm(q).split(/\s+/).filter(Boolean);
}

export function hasSearchWords(q: string): boolean {
  return searchWords(q).length > 0;
}

/** True when every word of `q` appears somewhere in the fields. Each word must fit in one field. */
export function matchesSearch(q: string, ...fields: Array<string | null>): boolean {
  // Words never contain a line break, so none can match across two fields.
  const text = searchForm(fields.filter((f) => f !== null).join('\n'));
  return searchWords(q).every((word) => text.includes(word));
}
