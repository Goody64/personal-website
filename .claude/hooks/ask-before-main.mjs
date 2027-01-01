// Asks the user before Claude runs a command that puts code on `main`, which deploys.
import { execFileSync } from 'node:child_process';
import { text } from 'node:stream/consumers';

const command = JSON.parse(await text(process.stdin)).tool_input?.command ?? '';

const pushes = [...command.matchAll(/\bgit\b[^;&|\n]*\bpush\b([^;&|\n]*)/g)].map((m) => m[1]);
const namesMain = (args) => /(^|[\s:/+'"])(main|master)(?=$|[\s'"])|--(all|mirror)\b/.test(args);
// `git push` and `git push origin` send the current branch.
const sendsCurrent = (args) =>
  /\bHEAD\b(?!:)/.test(args) || args.split(/\s+/).filter((a) => a && !a.startsWith('-')).length < 2;
const onMain = () =>
  /^(main|master)$/.test(execFileSync('git', ['branch', '--show-current'], { encoding: 'utf8' }).trim());

const merges = /\bgh\b[^;&|\n]*\bpr\s+merge\b/.test(command);
if (merges || pushes.some((args) => namesMain(args) || (sendsCurrent(args) && onMain()))) {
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
