// Runs the whole site locally and rebuilds when a file changes (refresh to see it).
// Uses the local test database when it is running (`npm run db`); otherwise the
// apps run without one. It can never use the hosted database.
import { execFile } from 'node:child_process';
import { watch } from 'node:fs';
import { promisify } from 'node:util';
import { build } from './build.mjs';
import { serve } from './serve.mjs';

async function localSupabase() {
  try {
    const { stdout } = await promisify(execFile)('supabase', ['status', '-o', 'env']);
    const read = (name) => stdout.match(new RegExp(`^${name}="?([^"\\n]+)"?$`, 'm'))?.[1];
    const url = read('API_URL');
    const anonKey = read('ANON_KEY');
    return url && anonKey ? { SUPABASE_URL: url, SUPABASE_ANON_KEY: anonKey } : null;
  } catch {
    return null;
  }
}

const port = Number(process.env.PORT || 4173);
const env = await localSupabase();
const run = () => build(env ? { mode: 'local', env } : { mode: 'offline' });

await run();
const dist = process.env.DIST_DIR || 'dist';
await serve({ site: `${dist}/site`, apps: `${dist}/apps`, port });

let timer;
let queue = Promise.resolve();
for (const dir of ['apps', 'shared']) {
  watch(dir, { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      queue = queue.then(run).then(
        () => console.log('Rebuilt'),
        (e) => console.error(e.message),
      );
    }, 150);
  });
}

console.log(`Database: ${env ? 'local test database' : 'off (start it with npm run db)'}
Whole site: http://localhost:${port}/
One app:    http://travel.localhost:${port}/  http://life.localhost:${port}/`);
