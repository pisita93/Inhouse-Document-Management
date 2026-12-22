/** ำ stored as two characters, with or without a tone mark between them. */
const SPLIT_SARA_AM = /\u0E4D([\u0E48-\u0E4B]?)\u0E32/g;

/**
 * Removes what can't be seen: characters with no width (copied from web pages), and the
 * different ways to store the same letter. What the text looks like doesn't change.
 */
export function tidyText(text: string): string {
  return text
    .replace(/\p{Cf}/gu, '')
    .normalize('NFC')
    .replace(SPLIT_SARA_AM, '$1\u0E33');
}
