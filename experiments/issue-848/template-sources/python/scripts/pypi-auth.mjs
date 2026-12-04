#!/usr/bin/env node
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { githubIdentity, ProbeFailure, requireToken } from './registry-access.mjs';

// PyPI has no public, non-mutating API for validating a legacy upload token.
// A supplied fallback is a candidate until the real upload authenticates it.
// Never report a malformed metadata response as successful authentication.
export async function selectPyPICredential(env, fetchImpl = globalThis.fetch) {
  const request = (url, options) => fetchImpl(url, {
    ...options, redirect: 'error', signal: AbortSignal.timeout(15_000),
  });
  let failure = 'GitHub identity unavailable';
  try {
    const identity = await githubIdentity(env, 'pypi', request);
    const response = await request('https://pypi.org/_/oidc/mint-token', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: identity }),
    });
    if (response.status !== 200) {
      throw new ProbeFailure('denied', `PyPI trusted exchange returned HTTP ${response.status}`);
    }
    const data = await response.json();
    const token = requireToken(data.token, 'PyPI trusted exchange');
    if (/[\r\n]/.test(token)) throw new Error('Invalid token');
    return { token, method: 'trusted publishing', authenticated: true };
  } catch (error) {
    failure = error instanceof ProbeFailure ? error.message : 'endpoint unavailable or response invalid';
  }
  const token = env.PYPI_API_TOKEN || env.TWINE_PASSWORD;
  if (!token || /[\r\n]/.test(token)) {
    throw new ProbeFailure('denied', `${failure}; no usable PyPI fallback supplied`);
  }
  return { token, method: 'token fallback', authenticated: 'unverified', failure };
}

export function writePyPIOutputs(selected, env) {
  console.log(`::add-mask::${selected.token.replaceAll('%', '%25')}`);
  if (!env.GITHUB_OUTPUT) throw new Error('GitHub output file is required');
  fs.appendFileSync(env.GITHUB_OUTPUT, `password=${selected.token}\nmethod=${selected.method}\n`);
  console.log(selected.authenticated === true
    ? 'PyPI trusted exchange authenticated; actual upload must authorize the package.'
    : 'PyPI fallback supplied; validity and package authorization must be enforced by the fatal upload.');
}

export function uploadWithSelectedCredential(selected, python, files, run = spawnSync) {
  if (!python || files.length === 0) throw new Error('Python and distributions are required');
  const result = run(python, ['-m', 'twine', 'upload', '--skip-existing', ...files], {
    stdio: 'inherit', env: { ...process.env, TWINE_USERNAME: '__token__',
      TWINE_PASSWORD: selected.token, TWINE_NON_INTERACTIVE: '1' },
  });
  if (result.error || result.signal || result.status !== 0) {
    throw new ProbeFailure('denied', 'PyPI upload failed; token validity or package publication was not established');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const selected = await selectPyPICredential(process.env);
    if (process.argv[2] === '--twine') {
      if (process.env.GITHUB_ACTIONS === 'true') {
        console.log(`::add-mask::${selected.token.replaceAll('%', '%25')}`);
      }
      uploadWithSelectedCredential(selected, process.argv[3], process.argv.slice(4));
    } else if (process.argv.includes('--preflight')) {
      console.log(selected.authenticated === true
        ? 'PyPI minted a short-lived trusted publishing token'
        : 'PyPI fallback supplied; authentication remains unverified until the real upload');
      process.exitCode = selected.authenticated === true ? 0 : 2;
    } else writePyPIOutputs(selected, process.env);
  } catch (error) {
    console.error(error instanceof ProbeFailure ? error.message : 'PyPI authentication unavailable');
    process.exitCode = 1;
  }
}
