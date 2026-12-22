/** ำ typed or stored as two characters (U+0E4D U+0E32) looks the same as the single U+0E33. */
export const SARA_AM = '\u0E33';
export const SARA_AM_SPLIT = '\u0E4D\u0E32';

/** The distinct words of a search, split at whitespace. */
export function searchTerms(q: string): string[] {
  return [...new Set(q.replaceAll(SARA_AM_SPLIT, SARA_AM).split(/\s+/).filter(Boolean))];
}

/** Makes `%` and `_` ordinary characters in a LIKE pattern with `ESCAPE '\'`. */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/** A LIKE pattern, for `ESCAPE '\'`, that matches the term anywhere. */
export function likeContains(term: string): string {
  return `%${escapeLike(term)}%`;
}
