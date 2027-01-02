import { defineConfig } from '@playwright/test';

const port = 4199;

export default defineConfig({
  testDir: 'tests',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: `http://localhost:${port}`,
    // Use the installed Chrome locally; CI installs its own Chromium.
    channel: process.env.CI ? undefined : 'chrome',
    viewport: { width: 390, height: 844 },
  },
  webServer: {
    command: 'node scripts/serve.mjs',
    env: { PORT: String(port), SITE_ROOT: 'dist-test/site', APPS_ROOT: 'dist-test/apps' },
    url: `http://localhost:${port}/`,
    reuseExistingServer: false,
  },
});
