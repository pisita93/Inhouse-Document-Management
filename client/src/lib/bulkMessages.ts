import type { BulkChange, BulkResultDTO } from '../types.js';

export type BulkKind = BulkChange['change']['kind'];

const NAMES_SHOWN = 3;

/** "1 document", "3 documents" */
export const countDocuments = (n: number): string => `${n} ${n === 1 ? 'document' : 'documents'}`;

function listNames(names: string[]): string {
  const more = names.length - NAMES_SHOWN;
  if (more > 0) return `${names.slice(0, NAMES_SHOWN).join(', ')} and ${more} more`;
  if (names.length < 2) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/** What a change to several documents did. `names` holds the name of every document asked for. */
export function bulkMessage(
  kind: BulkKind,
  { done, skipped }: BulkResultDTO,
  names: ReadonlyMap<string, string>,
): string {
  const verb = kind === 'delete' ? 'moved to the recycle bin' : 'changed';
  const result = `${done === 0 ? 'No documents' : countDocuments(done)} ${verb}`;
  if (skipped.length === 0) return `${result}.`;

  const skippedNames = (reason: BulkResultDTO['skipped'][number]['reason']) =>
    skipped.filter((s) => s.reason === reason).map((s) => names.get(s.id) ?? 'A document');
  const gone = skippedNames('GONE');
  const full = skippedNames('TOO_MANY_TAGS');
  const reasons = [
    gone.length > 0
      ? `${listNames(gone)} ${gone.length === 1 ? 'was' : 'were'} deleted by someone else.`
      : '',
    full.length > 0 ? `${listNames(full)} would have more than 20 tags.` : '',
  ].filter(Boolean);
  return `${result}, ${skipped.length} skipped: ${reasons.join(' ')}`;
}
