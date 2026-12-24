import { v4 as uuidv4 } from 'uuid';
import type { DB } from './connection.js';
import { ApiError } from '../middleware/errorHandler.js';
import type { Role, UserDTO } from '../../../shared/schemas.js';

interface Row {
  id: string;
  username: string;
  role: Role;
  disabled_at: string | null;
  created_at: string;
}

function rowToDTO(r: Row): UserDTO {
  return {
    id: r.id,
    username: r.username,
    role: r.role,
    disabled: r.disabled_at !== null,
    createdAt: r.created_at,
  };
}

const COLUMNS = 'id, username, role, disabled_at, created_at';

interface UserUpdate {
  role?: Role;
  disabledAt?: string | null;
}

export function createUsersRepo(db: DB) {
  const countStmt = db.prepare(`SELECT COUNT(*) AS c FROM users`);
  const listStmt = db.prepare(`SELECT ${COLUMNS} FROM users ORDER BY username`);
  const getByIdStmt = db.prepare(`SELECT ${COLUMNS} FROM users WHERE id = ?`);
  const getByUsernameStmt = db.prepare(`SELECT ${COLUMNS} FROM users WHERE username = ?`);
  const hashStmt = db.prepare(`SELECT password_hash FROM users WHERE id = ?`);
  const insertStmt = db.prepare(
    `INSERT INTO users (id, username, password_hash, created_at, role)
     VALUES (@id, @username, @password_hash, @created_at, @role)`,
  );
  const setHashStmt = db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`);
  const updateStmt = db.prepare(`UPDATE users SET role = ?, disabled_at = ? WHERE id = ?`);
  const otherAdminStmt = db.prepare(
    `SELECT 1 FROM users WHERE role = 'admin' AND disabled_at IS NULL AND id <> ?`,
  );
  const leaveCategoriesStmt = db.prepare(`DELETE FROM category_members WHERE user_id = ?`);

  function getById(id: string): UserDTO | null {
    const row = getByIdStmt.get(id) as Row | undefined;
    return row ? rowToDTO(row) : null;
  }

  const update = db.transaction((id: string, patch: UserUpdate): UserDTO | null => {
    const row = getByIdStmt.get(id) as Row | undefined;
    if (!row) return null;
    const role = patch.role ?? row.role;
    const disabledAt = patch.disabledAt === undefined ? row.disabled_at : patch.disabledAt;
    const wasActiveAdmin = row.role === 'admin' && row.disabled_at === null;
    const isActiveAdmin = role === 'admin' && disabledAt === null;
    if (wasActiveAdmin && !isActiveAdmin && !otherAdminStmt.get(id)) {
      throw new ApiError(409, 'LAST_ADMIN', 'There must be at least one active admin');
    }
    updateStmt.run(role, disabledAt, id);
    // An admin sees everything. Made a member again later, they start with the ordinary categories.
    if (role === 'admin') leaveCategoriesStmt.run(id);
    return getById(id);
  });

  return {
    count(): number {
      return (countStmt.get() as { c: number }).c;
    },
    list(): UserDTO[] {
      return (listStmt.all() as Row[]).map(rowToDTO);
    },
    getById,
    getByUsername(username: string): UserDTO | null {
      const row = getByUsernameStmt.get(username.toLowerCase()) as Row | undefined;
      return row ? rowToDTO(row) : null;
    },
    passwordHashOf(id: string): string | null {
      const row = hashStmt.get(id) as { password_hash: string } | undefined;
      return row ? row.password_hash : null;
    },
    /** Throws a SQLite UNIQUE error when the username is taken. */
    create(input: {
      username: string;
      passwordHash: string;
      createdAt: string;
      role: Role;
    }): UserDTO {
      const id = uuidv4();
      insertStmt.run({
        id,
        username: input.username,
        password_hash: input.passwordHash,
        created_at: input.createdAt,
        role: input.role,
      });
      return getById(id) as UserDTO;
    },
    setPasswordHash(id: string, passwordHash: string): void {
      setHashStmt.run(passwordHash, id);
    },
    /** Null when there is no such account. Throws LAST_ADMIN if no active admin would be left. */
    update(id: string, patch: UserUpdate): UserDTO | null {
      return update(id, patch);
    },
  };
}

export type UsersRepo = ReturnType<typeof createUsersRepo>;
