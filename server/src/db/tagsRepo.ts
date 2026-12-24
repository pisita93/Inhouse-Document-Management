import { v4 as uuidv4 } from 'uuid';
import { VISIBLE_TO, visibleTo } from './visibility.js';
import type { Viewer } from '../auth/types.js';
import type { DB } from './connection.js';
import type { TagDTO } from '../../../shared/schemas.js';
import { tidyText } from '../../../shared/text.js';

interface Row {
  id: string;
  name: string;
  created_at: string;
}

interface ListRow extends Row {
  usage_count: number;
}

function rowToDTO(r: Row): TagDTO {
  return { id: r.id, name: r.name, createdAt: r.created_at };
}

function listRowToDTO(r: ListRow): TagDTO {
  return { id: r.id, name: r.name, createdAt: r.created_at, usageCount: r.usage_count };
}

export function createTagsRepo(db: DB) {
  const insertStmt = db.prepare(
    `INSERT INTO tags (id, name, created_at) VALUES (@id, @name, @created_at)`,
  );
  const getByNameStmt = db.prepare(`SELECT * FROM tags WHERE name = ? COLLATE NOCASE`);
  const getByIdStmt = db.prepare(`SELECT * FROM tags WHERE id = ?`);
  const counted = `SELECT t.*, COUNT(d.id) AS usage_count
     FROM tags t LEFT JOIN document_tags dt ON dt.tag_id = t.id
     LEFT JOIN documents d ON d.id = dt.document_id AND d.deleted_at IS NULL AND ${VISIBLE_TO}`;
  // Admins manage the tags, so they see the unused ones. For a member, a tag that no document they
  // can see has may come from a hidden one.
  const grouped = `GROUP BY t.id HAVING ? = 1 OR COUNT(d.id) > 0 ORDER BY t.name`;
  const listAllStmt = db.prepare(`${counted} ${grouped}`);
  const listQueryStmt = db.prepare(
    `${counted} WHERE t.name LIKE ? COLLATE NOCASE ${grouped} LIMIT 50`,
  );
  const renameStmt = db.prepare(`UPDATE tags SET name = ? WHERE id = ?`);
  const deleteStmt = db.prepare(`DELETE FROM tags WHERE id = ?`);

  const repo = {
    list({ q }: { q?: string }, viewer: Viewer): TagDTO[] {
      const visible = visibleTo(viewer);
      const like = q ? [`%${tidyText(q).toLowerCase()}%`] : [];
      const stmt = q ? listQueryStmt : listAllStmt;
      return (stmt.all(...visible, ...like, visible[0]) as ListRow[]).map(listRowToDTO);
    },

    getById(id: string): TagDTO | null {
      const row = getByIdStmt.get(id) as Row | undefined;
      return row ? rowToDTO(row) : null;
    },

    getByName(name: string): TagDTO | null {
      const row = getByNameStmt.get(name) as Row | undefined;
      return row ? rowToDTO(row) : null;
    },

    upsertByName(rawName: string): TagDTO {
      const name = rawName.trim().toLowerCase();
      const existing = repo.getByName(name);
      if (existing) return existing;
      const id = uuidv4();
      insertStmt.run({ id, name, created_at: new Date().toISOString() });
      const got = repo.getById(id);
      if (!got) throw new Error('insert succeeded but row missing');
      return got;
    },

    rename(id: string, name: string): TagDTO | null {
      const result = renameStmt.run(name, id);
      if (result.changes === 0) return null;
      return repo.getById(id);
    },

    delete(id: string): boolean {
      return deleteStmt.run(id).changes > 0;
    },
  };

  return repo;
}
