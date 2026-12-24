import type { Viewer } from '../auth/types.js';

/**
 * SQL that is true when the viewer may see document `d`: always for admins, and for members unless
 * it is in a restricted category whose list they aren't on. Bind `visibleTo(viewer)` in its place.
 */
export const VISIBLE_TO = `(? = 1
  OR NOT EXISTS (SELECT 1 FROM categories vc WHERE vc.id = d.category_id AND vc.is_restricted = 1)
  OR EXISTS (SELECT 1 FROM category_members vm WHERE vm.category_id = d.category_id AND vm.user_id = ?))`;

export function visibleTo(viewer: Viewer): [0 | 1, string] {
  return [viewer.isAdmin ? 1 : 0, viewer.id];
}
