import { v4 as uuidv4 } from 'uuid';
import { ApiError } from '../middleware/errorHandler.js';
import type { Viewer } from '../auth/types.js';
import type { DB } from './connection.js';
import type { CategoryDTO, CategoryCreate, CategoryPatch, Role } from '../../../shared/schemas.js';

interface Row {
  id: string;
  name: string;
  sort_order: number;
  disabled_at: string | null;
  created_at: string;
  is_restricted: 0 | 1;
}

function rowToDTO(r: Row): CategoryDTO {
  return {
    id: r.id,
    name: r.name,
    sortOrder: r.sort_order,
    disabledAt: r.disabled_at,
    createdAt: r.created_at,
    isRestricted: r.is_restricted === 1,
  };
}

export function createCategoriesRepo(db: DB) {
  const insertStmt = db.prepare(`
    INSERT INTO categories (id, name, sort_order, created_at)
    VALUES (@id, @name, @sort_order, @created_at)
  `);
  const getStmt = db.prepare(`SELECT * FROM categories WHERE id = ?`);
  const updateStmt = db.prepare(`
    UPDATE categories SET name = @name, sort_order = @sort_order, disabled_at = @disabled_at,
      is_restricted = @is_restricted
     WHERE id = @id
  `);
  const deleteStmt = db.prepare(`DELETE FROM categories WHERE id = ?`);
  const listStmt = db.prepare(`SELECT * FROM categories ORDER BY sort_order, name`);
  const isListedStmt = db.prepare(
    `SELECT 1 FROM category_members WHERE category_id = ? AND user_id = ?`,
  );
  const memberIdsStmt = db
    .prepare(
      `SELECT m.user_id FROM category_members m JOIN users u ON u.id = m.user_id
        WHERE m.category_id = ? ORDER BY u.username`,
    )
    .pluck();
  const countStmt = db
    .prepare(`SELECT COUNT(*) FROM documents WHERE category_id = ?`) // the recycle bin included
    .pluck();
  const roleStmt = db.prepare(`SELECT role FROM users WHERE id = ?`).pluck();
  const clearListStmt = db.prepare(`DELETE FROM category_members WHERE category_id = ?`);
  const addToListStmt = db.prepare(
    `INSERT OR IGNORE INTO category_members (category_id, user_id) VALUES (?, ?)`,
  );

  function canSee(row: Row, viewer: Viewer): boolean {
    if (viewer.isAdmin || row.is_restricted === 0) return true;
    return isListedStmt.get(row.id, viewer.id) !== undefined;
  }

  function toAdminDTO(row: Row): CategoryDTO {
    return {
      ...rowToDTO(row),
      memberIds: memberIdsStmt.all(row.id) as string[],
      documentCount: countStmt.get(row.id) as number,
    };
  }

  const dtoFor = (row: Row, viewer: Viewer): CategoryDTO =>
    viewer.isAdmin ? toAdminDTO(row) : rowToDTO(row);

  function getForAdmin(id: string): CategoryDTO | null {
    const row = getStmt.get(id) as Row | undefined;
    return row ? toAdminDTO(row) : null;
  }

  function replaceList(categoryId: string, userIds: string[]): void {
    clearListStmt.run(categoryId);
    for (const userId of userIds) {
      const role = roleStmt.get(userId) as Role | undefined;
      if (!role) throw new ApiError(400, 'UNKNOWN_USER', 'one of these people has no account');
      // Admins see every category. On a list, they would keep this one if made a member later.
      if (role === 'member') addToListStmt.run(categoryId, userId);
    }
  }

  const patchTxn = db.transaction((id: string, patch: CategoryPatch): CategoryDTO | null => {
    const row = getStmt.get(id) as Row | undefined;
    if (!row) return null;
    const isRestricted = patch.isRestricted ?? row.is_restricted === 1;
    if (patch.memberIds && !isRestricted) {
      throw new ApiError(400, 'NOT_RESTRICTED', 'everyone sees this category, so it has no list');
    }
    updateStmt.run({
      id,
      name: patch.name ?? row.name,
      sort_order: patch.sortOrder ?? row.sort_order,
      disabled_at: patch.disabledAt === undefined ? row.disabled_at : patch.disabledAt,
      is_restricted: isRestricted ? 1 : 0,
    });
    // Restricted again later, it starts with nobody.
    if (!isRestricted) clearListStmt.run(id);
    if (patch.memberIds) replaceList(id, patch.memberIds);
    return getForAdmin(id);
  });

  const deleteTxn = db.transaction((id: string): 'deleted' | 'missing' | 'inUse' => {
    const row = getStmt.get(id) as Row | undefined;
    if (!row) return 'missing';
    if (row.is_restricted === 1 && (countStmt.get(id) as number) > 0) return 'inUse';
    deleteStmt.run(id);
    return 'deleted';
  });

  const repo = {
    list({ includeDisabled }: { includeDisabled: boolean }, viewer: Viewer): CategoryDTO[] {
      return (listStmt.all() as Row[])
        .filter((row) => (includeDisabled || row.disabled_at === null) && canSee(row, viewer))
        .map((row) => dtoFor(row, viewer));
    },

    /** Null when there is no such category, or none the viewer may know of. */
    getById(id: string, viewer: Viewer): CategoryDTO | null {
      const row = getStmt.get(id) as Row | undefined;
      return row && canSee(row, viewer) ? dtoFor(row, viewer) : null;
    },

    create(input: CategoryCreate): CategoryDTO {
      const id = uuidv4();
      insertStmt.run({
        id,
        name: input.name,
        sort_order: input.sortOrder,
        created_at: new Date().toISOString(),
      });
      const got = getForAdmin(id);
      if (!got) throw new Error('insert succeeded but row missing');
      return got;
    },

    /** All of it or nothing. Throws NOT_RESTRICTED or UNKNOWN_USER for a list it can't take. */
    patch(id: string, patch: CategoryPatch): CategoryDTO | null {
      return patchTxn(id, patch);
    },

    /** A restricted category must be empty first: its documents would be visible to everyone. */
    delete(id: string): 'deleted' | 'missing' | 'inUse' {
      return deleteTxn(id);
    },
  };

  return repo;
}
