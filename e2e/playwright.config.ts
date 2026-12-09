import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

// A separate API port, web port and database, so end-to-end runs never touch development data and
// can run while `pnpm dev` is up.
const API_PORT = 4100;
const WEB_PORT = 5174;
const WEB_ORIGIN = `http://localhost:${WEB_PORT}`;
const root = fileURLToPath(new URL('..', import.meta.url));

const apiEnv = {
  NODE_ENV: 'development',
  LOG_LEVEL: 'warn',
  API_PORT: String(API_PORT),
  WEB_ORIGIN,
  DATABASE_URL:
    process.env.E2E_DATABASE_URL ?? 'postgres://collab:collab@localhost:5432/collab_e2e',
  REDIS_URL: process.env.E2E_REDIS_URL ?? 'redis://localhost:6379',
  JWT_ACCESS_SECRET: 'e2e-access-secret-0123456789abcdefghij',
  JWT_REFRESH_SECRET: 'e2e-refresh-secret-0123456789abcdefghi',
  // Every test registers new people from one IP, and documents should be snapshotted quickly.
  RATE_LIMIT_SCALE: '1000',
  COLLAB_EVICT_DELAY_MS: '300',
};

export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: WEB_ORIGIN,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command:
        'node e2e/scripts/ensure-db.mjs && pnpm --filter @collab/api db:migrate && pnpm --filter @collab/api start',
      cwd: root,
      env: apiEnv,
      url: `http://localhost:${API_PORT}/api/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: 'pnpm --filter @collab/web dev',
      cwd: root,
      env: { WEB_PORT: String(WEB_PORT), API_PORT: String(API_PORT) },
      url: WEB_ORIGIN,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
});
