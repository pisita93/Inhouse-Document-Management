import { request, type FullConfig } from '@playwright/test';
import path from 'node:path';

/** The first account, which the server creates from the DMS_INITIAL_* variables. */
export const E2E_USERNAME = 'e2e';
export const E2E_PASSWORD = 'e2e-password';

/** The signed-in cookie every spec starts with, one per server. Ignored by git. */
export const STORAGE_STATE = path.resolve(`e2e/.auth/state-${process.env.E2E_PORT ?? '5900'}.json`);

export default async function globalSetup(config: FullConfig): Promise<void> {
  const context = await request.newContext({ baseURL: config.projects[0]!.use.baseURL });
  const res = await context.post('/api/auth/sign-in', {
    data: { username: E2E_USERNAME, password: E2E_PASSWORD },
  });
  if (!res.ok()) {
    throw new Error(`e2e sign-in failed: ${res.status()} ${await res.text()}`);
  }
  await context.storageState({ path: STORAGE_STATE });
  await context.dispose();
}
