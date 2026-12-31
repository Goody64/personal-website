// Sign-in and sync tests. Needs the local test database: npm run db
import base from './playwright.config.js';

const port = 4198;

export default {
  ...base,
  testDir: 'tests-db',
  use: { ...base.use, baseURL: `http://localhost:${port}` },
  webServer: {
    command: 'node scripts/dev.mjs',
    env: { PORT: String(port) },
    url: `http://localhost:${port}/`,
    reuseExistingServer: false,
  },
};
