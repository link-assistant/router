#!/usr/bin/env node
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { stableVersionTag } from './select-stable-release.mjs';

const finalJob = 'Publish complete stable release';
const crateName = 'link-assistant-router';
const intervalMs = 30_000;
// Leave time to report an actionable deadline before GitHub stops the job.
const waitMs = 265 * 60_000;

class RetryableRead extends Error {}

async function readJson(url, label, headers, waitForVisibility = false, request = fetch) {
  let response;
  try {
    response = await request(url, { headers, redirect: 'error', signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new RetryableRead(`${label} is temporarily unreachable`);
  }
  if ((waitForVisibility && response.status === 404) || response.status === 429 || response.status >= 500 ||
      (response.status === 403 && (response.headers.has('retry-after') || response.headers.get('x-ratelimit-remaining') === '0'))) {
    throw new RetryableRead(`${label} returned HTTP ${response.status}`);
  }
  if (!response.ok) throw new Error(`${label} returned HTTP ${response.status}`);
  try {
    return await response.json();
  } catch {
    throw new RetryableRead(`${label} returned incomplete JSON`);
  }
}

// A release write can be acknowledged before all GitHub reads converge.
// Check the selected tag directly, without depending on the release collection.
export async function waitForPublishedRelease({
  repository, tag, stable = false, api = 'https://api.github.com', token, trace = false,
  request = fetch, wait = sleep, report = console.error,
}) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository) || !stableVersionTag.test(tag)) {
    throw new Error('Expected the release owner/repository and exact numeric version tag');
  }
  const url = `${api}/repos/${repository}/releases/tags/${tag}`;
  const label = `GitHub release ${tag}`;
  const headers = { Accept: 'application/vnd.github+json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  await waitForReleaseState({ tag, stable, trace, wait, report, read: () => readJson(url, label, headers, true, request) });
}

async function waitForReleaseState({ tag, stable, read, wait, trace = false, report = console.error }) {
  const label = `GitHub release ${tag}`;
  const delays = [1_000, 2_000, 4_000, 8_000];
  for (let attempt = 0; ; attempt++) {
    try {
      const release = await read();
      if (release?.tag_name !== tag || typeof release.draft !== 'boolean' || typeof release.prerelease !== 'boolean') {
        throw new Error(`${label} returned invalid exact-tag metadata`);
      }
      if (release.draft) throw new Error(`${label} is still a draft`);
      if (stable && release.prerelease) throw new RetryableRead(`${label} is still a prerelease`);
      if (trace) report(`${label} verified as ${release.prerelease ? 'a prerelease' : 'stable'} on read ${attempt + 1}.`);
      return;
    } catch (error) {
      if (!(error instanceof RetryableRead)) throw error;
      if (attempt === delays.length) throw new Error(`${error.message} after ${attempt + 1} exact-tag reads`);
      if (trace) report(`${error.message} on read ${attempt + 1}. Retrying in ${delays[attempt]} ms.`);
      await wait(delays[attempt]);
    }
  }
}

async function readJobs(readGitHub, endpoint) {
  const jobs = [];
  for (let page = 1; page <= 10; page++) {
    const result = await readGitHub(`${endpoint}/jobs?filter=latest&per_page=100&page=${page}`);
    if (!Array.isArray(result?.jobs)) throw new Error('GitHub returned an invalid tagged job list');
    jobs.push(...result.jobs);
    if (result.jobs.length < 100) return jobs;
  }
  throw new Error('The tagged job list exceeded the verification limit');
}

async function readPublicCrate(version) {
  const url = `https://crates.io/api/v1/crates/${crateName}/${version}`;
  const headers = { 'User-Agent': 'link-assistant/router release verification' };
  for (const delay of [1_000, 2_000]) {
    try {
      return await readJson(url, `crates.io ${crateName} ${version}`, headers, true);
    } catch (error) {
      if (!(error instanceof RetryableRead)) throw error;
      await sleep(delay);
    }
  }
  return readJson(url, `crates.io ${crateName} ${version}`, headers, true);
}

export async function verifyPublicCrate(version, readCrate = readPublicCrate) {
  if (!stableVersionTag.test(`v${version}`)) throw new Error('Expected an exact stable crate version');
  const { version: published } = await readCrate(version) ?? {};
  if (published?.crate !== crateName || published.num !== version || published.yanked !== false) {
    throw new Error(`crates.io has no public, non-yanked ${crateName} ${version}`);
  }
}

export async function confirmTaggedRelease({
  repository, runId, version, sha, readGitHub, readCrate, trace = false,
  now = Date.now, wait = sleep, report = console.log,
}) {
  const tag = `v${version}`;
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository) || !/^[1-9]\d*$/.test(runId) ||
      !stableVersionTag.test(tag) || !/^[0-9a-f]{40}$/.test(sha)) {
    throw new Error('Expected the dispatch run ID, owner/repository, stable version and immutable source SHA');
  }

  const endpoint = `repos/${repository}/actions/runs/${runId}`;
  const deadline = now() + waitMs;
  let lastStatus;
  let readErrors = 0;
  while (now() < deadline) {
    try {
      const run = await readGitHub(endpoint, true);
      if (String(run?.id) !== runId || run.head_sha !== sha || run.head_branch !== tag ||
          run.event !== 'workflow_dispatch' || run.path !== '.github/workflows/release.yml') {
        throw new Error(`The dispatch receipt does not identify a release.yml run for ${tag} at ${sha}`);
      }
      if (run.status === 'completed') {
        const jobs = await readJobs(readGitHub, endpoint);
        const ownJobs = jobs.filter(job => String(job.run_id) === runId && job.head_sha === sha);
        const failedJobs = ownJobs.filter(job => job.conclusion && !['success', 'skipped'].includes(job.conclusion));
        if (run.conclusion !== 'success') {
          for (const job of failedJobs) {
            const failedStep = job.steps?.find(step => step.conclusion === 'failure');
            report(`- ${job.name} (${job.conclusion})${failedStep ? ` — ${failedStep.name}` : ''}`);
          }
          throw new Error(`Tagged publishing for ${tag} concluded ${run.conclusion ?? 'without a result'}`);
        }
        const finalization = ownJobs.filter(job => job.name === finalJob);
        if (finalization.length !== 1 || finalization[0].status !== 'completed' || finalization[0].conclusion !== 'success') {
          throw new Error(`Tagged publishing for ${tag} has no successful stable finalization job`);
        }
        await waitForReleaseState({
          tag, stable: true, wait, trace, report,
          read: () => readGitHub(`repos/${repository}/releases/tags/${tag}`, true),
        });
        await verifyPublicCrate(version, readCrate);
        return;
      }
      readErrors = 0;
      if (run.status !== lastStatus) {
        lastStatus = run.status;
        report(`Tagged publishing for ${tag} is ${lastStatus}.`);
      }
    } catch (error) {
      if (!(error instanceof RetryableRead) || ++readErrors >= 5) throw error;
      report(`Receipt check will retry: ${error.message}`);
    }
    await wait(Math.min(intervalMs, Math.max(0, deadline - now())));
  }
  throw new Error(`Timed out after ${waitMs / 60_000} minutes waiting for tagged publishing of ${tag} (${lastStatus ?? 'no status'})`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { GITHUB_REPOSITORY: repository, GITHUB_API_URL: api, GITHUB_SERVER_URL: server, GH_TOKEN: token,
    TAGGED_RUN_ID: runId, RELEASE_VERSION: version, RELEASE_SHA: sha, GITHUB_STEP_SUMMARY: summary } = process.env;
  const link = `${server}/${repository}/actions/runs/${runId}`;
  const report = line => {
    console.log(line);
    if (summary) appendFileSync(summary, `${line}\n\n`);
  };
  try {
    report(`[Tagged publishing run for v${version}](${link})`);
    await confirmTaggedRelease({
      repository, runId, version, sha, report,
      trace: process.env.RUNNER_DEBUG === '1' || process.env.ROUTER_RELEASE_TRACE === '1',
      readGitHub: (endpoint, waitForVisibility) => readJson(`${api}/${endpoint}`, 'GitHub publishing evidence', {
        Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`,
      }, waitForVisibility),
    });
    report(`Verified GitHub stable release and crates.io availability for v${version}.`);
  } catch (error) {
    const message = `${error.message}. Inspect ${link} for the first failed prerequisite. Follow the tagged recovery instructions in docs/ci-cd/troubleshooting.md.`;
    console.error(`::error::${message}`);
    if (summary) appendFileSync(summary, `${message}\n`);
    process.exitCode = 1;
  }
}
