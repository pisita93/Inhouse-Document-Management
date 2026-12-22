import { z } from 'zod';
import path from 'node:path';

const EnvSchema = z.object({
  PORT: z.coerce.number().int().positive().default(5900),
  DATA_DIR: z.string().min(1, 'DATA_DIR is required'),
  BACKUP_DIR: z.string().optional(),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DMS_INITIAL_USERNAME: z.string().optional(),
  DMS_INITIAL_PASSWORD: z.string().optional(),
  DMS_RECOVER_USERNAME: z.string().optional(),
  DMS_RECOVER_PASSWORD: z.string().optional(),
});

/** An empty variable (as Portainer leaves it) counts as unset. */
function unlessEmpty(value: string | undefined): string | undefined {
  return value === '' ? undefined : value;
}

function contains(outer: string, inner: string): boolean {
  const relative = path.relative(path.resolve(outer), path.resolve(inner));
  return relative.split(path.sep)[0] !== '..' && !path.isAbsolute(relative);
}

/** A backup inside the live folder (or around it) could copy or clean up live files. */
function assertSeparate(dataDir: string, backupDir: string): void {
  if (contains(dataDir, backupDir) || contains(backupDir, dataDir)) {
    throw new Error(
      `DATA_DIR (${dataDir}) and BACKUP_DIR (${backupDir}) must be separate folders, and neither may contain the other`,
    );
  }
}

export interface AppConfig {
  port: number;
  dataDir: string;
  /** Where the nightly backup goes. Undefined turns the backup off. */
  backupDir?: string;
  nodeEnv: 'development' | 'test' | 'production';
  dbPath: string;
  fileRoot: string;
  auth: {
    initialUsername?: string;
    initialPassword?: string;
    recoverUsername?: string;
    recoverPassword?: string;
  };
}

export function loadConfig(env: NodeJS.ProcessEnv | Record<string, string | undefined>): AppConfig {
  const parsed = EnvSchema.parse(env);
  const backupDir = unlessEmpty(parsed.BACKUP_DIR);
  if (backupDir) assertSeparate(parsed.DATA_DIR, backupDir);
  return {
    port: parsed.PORT,
    dataDir: parsed.DATA_DIR,
    backupDir,
    nodeEnv: parsed.NODE_ENV,
    dbPath: path.posix.join(parsed.DATA_DIR, 'db', 'receipts.db'),
    fileRoot: path.posix.join(parsed.DATA_DIR, 'file'),
    auth: {
      initialUsername: unlessEmpty(parsed.DMS_INITIAL_USERNAME),
      initialPassword: unlessEmpty(parsed.DMS_INITIAL_PASSWORD),
      recoverUsername: unlessEmpty(parsed.DMS_RECOVER_USERNAME),
      recoverPassword: unlessEmpty(parsed.DMS_RECOVER_PASSWORD),
    },
  };
}
