import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// The general-purpose verifier records optional skips and can succeed with
// zero matches. Each CI job must prove its own offline contract.
const captures = {
  claude: [
    'current_claude_code_reaches_the_native_anthropic_surface_offline',
    'claude_default::current_claude_fresh_saved_and_failed_flagship_requests_are_exact',
    'claude_selector::current_claude_model_selector_keeps_exact_provider_models_distinct',
    'claude_selector::current_claude_refuses_a_saved_choice_the_changed_catalog_no_longer_authorizes',
    'claude_privacy::claude_2_1_265_privacy_matrix_keeps_monitor_when_feature_evaluation_is_enabled',
  ],
  codex: [
    'current_codex_reaches_the_native_responses_surface_offline',
    'current_codex_tui_model_selector_preserves_reasoning_effort',
    'codex_zai::current_codex_launches_on_a_zai_only_catalog_without_reasoning_metadata',
    'codex_zai::current_codex_tui_starts_on_a_zai_only_catalog_without_reasoning_metadata',
    'history_notes::current_codex_activates_history_notes_through_the_router_identity',
  ],
  opencode: ['current_opencode_reaches_the_native_chat_surface_offline'],
};

export function checkCapture(result, log, scope, sha, env) {
  const full = scope === 'all';
  if (!full && !['claude', 'codex'].includes(scope)) throw new Error('Unknown capture scope');
  const area = result.areas?.[0];
  if (result.schema !== 'link-assistant-router/verification/v1' || !/^[a-f0-9]{40}$/.test(sha) || result.commit !== sha ||
      result.failed !== false || result.areas?.length !== 1 || area.name !== 'real-clients' ||
      area.ran !== true || area.failed !== 0 || area.ignored !== 0 || !Array.isArray(area.not_run) || area.not_run.length ||
      !Array.isArray(area.skipped) || result.skipped !== area.skipped.length) {
    throw new Error('Missing, failed or stale real-client verification');
  }

  const clients = full ? Object.keys(captures) : [scope];
  for (const client of clients) {
    const pins = result.client_preparation.filter(row => row.client === client);
    const expected = env[`ROUTER_REAL_CLIENT_${client.toUpperCase()}_VERSION`];
    if (!expected || pins.length !== 1 || pins[0].status !== 'prepared' ||
        pins[0].expected !== expected || pins[0].observed !== expected) {
      throw new Error(`Missing exact ${client} installation receipt`);
    }
  }

  const required = new Map([['real_clients_test', clients.flatMap(client => captures[client])]]);
  if (full) {
    const disposable = [...clients, 'gemini', 'qwen'];
    required.set('--lib', disposable.flatMap(client => ['request', 'tui'].map(kind =>
      `with_command::local_session::tests::disposable_vendor::${client}_${kind}`)));
  }
  const skipped = new Set(area.skipped.map(row => row.test));
  const sections = log.split(/^==> verify real-clients target /m).slice(1);
  for (const [target, names] of required) {
    const rows = area.targets.filter(row => row.target === target);
    const output = sections.filter(section => section.startsWith(target + '\n'));
    if (rows.length !== 1 || rows[0].status !== 'proven' ||
        !Number.isSafeInteger(rows[0].passed) || rows[0].passed < names.length ||
        output.length !== 1) throw new Error(`Incomplete capture target ${target}`);
    const passed = new Set([...output[0].matchAll(/^test (\S+) \.\.\. ok$/gm)].map(match => match[1]));
    for (const name of names) {
      if (!passed.has(name) || skipped.has(name)) throw new Error(`Missing offline capture: ${name}`);
    }
  }
  return [...required.values()].flat().length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = JSON.parse(readFileSync('target/verification/result.json', 'utf8'));
  const log = readFileSync('target/verification/real-clients.log', 'utf8');
  const count = checkCapture(result, log, process.argv[2], process.env.GITHUB_SHA, process.env);
  console.log(`Verified ${count} required offline captures. The verifier recorded ${result.skipped} other skips.`);
}
