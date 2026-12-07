import { setTimeout as sleep } from 'node:timers/promises';
import { stableVersionTag } from './select-stable-release.mjs';

const retryDelays = [1_000, 2_000, 4_000, 8_000, 15_000];

export async function confirmExactRelease(repository, tag, {
  api = process.env.GITHUB_API_URL ?? 'https://api.github.com',
  token = process.env.GH_TOKEN,
  request = fetch,
  wait = sleep,
} = {}) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository) || !stableVersionTag.test(tag)) {
    throw new Error('Expected an owner/repository and exact stable version tag');
  }
  const headers = { Accept: 'application/vnd.github+json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  let detail;
  for (const delay of [...retryDelays, 0]) {
    let response;
    try {
      response = await request(`${api}/repos/${repository}/releases/tags/${tag}`, {
        headers, redirect: 'error', signal: AbortSignal.timeout(5_000),
      });
    } catch {
      detail = 'endpoint unavailable';
    }
    if (response?.ok) {
      let release;
      try {
        release = await response.json();
      } catch {
        detail = 'incomplete endpoint response';
      }
      if (release !== undefined) {
        if (release?.tag_name !== tag) throw new Error(`The exact release endpoint returned the wrong tag for ${tag}`);
        if (release.draft === false) return release;
        detail = 'release is still a draft';
      }
    } else if (response) {
      detail = `HTTP ${response.status}`;
      if (response.status !== 404 && response.status !== 429 && response.status < 500) break;
    }
    if (delay) await wait(delay);
  }
  throw new Error(`${tag} has no confirmed published GitHub Release (${detail})`);
}
