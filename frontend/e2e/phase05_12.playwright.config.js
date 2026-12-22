import { defineConfig, devices } from '@playwright/test';
import process from 'node:process';
const apiBase = 'http://127.0.0.1:5012';
const webBase = 'http://127.0.0.1:5175';
export default defineConfig({
  testDir: './tests-phase05-12', fullyParallel: false, workers: 1, retries: 0, timeout: 60_000,
  expect: { timeout: 12_000 }, reporter: [['list'], ['html', { outputFolder: 'artifacts/phase05-12-html', open: 'never' }]],
  outputDir: 'artifacts/phase05-12-results',
  use: { baseURL: webBase, browserName: 'chromium', trace: 'retain-on-failure', screenshot: 'only-on-failure', video: 'retain-on-failure', ...devices['Desktop Chrome'] },
  webServer: [
    { command: 'node ../backend/scripts/phase05_12_financial_e2e_server.js', url: apiBase + '/__e2e__/health', cwd: '..', reuseExistingServer: false, timeout: 45_000,
      env: { PHASE_05_12_API_PORT: '5012', PHASE_05_12_APPROVAL_ID: process.env.PHASE_05_12_APPROVAL_ID || '', PHASE_05_12_MONGO_URI: process.env.PHASE_05_12_MONGO_URI || '', PHASE_05_12_TEST_ADMIN_EMAIL: process.env.PHASE_05_12_TEST_ADMIN_EMAIL || '', PHASE_05_12_TEST_ADMIN_PASSWORD: process.env.PHASE_05_12_TEST_ADMIN_PASSWORD || '', PHASE_05_12_JWT_SECRET: process.env.PHASE_05_12_JWT_SECRET || '', JWT_SECRET: process.env.PHASE_05_12_JWT_SECRET || '', NODE_ENV: 'test' } },
    { command: 'npm run dev -- --host 127.0.0.1 --port 5175 --strictPort', url: webBase, cwd: '..', reuseExistingServer: false, timeout: 60_000, env: { VITE_API_BASE_URL: apiBase + '/api' } },
  ],
});
