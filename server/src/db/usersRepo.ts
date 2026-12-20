import { v4 as uuidv4 } from 'uuid';
import type { DB } from './connection.js';
import type { UserDTO } from '../../../shared/schemas.js';

interface Row {
  id: string;
  username: string;
  disabled_at: string | null;
  created_at: string;
}

function rowToDTO(r: Row): UserDTO {
  return {
    id: r.id,
    username: r.username,
    disabled: r.disabled_at !== null,
    createdAt: r.created_at,
  };
}

const COLUMNS = 'id, username, disabled_at, created_at';

export function createUsersRepo(db: DB) {
  const countStmt = db.prepare(`SELECT COUNT(*) AS c FROM users`);
  const listStmt = db.prepare(`SELECT ${COLUMNS} FROM users ORDER BY username`);
  const getByIdStmt = db.prepare(`SELECT ${COLUMNS} FROM users WHERE id = ?`);
  const getByUsernameStmt = db.prepare(`SELECT ${COLUMNS} FROM users WHERE username = ?`);
  const hashStmt = db.prepare(`SELECT password_hash FROM users WHERE id = ?`);
  const insertStmt = db.prepare(
    `INSERT INTO users (id, username, password_hash, created_at)
     VALUES (@id, @username, @password_hash, @created_at)`,
  );
  const setHashStmt = db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`);
  const setDisabledStmt = db.prepare(`UPDATE users SET disabled_at = ? WHERE id = ?`);

  function getById(id: string): UserDTO | null {
    const row = getByIdStmt.get(id) as Row | undefined;
    return row ? rowToDTO(row) : null;
  }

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
    create(input: { username: string; passwordHash: string; createdAt: string }): UserDTO {
      const id = uuidv4();
      insertStmt.run({
        id,
        username: input.username,
        password_hash: input.passwordHash,
        created_at: input.createdAt,
      });
      return getById(id) as UserDTO;
    },
    setPasswordHash(id: string, passwordHash: string): void {
      setHashStmt.run(passwordHash, id);
    },
    setDisabled(id: string, disabledAt: string | null): UserDTO | null {
      setDisabledStmt.run(disabledAt, id);
      return getById(id);
    },
  };
}

export type UsersRepo = ReturnType<typeof createUsersRepo>;
