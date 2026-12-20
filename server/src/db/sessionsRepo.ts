import crypto from 'node:crypto';
import type { DB } from './connection.js';
import { createUsersRepo } from './usersRepo.js';
import type { UserDTO } from '../../../shared/schemas.js';

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const SESSION_RENEW_AFTER_MS = 24 * 60 * 60 * 1000;

export interface ResolvedSession {
  user: UserDTO;
  renewed: boolean;
}

interface SessionRow {
  user_id: string;
  last_seen_at: string;
  expires_at: string;
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function createSessionsRepo(db: DB) {
  const users = createUsersRepo(db);
  const insertStmt = db.prepare(
    `INSERT INTO sessions (id, user_id, created_at, last_seen_at, expires_at)
     VALUES (?, ?, ?, ?, ?)`,
  );
  const getStmt = db.prepare(`SELECT user_id, last_seen_at, expires_at FROM sessions WHERE id = ?`);
  const renewStmt = db.prepare(`UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?`);
  const deleteStmt = db.prepare(`DELETE FROM sessions WHERE id = ?`);
  const deleteForUserStmt = db.prepare(`DELETE FROM sessions WHERE user_id = ?`);
  const deleteForUserExceptStmt = db.prepare(`DELETE FROM sessions WHERE user_id = ? AND id <> ?`);
  const deleteExpiredStmt = db.prepare(`DELETE FROM sessions WHERE expires_at < ?`);

  return {
    /** Returns the cookie token; only its SHA-256 is stored. */
    create(userId: string, now: Date): string {
      const token = crypto.randomBytes(32).toString('base64url');
      const iso = now.toISOString();
      const expires = new Date(now.getTime() + SESSION_TTL_MS).toISOString();
      insertStmt.run(hashToken(token), userId, iso, iso, expires);
      return token;
    },
    /** null: unknown, expired (row deleted) or the user is switched off. */
    resolve(token: string, now: Date): ResolvedSession | null {
      const id = hashToken(token);
      const row = getStmt.get(id) as SessionRow | undefined;
      if (!row) return null;
      if (Date.parse(row.expires_at) < now.getTime()) {
        deleteStmt.run(id);
        return null;
      }
      const user = users.getById(row.user_id);
      if (!user || user.disabled) return null;
      const renewed = now.getTime() - Date.parse(row.last_seen_at) >= SESSION_RENEW_AFTER_MS;
      if (renewed) {
        const expires = new Date(now.getTime() + SESSION_TTL_MS).toISOString();
        renewStmt.run(now.toISOString(), expires, id);
      }
      return { user, renewed };
    },
    delete(token: string): void {
      deleteStmt.run(hashToken(token));
    },
    deleteForUser(userId: string, exceptToken?: string): void {
      if (exceptToken === undefined) deleteForUserStmt.run(userId);
      else deleteForUserExceptStmt.run(userId, hashToken(exceptToken));
    },
    deleteExpired(now: Date): number {
      return deleteExpiredStmt.run(now.toISOString()).changes;
    },
  };
}

export type SessionsRepo = ReturnType<typeof createSessionsRepo>;
