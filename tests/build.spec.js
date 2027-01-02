import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { cp, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { outputDir, readSupabase } from '../scripts/build.mjs';

const live = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_ANON_KEY: 'k' };

test('local and offline builds cannot reach a hosted database', () => {
  expect(readSupabase(live, 'offline')).toBeNull();
  expect(readSupabase(live, undefined)).toBeNull();
  expect(() => readSupabase(live, 'local')).toThrow(/this machine/);
  expect(readSupabase({ ...live, SUPABASE_URL: 'http://127.0.0.1:54321' }, 'local').url).toContain('127.0.0.1');
});

test('production build refuses to run without a database', () => {
  expect(() => readSupabase({}, 'production')).toThrow(/required/);
});

test('the build never clears a folder it did not make', () => {
  for (const dir of ['.', '..', '/', 'apps', 'tests', process.cwd()]) {
    expect(() => outputDir(dir), dir).toThrow(/not a build folder/);
  }
  expect(outputDir('dist')).toBe(path.resolve('dist'));
  expect(outputDir('/tmp/some-new-build')).toBe('/tmp/some-new-build');
});

test('apps never reach into each other', async () => {
  const apps = (await readdir('apps', { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name);
  const mounts = { life: 'lifelog', travel: 'travel', portfolio: 'portfolio' };
  for (const app of apps) {
    const others = apps.filter((a) => a !== app).map((a) => mounts[a] || a);
    const reach = new RegExp(`(?:src|href)="(?:\\.\\./|/(?:${others.join('|')})/)|from ['"]\\.\\./\\.\\./`);
    for (const f of (await readdir(`apps/${app}`, { recursive: true })).filter((f) => /\.(html|js|tsx?)$/.test(f))) {
      expect(await readFile(`apps/${app}/${f}`, 'utf8'), `${app}/${f}`).not.toMatch(reach);
    }
  }
});

test('only site files are published', async () => {
  const files = await readdir('dist-test', { recursive: true });
  expect(files.filter((f) => /\.(sql|md|toml|ts|json|mjs)$|MANIFEST/.test(f))).toEqual([]);
  for (const f of files.filter((f) => /\.(html|js|webmanifest)$/.test(f))) {
    expect(await readFile(`dist-test/${f}`, 'utf8'), f).not.toMatch(/\{\{[A-Z]+_URL\}\}|__BUILD__/);
  }
});

test('the live site builds without installed packages, as the deploy does, and leaves out unpublished apps', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'deploy-'));
  try {
    for (const item of ['apps', 'shared', 'scripts', 'apps.json', 'CNAME', 'package.json']) {
      await cp(item, path.join(dir, item), { recursive: true, filter: (f) => !/config\.js$/.test(f) });
    }
    execFileSync('node', ['scripts/build.mjs', '--production'], {
      cwd: dir,
      env: { ...process.env, ...live, DIST_DIR: 'dist' },
    });
    const files = await readdir(`${dir}/dist`, { recursive: true });
    expect(files).toContain('site/lifelog/dashboard.html');
    expect(files.filter((f) => /travel|money|(^|\/)log(\/|$)/.test(f))).toEqual([]);
    const home = await readFile(`${dir}/dist/site/index.html`, 'utf8');
    expect(home).not.toMatch(/travel/i);
    expect(home).toContain('#education');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
