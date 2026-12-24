import type { IncomingMessage, ServerResponse } from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { type Express } from 'express';
import { buildApp } from '../src/app.js';
import { openDatabase, type DB } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrations.js';
import { createCategoriesRepo } from '../src/db/categoriesRepo.js';
import { createDocumentsRepo } from '../src/db/documentsRepo.js';
import { createDocumentTypesRepo } from '../src/db/documentTypesRepo.js';
import { createTagsRepo } from '../src/db/tagsRepo.js';
import { createFileVersionsRepo } from '../src/db/fileVersionsRepo.js';
import { createUsersRepo } from '../src/db/usersRepo.js';
import { createSessionsRepo } from '../src/db/sessionsRepo.js';
import type { Viewer } from '../src/auth/types.js';
import type { Role } from '../../shared/schemas.js';
import { SESSION_COOKIE } from '../src/auth/cookies.js';
import { createBackupService } from '../src/backup/service.js';
import { createFileStore } from '../src/storage/fileStore.js';

const PNG_1x1 = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489' +
    '0000000d49444154789c63000100000005000100020a2d4b000000000049454e44ae426082',
  'hex',
);

const PDF_MIN = Buffer.from(
  '%PDF-1.1\n%\xe2\xe3\xcf\xd3\n1 0 obj\n<<>>\nendobj\nxref\n0 1\n0000000000 65535 f \n' +
    'trailer\n<</Root 1 0 R>>\nstartxref\n47\n%%EOF',
);

// Minimal RIFF/WAVE header → file-type detects audio/wav.
const WAV_MIN = Buffer.from(
  '52494646' +
    '24000000' +
    '57415645' +
    '666d7420' +
    '10000000' +
    '01000100' +
    '44ac0000' +
    '10b10200' +
    '04001000' +
    '64617461' +
    '00000000',
  'hex',
);

// MPEG-1 Layer III frame sync (0xFFFB) → file-type detects audio/mpeg.
const MP3_MIN = Buffer.from('fffb90640000000000000000000000000000', 'hex');

// ISO-BMFF ftyp box, brand 'M4A ' → file-type detects audio/x-m4a.
const M4A_MIN = Buffer.from(
  '00000020' +
    '66747970' +
    '4d344120' +
    '00000200' +
    '4d344120' +
    '6d703432' +
    '69736f6d' +
    '00000000',
  'hex',
);

// ISO-BMFF ftyp box, brand 'isom' → file-type detects video/mp4.
const MP4_MIN = Buffer.from(
  '00000020' +
    '66747970' +
    '69736f6d' +
    '00000200' +
    '69736f6d' +
    '69736f32' +
    '6d703431' +
    '00000000',
  'hex',
);

export interface MakeTestEnvOptions {
  testResetEnabled?: boolean;
  /** Put a plain file where the backups folder should be, so backups fail. */
  backupDirIsFile?: boolean;
  /** Set up the nightly backup, into a folder beside the test's data folder. */
  backup?: boolean;
}

export function makeTestEnv(opts: MakeTestEnvOptions = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dms-it-'));
  fs.mkdirSync(path.join(tmp, 'db'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'file'), { recursive: true });
  const db: DB = openDatabase(path.join(tmp, 'db', 'documents.db'));
  runMigrations(db);
  const repo = createDocumentsRepo(db);
  const documentTypesRepo = createDocumentTypesRepo(db);
  const categoriesRepo = createCategoriesRepo(db);
  const tagsRepo = createTagsRepo(db);
  const fileVersionsRepo = createFileVersionsRepo(db);
  const store = createFileStore(path.join(tmp, 'file'));
  const backupDir = path.join(tmp, 'db', 'backups');
  if (opts.backupDirIsFile) fs.writeFileSync(backupDir, 'not a folder');
  const nightlyDir = `${tmp}-backup`;
  if (opts.backup) fs.mkdirSync(nightlyDir);
  const backup = opts.backup
    ? createBackupService({ db, live: store, fileVersionsRepo, backupDir: nightlyDir })
    : undefined;
  const usersRepo = createUsersRepo(db);
  const sessionsRepo = createSessionsRepo(db);
  const addUser = (username: string, role: Role) =>
    usersRepo.create({
      username,
      passwordHash: 'placeholder',
      createdAt: new Date().toISOString(),
      role,
    });
  const user = addUser('tester', 'admin');
  const memberUser = addUser('member', 'member');
  const anonApp: Express = buildApp({
    repo,
    documentTypesRepo,
    categoriesRepo,
    tagsRepo,
    fileVersionsRepo,
    usersRepo,
    sessionsRepo,
    store,
    db,
    fileRoot: path.join(tmp, 'file'),
    backupDir,
    backup,
    testResetEnabled: opts.testResetEnabled,
  });
  /** The app, signed in: requests without their own Cookie header carry this account's session. */
  const appOf = (userId: string): Express => {
    const token = sessionsRepo.create(userId, new Date());
    return ((req: IncomingMessage, res: ServerResponse) => {
      if (!req.headers.cookie) req.headers.cookie = `${SESSION_COOKIE}=${token}`;
      anonApp(req, res);
    }) as unknown as Express;
  };
  const admin: Viewer = { id: user.id, isAdmin: true };
  const member: Viewer = { id: memberUser.id, isAdmin: false };
  return {
    tmp,
    anonApp,
    appOf,
    /** Signed in as an admin, `user`. */
    app: appOf(user.id),
    memberApp: appOf(memberUser.id),
    admin,
    member,
    addUser,
    user,
    usersRepo,
    sessionsRepo,
    db,
    repo,
    documentTypesRepo,
    categoriesRepo,
    tagsRepo,
    fileVersionsRepo,
    store,
    backupDir,
    backup,
    cleanup() {
      db.close();
      fs.rmSync(tmp, { recursive: true, force: true });
      fs.rmSync(nightlyDir, { recursive: true, force: true });
    },
    fixtures: { PNG_1x1, PDF_MIN, WAV_MIN, MP3_MIN, M4A_MIN, MP4_MIN },
  };
}
