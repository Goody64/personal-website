// Builds every app twice from the same source:
//   dist/site         all apps combined under their paths (what is deployed today)
//   dist/apps/<app>   each app alone, ready for its own domain
//
// --offline     ignore Supabase settings, so the build cannot reach any database (the default)
// --local       only accept a Supabase URL on this machine
// --production  fail if the Supabase settings are missing, and leave out apps
//               marked "published": false in apps.json along with links to them
import { existsSync, readdirSync } from 'node:fs';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEXT = new Set(['.html', '.js', '.webmanifest', '.txt']);
const PUBLISHABLE = new Set([...TEXT, '.css', '.svg', '.png', '.jpg', '.ico']);
// Written by the build, so any local copy in the source folders is ignored.
const GENERATED = new Set(['admin-config.js', 'travel-config.js', 'travel-owner-config.js']);

export function readSupabase(env, mode = 'offline') {
  if (mode === 'offline') return null;
  const { SUPABASE_URL: url, SUPABASE_ANON_KEY: anonKey } = env;
  if (!url || !anonKey) throw new Error(`SUPABASE_URL and SUPABASE_ANON_KEY are required for --${mode}`);
  if (mode === 'local' && !['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) {
    throw new Error('--local only accepts a Supabase URL on this machine');
  }
  return { url, anonKey };
}

/** The folder to build into. It is cleared first, so it must be new, empty or an earlier build. */
export function outputDir(dir = 'dist') {
  const out = path.resolve(ROOT, dir);
  const isBuild = !existsSync(out) || !readdirSync(out).length || existsSync(path.join(out, 'site/index.html'));
  if (!isBuild || `${ROOT}${path.sep}`.startsWith(out.endsWith(path.sep) ? out : out + path.sep)) {
    throw new Error(`${out} is not a build folder, so it will not be cleared`);
  }
  return out;
}

function configFiles(app, supabase, env) {
  const js = (value) => JSON.stringify(value);
  const client = `const SUPABASE_CONFIG = ${js(supabase)};\n`;
  if (app === 'life') {
    return { 'js/admin-config.js': `${client}const SIGNUP_ACCESS_KEY = ${js(env.SIGNUP_ACCESS_KEY || '')};\n` };
  }
  if (app === 'travel') {
    return {
      'js/travel-config.js': client,
      'js/travel-owner-config.js':
        `window.TRAVEL_OWNER_EMAIL = ${js((env.TRAVEL_OWNER_EMAIL || '').toLowerCase())};\n` +
        `window.TRAVEL_OWNER_ID = ${js(env.TRAVEL_OWNER_ID || '')};\n`,
    };
  }
  return {};
}

async function listFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true });
  return entries
    .filter((e) => e.isFile() && e.name !== '.DS_Store' && !GENERATED.has(e.name))
    .map((e) => path.relative(dir, path.join(e.parentPath, e.name)));
}

/** Adds the app's service worker, with the page and the names of the files it keeps. */
const serviceWorker = (app, version) => ({
  name: 'service-worker',
  enforce: 'post', // after the page itself is there
  async generateBundle(_options, bundle) {
    const { 'index.html': page, ...files } = bundle;
    const names = Object.keys(files).map((file) => `./${file}`);
    const source = (await readFile(path.join(ROOT, 'apps', app, 'sw.js'), 'utf8'))
      .replace("'__PAGE__'", () => JSON.stringify(page.source))
      .replace("'__FILES__'", () => JSON.stringify(names))
      .replace('__BUILD__', version);
    this.emitFile({ type: 'asset', fileName: 'sw.js', source });
  },
});

/** Builds an app written in TypeScript and React. Works under any path, so both copies are the same. */
async function buildWithVite({ app, out, version, supabase }) {
  // Loaded here because the deploy has no packages installed. Publishing a Vite app needs `npm ci` there.
  const { build: viteBuild } = await import('vite');
  await viteBuild({
    root: path.join(ROOT, 'apps', app),
    configFile: false,
    envDir: false, // settings only come from `supabase`, which has already been checked
    publicDir: path.join(ROOT, 'shared'),
    base: './',
    plugins: [serviceWorker(app, version)],
    define: { __SUPABASE__: JSON.stringify(supabase) },
    build: { outDir: out, emptyOutDir: true },
    logLevel: 'warn',
  });
}

async function buildApp({ app, out, links, hidden, version, supabase, env }) {
  const src = path.join(ROOT, 'apps', app);
  await cp(path.join(ROOT, 'shared/assets'), path.join(out, 'assets'), { recursive: true });
  for (const file of await listFiles(src)) {
    const ext = path.extname(file);
    if (!PUBLISHABLE.has(ext)) throw new Error(`apps/${app}/${file} is not a publishable file type`);
    const target = path.join(out, file);
    await mkdir(path.dirname(target), { recursive: true });
    if (!TEXT.has(ext)) {
      await cp(path.join(src, file), target);
      continue;
    }
    let text = (await readFile(path.join(src, file), 'utf8'))
      .replaceAll('__BUILD__', version)
      .replace(/[ \t]*<a href="\{\{([A-Z]+)_URL\}\}"[^>]*>.*?<\/a>\n?/gs, (match, name) =>
        hidden.includes(name.toLowerCase()) ? '' : match,
      )
      .replace(/\{\{([A-Z]+)_URL\}\}/g, (match, name) => {
        const link = links[name.toLowerCase()];
        if (!link) throw new Error(`Unknown link ${match} in apps/${app}/${file}`);
        return link;
      });
    if (ext === '.html') text = text.replace(/(<script src="js\/[\w-]+\.js)"/g, `$1?v=${version}"`);
    await writeFile(target, text);
  }
  for (const [file, text] of Object.entries(configFiles(app, supabase, env))) {
    await writeFile(path.join(out, file), text);
  }
}

/** @param {{ mode?: string, env?: Record<string, string | undefined> }} [options] */
export async function build({ mode, env = process.env } = {}) {
  const supabase = readSupabase(env, mode);
  const version = env.GITHUB_SHA || String(Date.now());
  const all = Object.entries(JSON.parse(await readFile(path.join(ROOT, 'apps.json'), 'utf8')));
  const isHidden = ([, a]) => mode === 'production' && a.published === false;
  const hidden = all.filter(isHidden).map(([name]) => name);
  const apps = Object.fromEntries(all.filter((entry) => !isHidden(entry)));
  const dist = outputDir(process.env.DIST_DIR);
  const linksBy = (key) => Object.fromEntries(Object.entries(apps).map(([name, a]) => [name, a[key]]));
  await rm(dist, { recursive: true, force: true });
  for (const [app, { path: mount, vite }] of Object.entries(apps)) {
    const shared = { app, hidden, version, supabase, env };
    const buildOne = vite ? buildWithVite : buildApp;
    await buildOne({ ...shared, out: path.join(dist, 'site', mount), links: linksBy('path') });
    await buildOne({ ...shared, out: path.join(dist, 'apps', app), links: linksBy('domain') });
  }
  await cp(path.join(ROOT, 'CNAME'), path.join(dist, 'site/CNAME'));
  return { apps: Object.keys(apps), supabase: !!supabase };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const mode = ['offline', 'local', 'production'].find((m) => process.argv.includes(`--${m}`));
  const result = await build({ mode });
  console.log(`Built ${result.apps.join(', ')} (Supabase ${result.supabase ? 'configured' : 'off'})`);
}
