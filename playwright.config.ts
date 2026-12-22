import { defineConfig } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { E2E_PASSWORD, E2E_USERNAME, STORAGE_STATE } from './e2e/global-setup';

// Set another port to run two browsers side by side, each with its own server.
const port = process.env.E2E_PORT ?? '5900';
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'receipts-e2e-'));
fs.mkdirSync(path.join(dataDir, 'db'), { recursive: true });
fs.mkdirSync(path.join(dataDir, 'file'), { recursive: true });
const backupDir = fs.mkdtempSync(path.join(os.tmpdir(), 'receipts-e2e-backup-'));

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  globalSetup: './e2e/global-setup.ts',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: 'retain-on-failure',
    storageState: STORAGE_STATE,
  },
  webServer: {
    command: 'node server/dist/server/src/index.js',
    url: `http://127.0.0.1:${port}/api/health`,
    env: {
      DATA_DIR: dataDir,
      BACKUP_DIR: backupDir,
      PORT: port,
      NODE_ENV: 'production',
      LOG_LEVEL: 'warn',
      E2E_RESET_ENABLED: '1',
      DMS_INITIAL_USERNAME: E2E_USERNAME,
      DMS_INITIAL_PASSWORD: E2E_PASSWORD,
    },
    timeout: 30000,
    reuseExistingServer: false,
  },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'firefox', use: { browserName: 'firefox' } },
  ],
});
