#!/usr/bin/env node
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { checkCratePublisher } from './crates-publish-preflight.mjs';

export async function resolveCrateCredential(env, packageName, check = checkCratePublisher) {
  const candidates = [];
  if (env.CRATES_OIDC_OUTCOME === 'success' && env.CRATES_OIDC_TOKEN) {
    candidates.push([env.CRATES_OIDC_TOKEN, 'trusted publishing']);
  }
  if (env.CARGO_REGISTRY_TOKEN || env.CARGO_TOKEN) {
    candidates.push([env.CARGO_REGISTRY_TOKEN || env.CARGO_TOKEN, 'validated token fallback']);
  }
  for (const [token, method] of candidates) {
    if (/[\r\n]/.test(token)) continue;
    const result = await check({ packageName, token });
    if (result.verdict === 'verified') return { token, method };
  }
  throw new Error('No crates.io credential passed the publish probe; publication is blocked');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const selected = await resolveCrateCredential(process.env, process.argv[2]);
    if (process.env.GITHUB_OUTPUT) {
      // stderr is not swallowed by the shell preflight's command substitution.
      console.error(`::add-mask::${selected.token.replaceAll('%', '%25')}`);
      fs.appendFileSync(process.env.GITHUB_OUTPUT, `crates_token=${selected.token}\n`);
    }
    console.log(`crates.io ${selected.method} passed the publish probe; real publication must still enforce ownership.`);
  } catch {
    console.error('crates.io authentication unavailable or refused; publication is blocked');
    process.exitCode = 1;
  }
}
