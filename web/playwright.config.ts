import { defineConfig, devices } from '@playwright/test'

const baseURL = process.env.E2E_BASE_URL || 'http://localhost:8081'
// CI installs Playwright's bundled Chromium. Windows developers can use the
// locally installed Chrome without downloading another browser.
const channel = process.env.E2E_CHANNEL || (process.platform === 'win32' ? 'chrome' : undefined)
const browser = { ...devices['Desktop Chrome'], ...(channel ? { channel } : {}) }

export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [['github'], ['html', { open: 'never' }]]
    : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL,
    locale: 'tr-TR',
    timezoneId: 'Europe/Istanbul',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'setup',
      testMatch: /auth\.setup\.ts/,
      retries: 0,
      use: { ...browser },
    },
    {
      name: 'owner',
      testMatch: /owner\.spec\.ts/,
      dependencies: ['setup'],
      use: { ...browser, storageState: 'e2e/.auth/owner.json' },
    },
    {
      name: 'operations',
      testMatch: /operations\.spec\.ts/,
      dependencies: ['setup'],
      use: { ...browser, storageState: 'e2e/.auth/owner.json' },
    },
    {
      name: 'technician',
      testMatch: /technician\.spec\.ts/,
      dependencies: ['setup'],
      use: { ...browser, storageState: 'e2e/.auth/technician.json' },
    },
  ],
})
