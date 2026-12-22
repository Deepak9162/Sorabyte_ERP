import { defineConfig, devices } from '@playwright/test';
import process from 'node:process';

const apiBase = 'http://127.0.0.1:5003';
const webBase = 'http://127.0.0.1:5176';

export default defineConfig({
  testDir: './phase05_13',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60000,
  reporter: [['list'], ['html', { outputFolder: 'artifacts/phase05_13-report', open: 'never' }]],
  outputDir: 'artifacts/phase05_13-results',
  use: {
    baseURL: webBase,
    browserName: 'chromium',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    ...devices['Desktop Chrome'],
  },
  webServer: [
    {
      command: 'node ../backend/scripts/phase05_13_fee_collection_e2e_server.js',
      url: apiBase + '/__e2e__/health',
      cwd: '..',
      reuseExistingServer: false,
      timeout: 45000,
      env: {
        PHASE_05_13_API_PORT: '5003',
        PHASE_05_13_MONGO_URI: process.env.PHASE_05_13_MONGO_URI || '',
        PHASE_05_13_MONGO_PORT: process.env.PHASE_05_13_MONGO_PORT || '27038',
        PHASE_05_13_ALLOW_ISOLATED_WRITES: process.env.PHASE_05_13_ALLOW_ISOLATED_WRITES || '',
        PHASE_05_13_APPROVAL_ID: process.env.PHASE_05_13_APPROVAL_ID || '',
        PHASE_05_13_TEST_ADMIN_EMAIL: process.env.PHASE_05_13_TEST_ADMIN_EMAIL || '',
        PHASE_05_13_TEST_ADMIN_PASSWORD: process.env.PHASE_05_13_TEST_ADMIN_PASSWORD || '',
        JWT_SECRET: process.env.PHASE_05_13_JWT_SECRET || '',
        NODE_ENV: 'test',
        FEE_V2_FINANCIAL_WRITES_ENABLED: process.env.FEE_V2_FINANCIAL_WRITES_ENABLED || '',
        FEE_V2_PAYMENTS_ENABLED: process.env.FEE_V2_PAYMENTS_ENABLED || '',
        FEE_V2_RELIEF_WRITES_ENABLED: process.env.FEE_V2_RELIEF_WRITES_ENABLED || '',
      },
    },
    {
      command: 'npm run dev -- --host 127.0.0.1 --port 5176 --strictPort',
      url: webBase,
      cwd: '..',
      reuseExistingServer: false,
      timeout: 60000,
      env: { VITE_API_BASE_URL: apiBase + '/api' },
    },
  ],
});
