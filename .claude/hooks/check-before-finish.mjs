// Sends Claude back to fix failing checks when it stops with uncommitted changes.
import { execFileSync, spawnSync } from 'node:child_process';
import { text } from 'node:stream/consumers';

const alreadySentBack = JSON.parse(await text(process.stdin)).stop_hook_active;
const changed = execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim();

if (changed && !alreadySentBack) {
  const check = spawnSync('npm', ['run', '--silent', 'check'], { encoding: 'utf8' });
  if (check.status !== 0) {
    console.error(`npm run check failed. Fix it, or say why not.\n${check.stdout}${check.stderr}`);
    process.exitCode = 2;
  }
}
