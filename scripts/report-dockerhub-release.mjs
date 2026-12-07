import { appendFileSync } from 'node:fs';
import { githubRecoveryApi, reportReleaseLine } from './release-recovery-api.mjs';
import { confirmExactRelease } from './read-exact-release.mjs';
import { readLatestStableRelease, stableVersionTag } from './select-stable-release.mjs';

const title = 'Docker Hub release mirror recovery';
const { GITHUB_REPOSITORY: repository, GITHUB_SERVER_URL: server, GITHUB_RUN_ID: runId,
  GITHUB_OUTPUT: output, RELEASE_VERSION: version, RELEASE_COMMIT: sha, DOCKERHUB_IMAGE: image } = process.env;
const tag = `v${version}`;
const [command] = process.argv.slice(2);
const { api, pages, requireTag } = githubRecoveryApi();

if (!stableVersionTag.test(tag) || !/^[0-9a-f]{40}$/.test(sha)) {
  throw new Error('Docker Hub mirror requires an exact version and audited tag SHA');
}

if (command === 'verify') {
  await requireTag(tag, sha);
  const release = await confirmExactRelease(repository, tag);
  if (release.prerelease !== false) throw new Error(`${tag} is awaiting core stable promotion`);
  const latest = readLatestStableRelease(repository) === version;
  appendFileSync(output, `latest=${latest}\n`);
} else if (command === 'failed' || command === 'pending') {
  const issues = await pages('issues?state=open&creator=github-actions%5Bbot%5D');
  let issue = issues.find(row => row.title === title && !row.pull_request && row.user?.login === 'github-actions[bot]');
  if (!issue) {
    issue = await api('issues', {
      method: 'POST',
      body: { title, body: 'Tracks Docker Hub mirror attempts independently of stable Router publication.' },
    });
  }
  const link = `${server}/${repository}/actions/runs/${runId}`;
  await api(`issues/${issue.number}/comments`, {
    method: 'POST',
    body: { body: `Docker Hub mirror **${command}** for \`${image}:${version}\` at \`${sha}\` ([run ${runId}](${link})). Automatic reconciliation retries the mirror from GHCR. Check the first failing step for Docker Hub repository push access, the fallback token, or divergent platform digests.` },
  });
  reportReleaseLine(`[Docker Hub tracking issue](${issue.html_url})`);
}
