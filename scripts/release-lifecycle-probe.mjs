#!/usr/bin/env node
import { readFileSync } from 'node:fs';

// Test-owned OpenCode stand-in. Read the actual launcher-generated provider
// configuration and make one credentialed request through the SSH forward.
try {
  const config = JSON.parse(readFileSync(process.env.OPENCODE_CONFIG, 'utf8'));
  const { baseURL, apiKey } = config.provider['link-assistant'].options;
  const token = process.env.LINK_ASSISTANT_TOKEN;
  const expected = `${process.env.ROUTER_LIFECYCLE_ORIGIN}/api/services/openai/v1`;
  if (baseURL !== expected || apiKey !== '{env:LINK_ASSISTANT_TOKEN}' || !token?.trim()) {
    throw new Error('Launcher did not provide the forwarded Router configuration');
  }
  const response = await fetch(`${baseURL}/models`, {
    headers: { authorization: `Bearer ${token}`, 'x-link-assistant-client': 'opencode' },
    redirect: 'error', signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok || !(await response.json()).data?.length) throw new Error('Router catalog request failed');
  console.log('OpenCode fixture reached the forwarded Router');
} catch {
  console.error('OpenCode fixture could not read its generated profile or reach the forwarded Router');
  process.exitCode = 1;
}
