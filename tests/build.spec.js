import { test, expect } from '@playwright/test';
import { readdir, readFile } from 'node:fs/promises';
import { readSupabase } from '../scripts/build.mjs';

const live = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_ANON_KEY: 'k' };

test('local and offline builds cannot reach a hosted database', () => {
  expect(readSupabase(live, 'offline')).toBeNull();
  expect(() => readSupabase(live, 'local')).toThrow(/this machine/);
  expect(readSupabase({ ...live, SUPABASE_URL: 'http://127.0.0.1:54321' }, 'local').url).toContain('127.0.0.1');
});

test('production build refuses to run without a database', () => {
  expect(() => readSupabase({}, 'production')).toThrow(/required/);
});

test('only site files are published', async () => {
  const files = await readdir('dist', { recursive: true });
  expect(files.filter((f) => /\.(sql|md|toml|ts|json|mjs)$|MANIFEST/.test(f))).toEqual([]);
  for (const f of files.filter((f) => /\.(html|js|webmanifest)$/.test(f))) {
    expect(await readFile(`dist/${f}`, 'utf8'), f).not.toMatch(/\{\{[A-Z]+_URL\}\}|__BUILD__/);
  }
});
