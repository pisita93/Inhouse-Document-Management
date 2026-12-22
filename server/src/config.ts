import { z } from 'zod';
import path from 'node:path';

const EnvSchema = z.object({
  PORT: z.coerce.number().int().positive().default(5900),
  DATA_DIR: z.string().min(1, 'DATA_DIR is required'),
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

export interface AppConfig {
  port: number;
  dataDir: string;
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
  return {
    port: parsed.PORT,
    dataDir: parsed.DATA_DIR,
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
