import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { previousCodeChecksPassed } from './ci-previous-head.mjs';

const validSha = value => /^[a-f0-9]{40}$/.test(value ?? '') && !/^0+$/.test(value);
const records = output => {
  if (output && !output.endsWith('\0')) throw new Error('Incomplete Git path inventory');
  return output.split('\0').filter(Boolean);
};

// Compare the tree actually checked out by Actions. PR heads alone do not
// identify the synthetic merge (or its base), so never reuse incremental PR CI.
export function changedFiles(env, run = execFileSync, passed = previousCodeChecksPassed) {
  const git = args => run('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  const tree = () => ({ files: records(git(['ls-tree', '-r', '--name-only', '-z', 'HEAD'])), checkAll: true });
  const diff = (base, head) => ({
    files: records(git(['diff', '--name-only', '--no-renames', '-z', base, head, '--'])), checkAll: false,
  });
  try {
    if (env.GITHUB_EVENT_NAME === 'pull_request') {
      if (!validSha(env.GITHUB_SHA)) return tree();
      const parents = git(['rev-list', '--parents', '-n', '1', 'HEAD']).trim().split(/\s+/);
      if (parents.length !== 3 || parents[0] !== env.GITHUB_SHA ||
          parents[2] !== env.GITHUB_HEAD_SHA || !parents.every(validSha)) return tree();
      return diff(parents[1], parents[0]);
    }
    if (env.GITHUB_EVENT_NAME === 'push') {
      const before = env.GITHUB_BEFORE_SHA;
      const head = env.GITHUB_SHA;
      if (!validSha(before) || !validSha(head)) return tree();
      git(['merge-base', '--is-ancestor', before, head]);
      if (!passed(env, before)) return tree();
      return diff(before, head);
    }
    // Manual, scheduled and unknown events have no proven previous event head.
    // A documentation-only final commit must not narrow their code checks.
    return tree();
  } catch {
    // Missing history, force pushes and API uncertainty widen the check. A
    // failed tree listing still throws: unknown files must never mean no code.
    return tree();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.stdout.write(JSON.stringify(changedFiles(process.env)));
}
