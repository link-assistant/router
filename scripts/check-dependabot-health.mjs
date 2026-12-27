import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const rebaseBanner = 'Dependabot is rebasing this PR';
const millisecondsPerDay = 24 * 60 * 60 * 1000;

export function inspectDependabotPulls(pages, now = Date.now()) {
  if (!Array.isArray(pages) || !pages.length || pages.some(page => !Array.isArray(page))) {
    throw new Error('GitHub returned invalid pull-request pages');
  }
  const pulls = pages.flat();
  for (const pull of pulls) {
    // A deleted author may be explicitly null. Missing fields on an open
    // record would otherwise hide a bot PR behind a healthy count of zero.
    if (!['open', 'closed'].includes(pull?.state) ||
        (pull.state === 'open' && pull.user !== null &&
          (typeof pull.user?.login !== 'string' || !pull.user.login.trim()))) {
      throw new Error('GitHub returned an invalid pull-request record');
    }
  }
  const bots = pulls.filter(pull => pull.state === 'open' && pull.user?.login === 'dependabot[bot]');
  const findings = [];
  for (const pull of bots) {
    const createdAt = Date.parse(pull.created_at);
    if (!Number.isSafeInteger(pull.number) || pull.number < 1 || typeof pull.created_at !== 'string' ||
        !pull.created_at.endsWith('Z') || !Number.isFinite(createdAt) ||
        (pull.body !== null && typeof pull.body !== 'string')) {
      throw new Error('GitHub returned an invalid Dependabot pull request');
    }
    const age = (now - createdAt) / millisecondsPerDay;
    const banners = (pull.body ?? '').split(rebaseBanner).length - 1;
    if (age > 14 || banners > 2) findings.push({ number: pull.number, days: age.toFixed(1), banners });
  }
  return { count: bots.length, findings };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const repository = process.env.GITHUB_REPOSITORY;
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository ?? '')) throw new Error('Set GITHUB_REPOSITORY to owner/repository');
  const result = execFileSync('gh', ['api', '--paginate', '--slurp', `repos/${repository}/pulls?state=open&per_page=100`], {
    encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
  });
  const pages = JSON.parse(result);
  const { count, findings } = inspectDependabotPulls(pages);
  if (process.env.DEPENDABOT_HEALTH_DEBUG === '1') console.log(`Fetched ${pages.length} pages of open pull requests`);
  const summary = [`Dependabot health checked ${count} open PRs and found ${findings.length} stuck.`];
  for (const { number, days, banners } of findings) {
    const detail = `https://github.com/${repository}/pull/${number} has been open for ${days} days and has ${banners} rebase banners.`;
    console.error(`::error title=Stuck Dependabot pull request::${detail}`);
    summary.push(`- ${detail}`);
  }
  if (findings.length) {
    summary.push('Resolve each PR’s failing checks or close obsolete PRs to allow Dependabot to propose fresh updates.');
    process.exitCode = 1;
  }
  const output = `${summary.join('\n')}\n`;
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, output);
  console.log(output.trim());
}
