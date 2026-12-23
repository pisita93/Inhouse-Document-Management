import { describe, it, expect } from 'vitest';
import { bulkMessage } from './bulkMessages.js';

const NAMES = new Map([
  ['1', 'Lease 2026'],
  ['2', 'สัญญาเช่า'],
  ['3', 'Bill'],
  ['4', 'Offer'],
  ['5', 'Plan'],
]);
const gone = (...ids: string[]) => ids.map((id) => ({ id, reason: 'GONE' as const }));
const full = (...ids: string[]) => ids.map((id) => ({ id, reason: 'TOO_MANY_TAGS' as const }));

describe('bulkMessage', () => {
  it('counts what was changed or deleted', () => {
    expect(bulkMessage('category', { done: 1, skipped: [] }, NAMES)).toBe('1 document changed.');
    expect(bulkMessage('addTags', { done: 3, skipped: [] }, NAMES)).toBe('3 documents changed.');
    expect(bulkMessage('delete', { done: 2, skipped: [] }, NAMES)).toBe(
      '2 documents moved to the recycle bin.',
    );
  });

  it('names what was skipped, and why', () => {
    expect(bulkMessage('category', { done: 2, skipped: gone('1') }, NAMES)).toBe(
      '2 documents changed, 1 skipped: Lease 2026 was deleted by someone else.',
    );
    expect(
      bulkMessage('addTags', { done: 0, skipped: [...full('2'), ...gone('1', '3')] }, NAMES),
    ).toBe(
      'No documents changed, 3 skipped: Lease 2026 and Bill were deleted by someone else. ' +
        'สัญญาเช่า would have more than 20 tags.',
    );
  });

  it('shortens a long list of names', () => {
    expect(bulkMessage('delete', { done: 1, skipped: gone('1', '2', '3', '4', '5') }, NAMES)).toBe(
      '1 document moved to the recycle bin, 5 skipped: ' +
        'Lease 2026, สัญญาเช่า, Bill and 2 more were deleted by someone else.',
    );
  });
});
