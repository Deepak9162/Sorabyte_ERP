import { defineConfig, devices } from '@playwright/test';

const apiBase = 'http://127.0.0.1:5001';
const webBase = 'http://127.0.0.1:5174';

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: 1,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { outputFolder: 'artifacts/html-report', open: 'never' }]],
  outputDir: 'artifacts/test-results',
  use: {
    baseURL: webBase,
    browserName: 'chromium',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    ...devices['Desktop Chrome'],
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'node ../backend/scripts/phase05_11_browser_e2e_server.js',
      url: apiBase + '/__e2e__/health',
      cwd: '..',
      reuseExistingServer: false,
      timeout: 30_000,
      env: {
        PHASE_05_11_API_PORT: '5001',
        PHASE_05_11_MONGO_URI: process.env.PHASE_05_11_MONGO_URI || '',
        PHASE_05_11_TEST_ADMIN_EMAIL: process.env.PHASE_05_11_TEST_ADMIN_EMAIL || '',
        PHASE_05_11_TEST_ADMIN_PASSWORD: process.env.PHASE_05_11_TEST_ADMIN_PASSWORD || '',
        JWT_SECRET: process.env.PHASE_05_11_JWT_SECRET || '',
        NODE_ENV: 'test',
      },
    },
    {
      command: 'npm run dev -- --host 127.0.0.1 --port 5174 --strictPort',
      url: webBase,
      cwd: '..',
      reuseExistingServer: false,
      timeout: 60_000,
      env: { VITE_API_BASE_URL: apiBase + '/api' },
    },
  ],
});
