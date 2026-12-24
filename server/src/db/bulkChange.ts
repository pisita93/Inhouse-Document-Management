import { MAX_TAGS, type BulkChange, type BulkResultDTO } from '../../../shared/schemas.js';
import type { Viewer } from '../auth/types.js';
import type { DB } from './connection.js';
import type { createDocumentsRepo } from './documentsRepo.js';

type DocumentsRepo = ReturnType<typeof createDocumentsRepo>;
type SkipReason = BulkResultDTO['skipped'][number]['reason'];

/** Changes one document. Returns why it was skipped, or null if it now is as asked. */
function changeOne(
  repo: DocumentsRepo,
  id: string,
  change: BulkChange['change'],
  viewer: Viewer,
  at: string,
): SkipReason | null {
  const doc = repo.getById(id, viewer);
  if (!doc) return 'GONE';
  if (change.kind === 'delete') {
    repo.softDelete(id, viewer, at);
    return null;
  }
  if (change.kind === 'category') {
    repo.update(id, { categoryId: change.categoryId }, viewer);
    return null;
  }
  const current = doc.tags.map((t) => t.name);
  const tagNames = [...new Set([...current, ...change.tagNames])];
  if (tagNames.length === current.length) return null;
  if (tagNames.length > MAX_TAGS) return 'TOO_MANY_TAGS';
  repo.update(id, { tagNames }, viewer);
  return null;
}

/** Makes one change to several documents: to all that can have it, or to none if it fails. */
export function applyBulkChange(
  deps: { db: DB; repo: DocumentsRepo },
  input: BulkChange,
  viewer: Viewer,
  at: string,
): BulkResultDTO {
  const ids = [...new Set(input.ids)];
  const skipped = deps.db.transaction(() =>
    ids.flatMap((id) => {
      const reason = changeOne(deps.repo, id, input.change, viewer, at);
      return reason ? [{ id, reason }] : [];
    }),
  )();
  return { done: ids.length - skipped.length, skipped };
}
