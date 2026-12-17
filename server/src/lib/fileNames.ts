/**
 * Busboy decodes multipart file names as Latin-1, but browsers send them as UTF-8 bytes,
 * so a Thai name arrives garbled. Re-decode as UTF-8 when the result is valid; leave
 * names that are plain ASCII or were already decoded (characters above U+00FF) alone.
 */
export function decodeOriginalName(name: string): string {
  if (!/[\x80-\xff]/.test(name) || /[\u0100-\uffff]/.test(name)) return name;
  const utf8 = Buffer.from(name, 'latin1').toString('utf8');
  return utf8.includes('\uFFFD') ? name : utf8;
}
