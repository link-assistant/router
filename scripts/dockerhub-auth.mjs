#!/usr/bin/env node
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { ProbeFailure, githubIdentity, imageProbe, registryPayload, requireToken } from './registry-access.mjs';

const identity = 'https://identity.docker.com';

// Matches docker/login-action v4.8.0's Docker Hub token exchange. Resolve and
// prove one credential, then pass that same credential to docker/login-action.
export async function resolveDockerHubCredentials(env, fetchImpl = globalThis.fetch) {
  const request = (url, options) => fetchImpl(url, {
    ...options, redirect: 'error', signal: AbortSignal.timeout(15_000),
  });
  const image = env.DOCKERHUB_IMAGE;
  const username = env.DOCKERHUB_USERNAME || image?.split('/')[0];
  if (!/^[a-z0-9][a-z0-9_-]*\/[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*$/.test(image || '') ||
      !/^[a-z0-9][a-z0-9_-]*$/.test(username || '')) {
    throw new ProbeFailure('denied', 'Docker Hub requires a namespace/image and a valid username');
  }
  const prove = async (token, method) => {
    requireToken(token, 'Docker Hub authentication');
    if (/[\r\n]/.test(token)) throw new ProbeFailure('unknown', 'Docker Hub returned an invalid token');
    const { detail } = await imageProbe({
      image, registry: 'https://registry-1.docker.io', auth: 'https://auth.docker.io/token',
      service: 'registry.docker.io', username, password: token,
    }, request);
    return { username, token, method, detail };
  };
  let trustedFailure = 'not configured';
  if (env.DOCKERHUB_OIDC_CONNECTIONID?.trim()) {
    try {
      const connection = env.DOCKERHUB_OIDC_CONNECTIONID.trim();
      if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(connection)) {
        throw new ProbeFailure('denied', 'Docker Hub OIDC connection ID must be a UUID');
      }
      const subject = await githubIdentity(env, identity, request);
      const data = await registryPayload(`${identity}/oauth/token`, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
          subject_token_type: 'urn:ietf:params:oauth:token-type:id_token',
          subject_token: subject, connection_id: connection, expires_in: '3600',
        }).toString(),
      }, 'Docker Hub OIDC exchange', request);
      return await prove(data.access_token, 'trusted publishing');
    } catch (error) {
      // Never retain remote bodies, locators, JWTs or network exception text.
      trustedFailure = error instanceof ProbeFailure ? error.message : 'endpoint unreachable or response invalid';
    }
  }
  if (env.DOCKERHUB_TOKEN) {
    try {
      const result = await prove(env.DOCKERHUB_TOKEN, 'validated token fallback');
      return { ...result, detail: `Trusted publishing ${trustedFailure}. ${result.detail}` };
    } catch (error) {
      const failure = error instanceof ProbeFailure ? error :
        new ProbeFailure('unknown', 'Docker Hub fallback endpoint unreachable or response invalid');
      throw new ProbeFailure(failure.verdict, `Trusted publishing ${trustedFailure}; token fallback failed: ${failure.message}`);
    }
  }
  throw new ProbeFailure('denied', `Docker Hub trusted publishing ${trustedFailure}; no fallback token supplied`);
}

export async function writeDockerHubOutputs(credentials, env) {
  // Only successful, exact-image write probes reach this output boundary.
  console.log(`::add-mask::${credentials.token.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')}`);
  if (!env.GITHUB_OUTPUT) throw new Error('GitHub output file is required');
  fs.appendFileSync(env.GITHUB_OUTPUT,
    `username=${credentials.username}\npassword=${credentials.token}\nmethod=${credentials.method}\n`);
  console.log(`Docker Hub: ${credentials.method}. ${credentials.detail}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await writeDockerHubOutputs(await resolveDockerHubCredentials(process.env), process.env);
  } catch (error) {
    console.error(`::error::${error instanceof ProbeFailure ? error.message : 'Docker Hub authentication failed'}`);
    process.exitCode = 1;
  }
}
