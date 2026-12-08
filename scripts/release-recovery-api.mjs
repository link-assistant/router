import { appendFileSync } from 'node:fs';

const shaPattern = /^[0-9a-f]{40}$/;
const repositoryPattern = /^[A-Za-z0-9][\w.-]*\/[A-Za-z0-9][\w.-]*$/;

export function reportReleaseLine(line) {
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n\n`);
}

export function githubRecoveryApi({
  repository = process.env.GITHUB_REPOSITORY, token = process.env.GH_TOKEN,
  base = process.env.GITHUB_API_URL, request = fetch,
} = {}) {
  if (!repositoryPattern.test(repository ?? '') || !token || !base) {
    throw new Error('Release recovery requires a GitHub repository, API endpoint and token');
  }

  async function api(endpoint, { method = 'GET', body, allowMissing = false } = {}) {
    const response = await request(`${base}/repos/${repository}/${endpoint}`, {
      method, redirect: 'error', signal: AbortSignal.timeout(15_000),
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'User-Agent': 'Router publication recovery',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (allowMissing && response.status === 404) return null;
    if (!response.ok) throw new Error(`GitHub ${method} ${endpoint} returned HTTP ${response.status}`);
    if (response.status === 204 || response.status === 205) return null;
    // Rerun accepts a 201 with an empty body.
    const result = await response.text();
    return result ? JSON.parse(result) : null;
  }

  async function pages(endpoint, key) {
    const separator = endpoint.includes('?') ? '&' : '?';
    const rows = [];
    for (let page = 1; page <= 20; page++) {
      const result = await api(`${endpoint}${separator}per_page=100&page=${page}`);
      const batch = key ? result?.[key] : result;
      if (!Array.isArray(batch)) throw new Error(`Invalid paginated response for ${endpoint}`);
      rows.push(...batch);
      if (batch.length < 100) return rows;
    }
    throw new Error(`GitHub ${endpoint} exceeded the recovery inventory limit`);
  }

  async function requireTag(tag, sha) {
    const commit = await api(`commits/refs/tags/${tag}`);
    if (!shaPattern.test(sha) || commit?.sha !== sha) {
      throw new Error(`Immutable tag ${tag} was audited at ${sha} but GitHub resolves it to ${commit?.sha ?? 'no commit'}`);
    }
  }

  return { api, pages, requireTag };
}
