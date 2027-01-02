import { spawnSync } from 'node:child_process';

export const OWNER = '11111111-1111-4111-8111-111111111111';
export const OTHER = '22222222-2222-4222-8222-222222222222';

/** Runs SQL on the local test database and keeps the result. The test must clean up. */
export function change(input) {
  const args = 'exec -i supabase_db_personal-website psql -U postgres -qAt -v ON_ERROR_STOP=1';
  const run = spawnSync('docker', args.split(' '), { input, encoding: 'utf8' });
  if (run.error) throw run.error;
  if (run.status !== 0) throw new Error(run.stderr);
  return run.stdout.trim().split('\n');
}

/** Runs SQL on the local test database, then undoes it. Returns the output lines. */
export const tryOut = (sql) => change(`BEGIN;\n${sql}\nROLLBACK;`);

/** SQL that makes the following statements run as a signed-in user, as the app does. */
export const as = (user) => `RESET ROLE;
  SET LOCAL request.jwt.claims = '{"sub":"${user}","role":"authenticated"}';
  SET LOCAL ROLE authenticated;`;
