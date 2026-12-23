import { loadConfig } from './config.js';
import { logger } from './logger.js';
import { startServer } from './start.js';

function exitWithError(err: unknown): void {
  logger.fatal({ err }, err instanceof Error ? err.message : 'startup failed');
  process.exit(1);
}

async function main(): Promise<void> {
  const cfg = loadConfig(process.env);
  logger.info({ port: cfg.port, dataDir: cfg.dataDir }, 'starting');
  const { stop } = await startServer(cfg, {
    testResetEnabled: process.env.E2E_RESET_ENABLED === '1',
  });

  for (const sig of ['SIGINT', 'SIGTERM'] as const) {
    process.on(sig, () => {
      logger.info({ sig }, 'shutting down');
      stop().then(() => process.exit(0), exitWithError);
    });
  }
}

main().catch(exitWithError);
