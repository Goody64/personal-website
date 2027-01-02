// Sign-in and sync tests. Needs the local test database: npm run db
import base from './playwright.config.js';

const port = 4198;

export default {
  ...base,
  testDir: 'tests-db',
  outputDir: 'test-results-db',
  workers: 1, // every test signs in as the same user
  use: { ...base.use, actionTimeout: 10_000, baseURL: `http://localhost:${port}` },
  webServer: {
    command: 'node scripts/dev.mjs',
    // Its own build folder, so both test suites can run at the same time.
    env: { PORT: String(port), DIST_DIR: 'dist-db' },
    url: `http://localhost:${port}/`,
    reuseExistingServer: false,
  },
};
