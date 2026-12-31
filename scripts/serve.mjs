// Static file server for local use only.
//   http://localhost:PORT/          the combined site (every app under its path)
//   http://<app>.localhost:PORT/    one app alone at its own root, as on its own domain
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

async function resolveFile(root, pathname) {
  const file = path.join(root, pathname);
  if (file !== root && !file.startsWith(root + path.sep)) return null;
  try {
    const info = await stat(file);
    if (!info.isDirectory()) return { file };
    if (!pathname.endsWith('/')) return { redirect: pathname + '/' };
    await stat(path.join(file, 'index.html'));
    return { file: path.join(file, 'index.html') };
  } catch {
    return null;
  }
}

export function serve({ site, apps, port }) {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      const app = (req.headers.host || '').match(/^([a-z]+)\.localhost(:|$)/)?.[1];
      const root = path.resolve(app && apps ? path.join(apps, app) : site);
      const found = await resolveFile(root, decodeURIComponent(url.pathname));
      if (found?.redirect !== undefined) {
        res.writeHead(301, { Location: found.redirect + url.search }).end();
        return;
      }
      if (!found) {
        res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
        return;
      }
      const body = await readFile(found.file);
      res.writeHead(200, {
        'Content-Type': TYPES[path.extname(found.file)] || 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      res.end(body);
    } catch {
      res.writeHead(400).end();
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, 'localhost', () => resolve(server));
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 4173);
  await serve({ site: process.env.SITE_ROOT || 'dist/site', apps: process.env.APPS_ROOT || 'dist/apps', port });
  console.log(`Serving http://localhost:${port}/`);
}
