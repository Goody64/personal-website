import { execFileSync, spawnSync } from 'node:child_process';
import { globSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test, expect } from '@playwright/test';
import { ESLint } from 'eslint';
import ts from 'typescript';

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

// The owner turned this check off in .claude/settings.json; it still works if turned back on.
test('the main check asks before putting code on main', () => {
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

test('the main check lets other branches through', () => {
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

const FILES = ['apps/life/js/new.js', 'apps/log/src/new.ts', 'apps/log/src/new.tsx'];
const lint = async (code, filePath) => {
  const [result] = await new ESLint().lintText(code, { filePath });
  return result.messages.map((m) => m.ruleId);
};

const RAW_HTML = {
  'set as HTML': 'el.innerHTML = name;',
  'inserted as HTML': 'el.insertAdjacentHTML("beforeend", name);',
};
for (const [name, code] of Object.entries(RAW_HTML)) {
  test(`lint rejects text ${name} in new app code`, async () => {
    for (const file of FILES) expect(await lint(code, file), file).toContain('no-restricted-syntax');
  });
}

const IGNORED_ERRORS = {
  'ignored result': 'async () => { await db.from("x").insert(row); };',
  'ignored error': 'async () => { const { data } = await db.from("x").select(); use(data); };',
  'result kept whole': 'async () => { const r = await db.from("x").select(); use(r.data); };',
  'data without its error': 'async () => use((await db.from("x").select()).data);',
  'call that is not waited for': 'db.from("x").insert(row);',
  'call marked void': 'void db.from("x").insert(row);',
  'callback that skips the error': 'void db.from("x").select().then(({ data }) => use(data));',
  'ignored upload': 'async () => { await db.storage.from("photos").upload(name, file); };',
  'save in a group': 'async () => { await Promise.all(rows.map((r) => db.from("x").insert(r))); };',
  'save in a list': 'async () => { await Promise.all([db.from("x").insert(a), db.from("y").insert(b)]); };',
  'table kept for later': 'async () => { const t = db.from("x"); await t.insert(row); };',
  'query kept for later': 'async () => { const q = db.from("x").insert(row); await q; };',
  'query assigned for later': 'async () => { let q; q = db.from("x").insert(row); await q; };',
  'optional call': 'async () => { await db?.from("x").insert(row); };',
  'ignored function call': 'async () => { await db.rpc("tidy"); };',
};
for (const [name, code] of Object.entries(IGNORED_ERRORS)) {
  test(`lint rejects a database ${name} in new app code`, async () => {
    for (const file of FILES) expect(await lint(code, file), file).toContain('local/read-db-error');
  });
}

test('lint accepts database calls that read or return the error, and calls that are not the database', async () => {
  const read = 'const { data, error } = await db.from("x").select().eq("a", 1);';
  for (const code of [
    `async () => { ${read} };`,
    `effect(() => { async function load() { ${read} } void load(); }, []);`,
    `run(async () => { ${read} });`,
    `async () => { await Promise.all(xs.map(async (x) => { ${read} })); };`,
    'async () => { let error; ({ error } = await db.from("x").insert(row)); };',
    'async () => { return await db.from("x").select(); };',
    'async () => { return (await db.from("x").insert(row)).error; };',
    'async () => { const results = await Promise.all(rows.map((r) => db.from("x").insert(r))); check(results); };',
    'const load = () => db.from("x").select();',
    'async () => { await caches.delete("x"); };',
    'async () => { await Promise.all(Array.from(list)); };',
  ]) {
    for (const file of FILES) expect(await lint(code, file), code).not.toContain('local/read-db-error');
  }
});

test('lint sees through type casts on database calls', async () => {
  for (const code of [
    'export async function f() { const { data } = (await db.from("x").select()) as R; use(data); }',
    'export async function f() { use((await db.from("x").select())!.data); }',
  ]) {
    expect(await lint(code, FILES[1]), code).toContain('local/read-db-error');
  }
});

test('lint rejects long functions and raw HTML in React', async () => {
  const long = `function f() {\n${'use(1);\n'.repeat(61)}}`;
  for (const file of FILES) expect(await lint(long, file), file).toContain('max-lines-per-function');
  const react = 'export const A = () => <p dangerouslySetInnerHTML={{ __html: name }} />;';
  expect(await lint(react, FILES[2])).toContain('no-restricted-syntax');
});

// Every color name in CSS.
const NAMED = new RegExp(
  `(?<![\\w./-])(${`
  aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown
  burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan
  darkgoldenrod darkgr[ae]y darkgreen darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred
  darksalmon darkseagreen darkslateblue darkslategr[ae]y darkturquoise darkviolet deeppink deepskyblue
  dimgr[ae]y dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gr[ae]y
  green greenyellow honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen
  lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgr[ae]y lightgreen lightpink
  lightsalmon lightseagreen lightskyblue lightslategr[ae]y lightsteelblue lightyellow lime limegreen linen
  magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue
  mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite
  navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred
  papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown
  salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategr[ae]y snow springgreen steelblue
  tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen
`
    .trim()
    .split(/\s+/)
    .join('|')})(?![\\w./-])`,
  'i',
);
const TAKES_COLOR = /^--|(color|shadow|fill|stroke)$|^(background|border|outline|text-?decoration|column-?rule)/i;

/** Each name and value set in a stylesheet, or in a component's props, objects and constants. */
function settings(file, code) {
  if (file.endsWith('.css')) {
    const rules = code.replace(/\/\*.*?\*\//gs, '').matchAll(/([\w-]+)\s*:([^;{}]*)/g);
    return [...rules].map(([, name, value]) => [name, value]);
  }
  const found = [];
  const visit = (node, name) => {
    if (ts.isStringLiteral(node) || ts.isTemplateLiteralToken(node)) found.push([name, node.text]);
    if (ts.isNumericLiteral(node)) found.push([name, `${node.text}px`]);
    if (ts.isPropertyAssignment(node) || ts.isJsxAttribute(node) || ts.isVariableDeclaration(node)) {
      const set = node.name.getText().replace(/['"]/g, '');
      if (node.initializer) visit(node.initializer, set);
    } else if (ts.isConditionalExpression(node)) {
      // What is compared is not what is set.
      for (const value of [node.whenTrue, node.whenFalse]) visit(value, name);
    } else ts.forEachChild(node, (child) => visit(child, name));
  };
  visit(ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true), '');
  return found;
}

/** Whether any shadow in the list has a blur, which is its third length. */
function blurred(shadows) {
  const layers = shadows.replace(/\([^()]*\)/g, '').split(',');
  return layers.some((layer) => parseFloat(layer.match(/(?<![\w#.-])-?[\d.]+\w*/g)?.[2] ?? '0') > 0);
}

/** What a new app's interface code breaks in DESIGN.md. */
function designProblems(file, code) {
  const problems = [];
  const colors = /#[\da-f]{3,8}\b|\b(rgb|hsl|oklch|oklab|lab|lch|color)a?\(|light-dark\(/i;
  const set = settings(file, code);
  const named = set.some(([name, value]) => TAKES_COLOR.test(name) && NAMED.test(value));
  if (!file.endsWith('tokens.css') && (named || colors.test(code))) problems.push('color outside tokens.css');
  if (/gradient\(/.test(code)) problems.push('gradient');
  const glows = set.some(([name, value]) => /shadow$/i.test(name) && blurred(value));
  if (glows || /backdrop-filter|blur\(|text-shadow/.test(code)) problems.push('blur or glow');
  for (const [name, value] of set) {
    const [, size, unit] = (/font(-?size)?$/i.test(name) && value.match(/([\d.]+)(px|r?em)/)) || [];
    if (Number(size) * (unit === 'px' ? 1 : 16) < 13) problems.push('text under 13px');
  }
  return problems;
}

test('the design check catches each banned thing', () => {
  const found = (code) => designProblems('style.css', code);
  expect(found('a { color: #fff; }')).toEqual(['color outside tokens.css']);
  expect(found('a { color: rgb(0 0 0); }')).toEqual(['color outside tokens.css']);
  expect(found('a { background: linear-gradient(var(--a), var(--b)); }')).toEqual(['gradient']);
  expect(found('a { backdrop-filter: blur(4px); }')).toEqual(['blur or glow']);
  expect(found('a { font-size: 0.75rem; }')).toEqual(['text under 13px']);
  expect(found('a { font: 12px/1.4 system-ui; }')).toEqual(['text under 13px']);
  expect(found('a { color: var(--ink); font-size: 0.875rem; }')).toEqual([]);
});

const DESIGN_BREAKS = [
  ['style.css', 'a { box-shadow: 0 0 8px var(--ink); }', 'blur or glow'],
  ['style.css', 'a { box-shadow: 0 0 0 3px var(--paper), inset 0 2px 0.5rem var(--ink); }', 'blur or glow'],
  ['New.tsx', "<p style={{ boxShadow: '0 0 8px var(--ink)' }} />", 'blur or glow'],
  ['style.css', 'a { color: red; }', 'color outside tokens.css'],
  ['style.css', 'a { border: 1px solid RebeccaPurple; }', 'color outside tokens.css'],
  ['style.css', 'a { --accent: tomato; }', 'color outside tokens.css'],
  ['New.tsx', "<p style={{ color: on ? 'var(--ink)' : 'red' }} />", 'color outside tokens.css'],
  ['New.tsx', '<path fill="red" />', 'color outside tokens.css'],
  ['New.tsx', '<p style={{ fontSize: 12 }} />', 'text under 13px'],
  ['New.tsx', "<p style={{ fontSize: big ? '1rem' : '0.75rem' }} />", 'text under 13px'],
];
for (const [file, code, problem] of DESIGN_BREAKS) {
  test(`the design check catches ${problem} in ${code}`, () => {
    expect(designProblems(file, code)).toEqual([problem]);
  });
}

test('the design check accepts hard shadows, color keywords, and color words that are not colors', () => {
  for (const [file, code] of [
    ['style.css', 'a { box-shadow: 0 0 0 3px var(--paper), 0 2px var(--ink); }'],
    ['style.css', 'a { color: inherit; background: transparent; outline-color: currentColor; }'],
    ['style.css', '/* One color: black */ .red:hover .tan { color: var(--red); background: none; }'],
    ['tokens.css', ':root { --ink: black; }'],
    ['New.tsx', '<p title="Color: red" className="red">Color: red</p>'],
    ['New.tsx', '<path stroke="currentColor" className="red" />'],
    ['New.tsx', "const names = { red: 'Red wine', title: 'red', color: 'watch' };"],
    ['New.tsx', "<p style={{ color: kind === 'red' ? 'inherit' : 'var(--ink)' }} />"],
    ['New.tsx', '<p style={{ fontSize: count > 5 ? 20 : 14, flexGrow: 1 }} />'],
  ]) {
    expect(designProblems(file, code), code).toEqual([]);
  }
});

test('new apps follow DESIGN.md', () => {
  const files = globSync('apps/log/src/**/*.{css,tsx}');
  expect(files.length).toBeGreaterThan(5);
  for (const file of files) expect(designProblems(file, readFileSync(file, 'utf8')), file).toEqual([]);
});
