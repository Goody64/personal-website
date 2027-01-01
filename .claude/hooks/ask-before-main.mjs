// Asks the user before Claude runs a command that puts code on `main`, which deploys.
import { execFileSync } from 'node:child_process';
import { text } from 'node:stream/consumers';

const input = JSON.parse(await text(process.stdin)).tool_input?.command ?? '';
const command = input.replace(/\\\n/g, ' ');

const pushes = [...command.matchAll(/\bgit\b[^;&|\n]*\bpush\b([^;&|\n]*)/g)].map((m) => m[1]);
// Names main, sends every branch, or hides the branch name in a variable.
const mayNameMain = (args) => /(^|[\s:/+'"])(main|master)(?=$|[\s'"])|--(all|mirror)\b|\$/.test(args);
const switchesToMain = /\bgit\b[^;&|\n]*\b(checkout|switch)\s+(-\S+\s+)*(main|master)\b/.test(command);
const onMain = () => {
  try {
    const branch = execFileSync('git', ['branch', '--show-current'], { encoding: 'utf8' });
    return /^(main|master)$/.test(branch.trim());
  } catch {
    return true; // Not in a repository, so the branch is unknown.
  }
};

const pushesMain = pushes.length && (pushes.some(mayNameMain) || switchesToMain || onMain());
const mergesOnGitHub =
  /\bgh\b[^;&|\n]*\bpr\s+merge\b/.test(command) ||
  /\bgh\s+api\b[^;&|\n]*(\/merges?\b|refs\/heads\/(main|master)\b)/.test(command);

if (pushesMain || mergesOnGitHub) {
  console.log(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'ask',
        permissionDecisionReason: 'This puts code on main, which publishes the live site.',
      },
    }),
  );
}
