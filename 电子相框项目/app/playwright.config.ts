import { defineConfig } from '@playwright/test'
import path from 'node:path'

export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:7100',
    viewport: { width: 1440, height: 1000 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node server/index.mjs --production --host 127.0.0.1 --port 7100',
    url: 'http://127.0.0.1:7100/api/health',
    reuseExistingServer: false,
    timeout: 30_000,
    env: {
      DATA_DIR: path.resolve('.e2e-data'),
      SEED_SAMPLES: '1',
      ALLOW_SHUTDOWN: 'false',
    },
  },
})
