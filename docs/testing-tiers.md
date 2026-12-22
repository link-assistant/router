# Test tiers

Router has four tiers. Each one states what it covers, what it needs, and how to
run it, so a contributor deciding whether a change is safe — and a downstream
project asking "is this path actually proven end to end, or does it merely
parse?" — can both get an answer (issue #567).

The rule that matters most is the last one: **a run says which tiers it did not
execute.** A suite of four hundred tests where fifty quietly returned early
still prints `400 passed`. That is the failure this layout exists to prevent —
not missing tests, but missing tests that read as present ones.

| Tier | Covers | Needs | Runs in CI |
| --- | --- | --- | --- |
| 1 — unit | Pure logic. No process, no network. | Nothing | Every change |
| 2 — integration | Router's own surfaces against mocks and fixtures: routing, translation, token boundaries, storage. | Nothing | Every change |
| 3 — real client, no credentials | Actual vendor binaries against a Router mock: launch, argument construction, generated settings, protocol shape. | Vendor CLIs on `PATH` | Every change, plus nightly |
| 4 — live, credentialed | Real client, real Router, real provider. That a model answers, that a launch profile produces the intended presentation, that a catalog pins what the user selected, that a withdrawal actually withdraws. | A real subscription | Manual dispatch only |

## Running each tier

Tiers 1–3 are the default. A checkout with no credentials runs them and passes:

```bash
cargo test
```

Tier 3 needs real vendor binaries. `.github/workflows/real-clients.yml`
installs Claude Code, Codex, Gemini, Qwen and OpenCode. The full
`real-clients` area also checks Agent, Grok, Antigravity, Pi and Cursor
when installed. Missing optional binaries produce recorded skips.
Use a disposable Linux environment with only the intended executables on
`PATH`, especially for ambiguous names such as `agent` and `pi`.
Set `ROUTER_REAL_CLIENT_TESTS=1` and run `router verify -- --area real-clients`.

The disposable session tests inject a loopback route and never run free
discovery. Each installed client must open a terminal prompt. The request
cases also require the synthetic prompt to reach the fixture and the reply
to reach stdout. Cursor uses its own chat service, so only terminal startup
is exercised with its binary. Separate fixtures check its MCP calls.

Tier 4 is opt-in, and each test is enabled by its own protected variable:

| Variable | Enables |
| --- | --- |
| `ROUTER_LIVE_ZAI_API_KEY` | z.ai Coding Plan: usage normalization, live catalog evidence, exact pinning, and served identity |
| `ROUTER_LIVE_ZAI_CLAUDE_CONTEXT_TEST=1` | In addition to the z.ai key: explicitly authorize the billed current-Claude context/compaction probe for `glm-5.3` and `glm-5.3-flash` |
| `ROUTER_LIVE_CLAUDE_CREDENTIAL_JSON` | An Anthropic subscription's usage source |
| `ROUTER_LIVE_CODEX_CREDENTIAL_JSON` | Codex usage source and native stream identity |

Run the live tier locally against your own subscription:

```bash
ROUTER_LIVE_ZAI_API_KEY=… cargo test --test subscription_usage_live_test -- --nocapture
```

Issue #594's current-client drift gate is intentionally a second opt-in because
it requires `claude` on `PATH` and can bill one minimal inference for each model
whose exact live metadata is safe for Claude to consume:

```bash
ROUTER_LIVE_ZAI_API_KEY=… ROUTER_LIVE_ZAI_CLAUDE_CONTEXT_TEST=1 \
  cargo test --test subscription_usage_live_test \
  current_claude_serves_each_live_glm_model_with_only_verified_metadata \
  -- --nocapture
```

For an inventory-only catalog, the successful outcome is a launch that answers
the prompt with no Claude identity attached: Router must not manufacture one,
and it must not refuse a model the token can use (issues #620 and #621). If the
endpoint supplies exact, scoped Claude and
context evidence, the test launches the installed supported Claude Code and
compares its reported model/compaction limit with that evidence.

`--nocapture` is what surfaces the per-test `RUN:` and `SKIP` lines; without it
`cargo` hides the output of passing tests, and a skip becomes invisible again.

**Pass the key through the environment, never on a command line.** Argv is
visible in `ps` and in shell history. `providers add --api-key-stdin` exists for
the same reason (issue #314).

### Tier 2 tests that need a container runtime

`router deploy` is tier 2 — it speaks to a container runtime rather than to a
vendor, and it spends nothing — but it cannot run where Docker is absent. Those
tests name an already-built image rather than building one, because the
Dockerfile's `cargo build --release` takes far too long to run inside a test:

```bash
docker build -t router:local .            # once
ROUTER_DEPLOY_TEST_IMAGE=router:local cargo test --test deploy_docker_test -- --test-threads=1
```

A published image works too, and is much faster than building one:

```bash
docker pull ghcr.io/link-assistant/router:1.10.0
ROUTER_DEPLOY_TEST_IMAGE=ghcr.io/link-assistant/router:1.10.0 \
  cargo test --test deploy_docker_test -- --test-threads=1
```

`rust/tests/deploy_docker_relay_test.rs` also needs an earlier release to update
from. It deploys that release, updates while two requests are in flight, and
asserts the backend and relay images, request continuity, and a single
published listener (issue #627):

```bash
ROUTER_DEPLOY_TEST_PREVIOUS_IMAGE=ghcr.io/link-assistant/router:1.14.2 \
ROUTER_DEPLOY_TEST_IMAGE=ghcr.io/link-assistant/router:1.14.3 \
  cargo test --test deploy_docker_relay_test
```

`rust/tests/deploy_docker_claude_share_test.rs` takes the same variable and proves
`--claude-credentials share` against a stand-in login in a temporary
`CLAUDE_CONFIG_DIR`; the operator's real `~/.claude` is never read.
`rust/tests/deploy_docker_host_test.rs` moves a container deployment to
`--mode host` and back and checks that a token issued by the backend keeps
authorizing on the same port. `rust/tests/deploy_host_test.rs` covers host mode
without a container runtime and always runs.

The image is named rather than pulled by the tests themselves: a test that
reaches a registry fails when the network does, which says nothing about the code
under test. `router deploy` *does* pull an absent image — that is how it works on
a machine that has never built one — and the pull decision is pinned against a
fake runtime in `rust/src/deploy_tests.rs`.

`--test-threads=1` because every test in that file drives the same globally
named relay, backend namespace, and private Docker network, so they cannot run
concurrently.

Without a runtime or an image the tests skip, and say so through the same
`tiers::unavailable` path as tier 4 — a container-less checkout must not see red,
but a test that silently no-ops reports success for work it never did. Pure
decisions such as run classification, hard-kill recovery, launch arguments, and
CLI force conflicts are unit tested without Docker. The gated suite checks the
daemon-level properties, including a stream held open for more than thirty
seconds, legacy migration refusal, a true second-run no-op, and read-only
`--status`.

## Skips are visible, and counted

A missing credential is a skip rather than an error: a contributor without a
subscription must never see red from tier 4. But it is never silent. Every
live-tier test resolves its credential through `rust/tests/common/tiers.rs`, which on
absence prints the tier, the test, and the variable that would enable it:

```
SKIP [tier4-live-credentialed] real_zai_exact_model_is_pinned_and_served_identity_is_truthful: \
  ROUTER_LIVE_ZAI_API_KEY is not set; this property is not proven by this run.
```

Only the variable's *name* is ever printed. `tiers::skipped_live_tests()` returns
the count for a harness that wants to assert on it without parsing output.

Tests behind a switch rather than a credential announce themselves the same way,
through `tiers::opt_in`. These switches are `ROUTER_REAL_CLIENT_TESTS=1`,
`ROUTER_HOST_CLI_TESTS=1`, `ROUTER_LIVE_ZAI_CLAUDE_CONTEXT_TEST=1`,
`LEFINE_INFERENCE_ACCEPTANCE=1`, and `ROUTER_TEST_KEYCHAIN=1` (macOS only). Before issue #629 they returned early without a
word, so a green run could not say which real-client cases never ran.

## Router-owned verification for downstream projects

Downstream projects should not copy Router's generic tests. They can run Router's
own tests and read one machine-readable result (issue #629):

```bash
rust-script scripts/verify-contracts.rs                  # every area
rust-script scripts/verify-contracts.rs --list           # the areas and what they cover
rust-script scripts/verify-contracts.rs --area rolling-updates
rust-script scripts/verify-contracts.rs --require-parity # exit 3 unless every area is proven
```

| Area | Covers |
| --- | --- |
| `catalogs` | token-authorized `/api/models` and `/v1/models`, entitlement filtering, synthetic and namespaced rows, live provider catalogs |
| `real-clients` | installed vendor binaries, disposable sessions and the separately gated host CLI lifecycle |
| `zai-only-entitlements` | a z.ai-only token: catalog rows, Claude and Codex launch profiles, pinned selection, usage |
| `anthropic-entitlements` | Anthropic-enabled and mixed entitlements, cross-vendor translation, Claude picker rows |
| `request-logs` | request and denied-request logging, `router logs`, format migration, conversation records |
| `backup-reset-restore` | client profile backup, reset, restore, and maintenance |
| `rolling-updates` | `router deploy`: draining updates, `TOKEN_SECRET` continuity, relay rotation, recovery, host mode |
| `staging` | disposable primary/candidate namespaces, live stream continuity, real Claude responses, retained primary data |

The result goes to `target/verification/result.json` (or `--output PATH`), and
each area's full test output is written beside it:

```json
{
  "schema": "link-assistant-router/verification/v1",
  "router_version": "1.15.0",
  "commit": "…",
  "complete": true,
  "parity": false,
  "failed": false,
  "skipped": 12,
  "areas_not_run": [
    {"name": "staging", "reason": "…", "enable_with": "docs/testing-tiers.md#proving-the-vendor-areas-from-macos"}
  ],
  "targets_not_run": [],
  "areas": [
    {
      "name": "real-clients",
      "status": "not-proven",
      "ran": true,
      "passed": 13, "failed": 0, "ignored": 0,
      "not_run": [],
      "targets": [
        {"target": "real_clients_test", "status": "not-proven", "passed": 9, "failed": 0, "ignored": 0}
      ],
      "skipped": [
        {"tier": "tier3-real-client-offline", "test": "current_codex_reaches_the_native_responses_surface_offline", "reason": "ROUTER_REAL_CLIENT_TESTS=1 is not set"}
      ],
      "enable_skipped_with": "ROUTER_REAL_CLIENT_TESTS=1 with the vendor CLIs on PATH; …",
      "commands": ["cargo test --locked --no-fail-fast --test real_clients_test -- --nocapture --test-threads=1", "…"],
      "log": "…/target/verification/real-clients.log"
    }
  ]
}
```

An area is `proven` only when its tests ran and none failed, skipped, or was
ignored. It is `not-proven` when any case was skipped, and `failed` when a test
failed. `parity` is true only for a complete run where every area is proven, so a
green suite with skipped live-client cases never reads as parity. Each skip is
listed by test, with the tier and the reason, which the tests append as JSON
lines to the file named by `ROUTER_VERIFICATION_SKIPS`. The exit status is 1 when
a test failed, and 3 when `--require-parity` was given without parity.

Each test target runs as its own `cargo test --no-fail-fast` command, so one
failing target cannot hide the targets after it (issue #655). A target that
reports no `test result:` line is listed in the area's `not_run` and in the
top-level `targets_not_run` as `area/target`, and the area is not proven. An area
that executed nothing at all — for example, a vendor area refused before Cargo
because no safe credential boundary exists — is listed in `areas_not_run` with
its reason. The final line counts each kind separately and names them, so
unexecuted areas never read as skipped tests (issue #654):

```text
verification parity=false failed=false skipped=12 areas_not_run=2 (real-clients, zai-only-entitlements) targets_not_run=0 result=…/result.json
```

### Proving the vendor areas from macOS

`real-clients`, `zai-only-entitlements`, `anthropic-entitlements` and `staging`
launch vendor CLIs. On macOS the verifier refuses them before any vendor
process runs, because a temporary `HOME` does not isolate the login Keychain
(see below), and reports them in `areas_not_run`. To prove the first two from a
Mac, run them in a disposable Linux container:

```bash
scripts/verify-contracts-in-linux.sh                       # real-clients and zai-only-entitlements
scripts/verify-contracts-in-linux.sh --area real-clients   # any verify-contracts.rs arguments
```

The script needs a running Docker runtime (Docker Desktop is enough). It mounts
the checkout read-only, copies it inside the container, installs Claude Code,
Codex and OpenCode at the pinned CI versions, and runs the verifier as an
ordinary user with no Keychain and no access to the host's home directory. The
container is removed when it exits. Only `ROUTER_LIVE_ZAI_API_KEY`,
`ROUTER_LIVE_ZAI_CLAUDE_CONTEXT_TEST`, `ROUTER_HOST_CLI_TESTS`,
`ROUTER_HOST_CLI_URL` and `ROUTER_HOST_CLI_TOKEN` are forwarded, by name, and
only when set; their values are never printed. The result is written to
`target/verification-linux/result.json`, with one log per area beside it.

`anthropic-entitlements` and `staging` need a Claude credential or a disposable
Docker host, and are not run this way: they are proven by the manual
[live tier](#in-ci) workflow or on a disposable Linux host. `zai-only-entitlements`
also runs in that workflow, so a release can show it proven without a Mac.

### macOS release lifecycle

CI tests run on Linux. The tagged release builds both macOS architectures and
verifies their asset checksums and provenance from Linux. The macOS lifecycle
test job is disabled. Its retained fixture tests setup, reachability and
removal for Codex, Claude Code, OpenCode, Qwen Code and Agent on macOS.
The OpenCode wrapper launches a repository-owned fixture with its minted run
token and generated configuration. Vendor binaries stay out of the release
test's executable search path. Use the retained test with a native macOS build
or an extracted macOS release package.

```sh
ROUTER_LIFECYCLE_TEST_PACKAGE=/path/to/package node --test scripts/test/release-macos-lifecycle.test.mjs
```

The retained workflow defines five settings for exercising the shipped
commands against a dedicated QA Router over an SSH-forwarded localhost port.

| Secret | Value |
| --- | --- |
| `ROUTER_SSH_TARGET` | SSH destination in `user@host` form. |
| `ROUTER_SSH_KEY` | Dedicated SSH identity permitted to forward the QA Router port. |
| `ROUTER_SSH_KNOWN_HOSTS` | The SSH server's verified `known_hosts` entry. |
| `ROUTER_REMOTE_ADDRESS` | The private QA Router address in `host:port` form, as reached from the SSH server. It must serve health, management and inference through this forward. |
| `ROUTER_HOST_CLI_TOKEN` | Administrative credential for that QA Router. It must be able to mint and revoke client-bound tokens for the five integrations. |

Use a dedicated QA deployment with healthy models for each client dialect.
The doctor commands each make one bounded inference request. The workflow
uses isolated configuration roots, revokes the setup credentials and puts a
one-hour expiry on every credential it requests. If any secret is missing or
blank, its credential checker reports the missing names. Registry retries
require successful provenance on the exact tagged run. Current runs also
record that the macOS job was disabled. Historical runs must satisfy the
macOS lifecycle policy embedded in their immutable tag.

A downstream can then drop its copies of these areas and keep only the
assertions that are its own: SSH tunnels, its entitlement choices, and its
deployment.

## Replay, performance, stability, platform and upgrade checks

Alongside the four tiers, a few suites guard properties a single request cannot
show. The fast ones run in `cargo test`. The slower suites have their own
workflows with the triggers listed below.

| Suite | Proves | Run locally | Workflow |
| --- | --- | --- | --- |
| Vendor cassettes (`rust/tests/vendor_fixture_replay_test.rs`, `rust/tests/fixtures/vendor/`) | Recorded Anthropic, Codex, Chat and Gemini exchanges (thinking, tool use, cache reads, 400/429/500/529) replay through every client surface with the same translated output and the same charge (#671) | `cargo test --test vendor_fixture_replay_test` | every change; `release.yml` checks the cassettes with `rust-script scripts/record-vendor-fixtures.rs --check` |
| Claude Code feature matrix (`rust/tests/claude_code_feature_matrix_test.rs`) | Vision, PDFs, citations, thinking, structured outputs, server tools and beta headers pass through the native surface and are translated or refused cleanly on the Codex bridge (#675) | `cargo test --test claude_code_feature_matrix_test` | every change |
| Benchmarks (`rust/benches/hot_paths.rs`) | Flags median regressions over 25% in SSE translation, request translation or token validation by comparing the before and after revisions of a relevant `main` push on the same runner. Benchmark failures are visible in their own workflow and publication proceeds independently. | `cargo bench --bench hot_paths -- --save-baseline before`, change, `cargo bench --bench hot_paths -- --save-baseline after`, then `rust-script scripts/compare-benchmarks.rs before after` | `benchmarks.yml` |
| Mutation testing (`.cargo/mutants.toml`) | Tests notice changes to token validation and reservations, the SSRF guard, authentication, credential handling, budget settlement and log redaction (#672) | `cargo install cargo-mutants --locked`, then use the single-file configuration below | `mutants.yml`: changed lines on pull requests (eight shards), every listed module nightly (sixteen shards) |
| Soak (`rust/tests/soak_test.rs`, ignored) | Streamed, translated, unary and client-abandoned requests leave resident memory and live tasks bounded, with no reservation open; Linux also checks open descriptors (#672, #705) | `SOAK_SECONDS=60 cargo test --release --test soak_test -- --ignored --nocapture` | `soak.yml`: Linux, one minute on pull requests, ten nightly; diagnostics uploaded even on failure |
| macOS Keychain (`rust/tests/macos_keychain_test.rs`) | Router finds `Claude Code-credentials` and its `CLAUDE_CONFIG_DIR`-scoped entry in a real keychain, and prefers it to a stale credentials file (#674) | on macOS, against a throwaway keychain seeded as `macos-keychain.yml` does, with `ROUTER_TEST_KEYCHAIN=1` | Disabled |
| Upgrade matrix (`scripts/upgrade-matrix.sh`, `rust/tests/upgrade_fixture_test.rs`) | A data directory written by each of the last three releases (capped, admin and revoked tokens, a provider with an encrypted key, a server profile) is listed, served and extended unchanged by the new build (#673) | `cargo test --test upgrade_fixture_test`, or `scripts/upgrade-matrix.sh download v1.15.3 /tmp/old`, `seed /tmp/old/router /tmp/state`, `verify target/debug/router /tmp/state` | `upgrade-matrix.yml` |

For one module, generate a fresh configuration with
`python3 scripts/prepare-mutation-target.py rust/src/token_validate.rs /tmp/router-mutants-one-file.toml`,
then run `cargo mutants --in-place --config /tmp/router-mutants-one-file.toml`.
The helper changes only `examine_globs`, preserving exclusions, build profile
and timeout settings. It refuses stale output, so use a fresh destination on
each invocation. The workflow dispatch's `file` input uses the same helper.
Cargo-mutants combines `--file` with the configured file list; that option alone
does not select a single module here.

Each `Mutants` shard first lists its mutants, then prints every outcome
(caught, unviable, missed, timeout) as it lands. A mutant that makes a test
exhaust memory gets the runner shut down before cargo-mutants' test timeout,
and the shard uploads no report; its log still names the last finished mutant,
so the next one in the list is the culprit. Loops in mutated modules should
consume their input (slice patterns, iterators) rather than step an index, so
no arithmetic mutation can stall them.

A test that starts a router child takes its port from
`rust/tests/support/free_port.rs`, which hands each port out once per test
binary. The OS can still give that port to a parallel test's listener before
the child binds it, so the test waits for the router's own `/api/health` to
answer `ok` (no mock serves that body) and, if the child exits, starts it again
on another port. Router sends that `ok` chunked, as it sends every body, so a
test reading the raw socket checks it with `health_response::is_ready`, the
parser `server start` uses, rather than looking for a response ending in `ok`. A test that needs a refused connection dials `127.0.0.1:1`
rather than a port it reserved and dropped.

The soak uses a non-retaining upstream fixture; ordinary replay and feature
tests still record complete requests. RSS is measured in KiB through
`/proc/self/status` on Linux and `/bin/ps -o rss= -p <pid>` on macOS. A missing
baseline or final RSS sample fails with an explicit "resident memory bound
unproven" diagnostic. Other platforms therefore cannot silently pass this
memory claim. The default allowance remains 64 MiB after warm-up. Full request
counts, RSS baseline/final/growth/budget, tasks, descriptors and token accounting
are printed before assertions. Descriptor measurements are Linux-only; their
absence is reported as an unproven connection bound.

The macOS Keychain test never reads a developer's own credential: off macOS, or
without `ROUTER_TEST_KEYCHAIN=1`, it skips and says so like any other gated
test. The upgrade fixture holds only throwaway secrets (a test signing secret
and a fake API key); regenerate it with
`scripts/upgrade-matrix.sh fixture <released router> rust/tests/fixtures/upgrade/<version>`.

## In CI

Linux runs the automated test workflows, including Rust, bindings, soak and
both Linux Nix architectures. Windows and macOS-specific tests and the
Darwin flake outputs remain available locally.

Tier 4 runs from `.github/workflows/live-tier.yml`, on `workflow_dispatch` only,
and reads its credentials from repository secrets. It deliberately does not run
on pull requests: a fork has no secrets, and a tier that fails for want of a
credential would block unrelated work. It also runs
`rust-script scripts/verify-contracts.rs --area zai-only-entitlements` with the
pinned Claude Code and Codex installed, and uploads the result, so that area is
proven on Linux rather than refused on a developer's Mac (issue #654).

## What tier 4 owns

These are whole-path properties — client launch, environment, catalog, upstream —
that no unit test is positioned to see. Each regressed at least once and was
caught by a human running a real client by hand:

- **Launch profile and generated settings** — a presentation default missing from
  the Router-owned profile collapsed completed thinking (issue #560).
- **Model selection and pinning** — a gateway model pinned by catalog position
  rather than recency started every session on the oldest model the provider
  served (issue #563).
- **Catalog and capability evidence** — the live account proves which exact
  IDs exist and whether the endpoint supplies per-model capability fields;
  missing fields remain unknown rather than acquiring an owner-wide profile
  (issues #565 and #594).
- **Requested and served identity** — a minimal live inference is the only
  evidence that a provider accepted an exact selector and reported the same
  concrete model (issues #592, #593, and #595).
- **Credential withdrawal** — `auth clear --all` reported a clean deployment
  while API-key providers kept live keys (issue #561).
- **Current-client context behavior** — the explicitly billed z.ai/Claude probe
  selects `glm-5.3` and `glm-5.3-flash` separately. It either verifies the
  effective context/compaction limit reported by the installed Claude Code or
  proves Router refused an unverified mapping before inference (issue #594).

Recorded replay (issue #566) covers some of the same ground without credentials,
and is the cheaper regression net once a recording exists; it does not replace
tier 4, because a recording cannot notice that the vendor changed its catalog.
# Shared real-client preparation and safety

Use the Router-owned entry point for offline real-client verification:

```sh
ROUTER_REAL_CLIENT_TESTS=1 rust-script scripts/verify-contracts.rs --area real-clients
rust-script scripts/verify-contracts.rs --prepare-clients --client codex
```

Preparation applies credential-store safety before vendor execution, then
discovers selected Claude, Codex and OpenCode versions in a temporary cleared
environment before Cargo builds fixtures. Expected/observed values and
preparation status are written to the verification report. Missing clients or
an unavailable safe boundary are not proven; discovery errors and mismatched
expectations fail preparation separately from protocol compatibility.
Preparation-only and client-filtered runs cannot establish complete parity.

Explicit caller/CI expectations are retained and checked using
`ROUTER_REAL_CLIENT_CLAUDE_VERSION`, `ROUTER_REAL_CLIENT_CODEX_VERSION` and
`ROUTER_REAL_CLIENT_OPENCODE_VERSION`. These are compile-time `option_env!`
inputs; export them before Cargo, not after a fixture binary is built. The
direct-Cargo manual fallback uses the documented baseline versions when no
override is supplied. The shared entry point discovers the installed version
instead of downgrading clients. Pinned and newer-release CI jobs use it too.

Native macOS vendor probes are refused before version, doctor or TUI because
temporary HOME and proxy settings do not isolate the OS Keychain. No
environment flag bypasses this refusal. Use disposable Linux verification
([from macOS](#proving-the-vendor-areas-from-macos), through
`scripts/verify-contracts-in-linux.sh`); a native macOS verifier would have to
establish OS isolation, an unchanged keychain default/search list and no GUI
prompt, and none exists. The dialog's original
responsible CLI remains unproven. Unix diagnostic/PTY cancellation terminates
owned process groups, including descendants; this is not Windows cleanup
proof.

`anthropic-mock-contracts` proves mocked protocol contracts.
`anthropic-entitlements` separately runs live subscription usage and real
mixed-provider coverage. The mixed test needs
`ROUTER_LIVE_CLAUDE_CREDENTIAL_JSON`, `ROUTER_LIVE_MIXED_URL`,
`ROUTER_LIVE_MIXED_TOKEN` and `ROUTER_LIVE_MIXED_INFERENCE=1` in a safe
environment. Supply an independently provisioned endpoint and bound Claude
token; the verifier never copies OAuth or changes a primary deployment.
The inference flag explicitly enables potentially paid requests. Missing
prerequisites emit skips and keep live status not proven and parity false.
Only catalog union, actual picker entries, exact native response identity and
a successful response from each provider can establish that mixed live claim.

See [the complete requirement matrix](plans/issue-642.md) for the distinction
between local/mock evidence and outstanding acceptance runs.
