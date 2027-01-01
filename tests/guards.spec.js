import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test, expect } from '@playwright/test';
import { ESLint } from 'eslint';

const hook = resolve('.claude/hooks/ask-before-main.mjs');

function repoOn(branch) {
  const dir = mkdtempSync(join(tmpdir(), 'guard-'));
  if (branch) execFileSync('git', ['init', '-q', '-b', branch, dir]);
  return dir;
}

function asks(command, branch = 'feature') {
  const input = JSON.stringify({ tool_input: { command } });
  const run = spawnSync('node', [hook], { input, encoding: 'utf8', cwd: repoOn(branch) });
  expect(run.status, run.stderr).toBe(0);
  return run.stdout.includes('"ask"');
}

test('Claude must ask before putting code on main', () => {
  for (const command of [
    'git push origin main',
    'git push origin HEAD:main',
    'git push origin +feature:refs/heads/main',
    'git -C /some/repo push --force origin main',
    'npm test && git push origin main',
    'git push --all',
    'gh pr merge 3 --squash',
    'git checkout main && git merge feature && git push',
    'git switch main; git push',
    'git checkout -q main && git push',
    'git push \\\n origin main',
    'git push origin \\\n main',
    'gh pr \\\n merge 1',
    'gh api -X PUT repos/o/r/pulls/1/merge',
    'gh api -X PATCH repos/o/r/git/refs/heads/main -f sha=abc',
    'B=main; git push origin HEAD:$B',
  ]) {
    expect(asks(command), command).toBe(true);
  }
  expect(asks('git push', 'main')).toBe(true);
  expect(asks('git push origin HEAD', 'main')).toBe(true);
  expect(asks('git push origin 2>&1', 'main')).toBe(true);
  expect(asks('git push -o x origin', 'main')).toBe(true);
  expect(asks('git push origin feature', null), 'outside a repository').toBe(true);
});

test('Claude can push other branches without asking', () => {
  for (const command of [
    'git push',
    'git push -u origin feature',
    'git push origin maintenance',
    'git push origin fix-main-menu',
    'git log main',
    'git checkout -b feature main',
    'gh pr view 1',
    'gh api repos/o/r/pulls/1',
  ]) {
    expect(asks(command), command).toBe(false);
  }
});

test('a broken main check stops the command instead of letting it through', () => {
  const settings = JSON.parse(readFileSync('.claude/settings.json', 'utf8'));
  const [check] = settings.hooks.PreToolUse[0].hooks;
  expect(check.onFailure).toBe('block');
});

test('Claude must ask before anything that cannot be undone, and cannot read secrets', () => {
  const { permissions } = JSON.parse(readFileSync('.claude/settings.json', 'utf8'));
  expect(permissions.ask).toEqual(
    expect.arrayContaining([
      'Bash(git reset --hard *)',
      'Bash(git clean *)',
      'Bash(supabase db push *)',
      'Bash(supabase * --linked)',
      'mcp__*__apply_migration',
      'mcp__*__execute_sql',
      'mcp__*__buy_*',
    ]),
  );
  expect(permissions.deny).toEqual(expect.arrayContaining(['Read(.env)', 'Read(admin-config.js)']));
});

const BAD = {
  'raw HTML': 'el.innerHTML = name;',
  'inserted HTML': 'el.insertAdjacentHTML("beforeend", name);',
  'ignored database result': 'async () => { await db.from("entries").insert(row); };',
  'ignored database error': 'async () => { const { data } = await db.from("entries").select(); use(data); };',
  'long function': `function f() {\n${'use(1);\n'.repeat(61)}}`,
};

for (const [name, code] of Object.entries(BAD)) {
  test(`lint rejects ${name} in new app code`, async () => {
    const [result] = await new ESLint().lintText(code, { filePath: 'apps/life/js/new.js' });
    const rules = result.messages.map((m) => m.ruleId);
    expect(rules).toContain(name === 'long function' ? 'max-lines-per-function' : 'no-restricted-syntax');
  });
}

test('lint accepts a database call that reads its error', async () => {
  const code = 'async () => { const { data, error } = await db.from("entries").select(); };';
  const [result] = await new ESLint().lintText(code, { filePath: 'apps/life/js/new.js' });
  expect(result.messages.map((m) => m.ruleId)).not.toContain('no-restricted-syntax');
});
