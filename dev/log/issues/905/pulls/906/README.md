# Why a bare client launch could immediately return to the shell

[Issue #905](https://github.com/link-assistant/router/issues/905) ·
[PR #906](https://github.com/link-assistant/router/pull/906)

## Timeline and limits of the evidence

- The [history extract](history.txt) shows the December 18 local credential
  change. It supplied a way to authenticate to a running Router. Starting a
  session with no server or upstream credentials remained a separate problem.
- On December 22, 2026 at 19:41:42 UTC the reporter supplied a [terminal
  transcript](issues-905.json) from Router 1.33.0. Two Claude commands returned
  to the prompt, Clap rejected `agy` and listed eight client names, then Qwen,
  Gemini, Cursor and Agent returned to the prompt. The last command reported
  the version. There are no per-command times, exit codes, machine logs,
  screenshots, installed vendor versions or saved configuration in the report.
- The [draft PR](pr.json) opened at 19:45:23 UTC. The adjacent issue comment,
  sub-issue, PR conversation, inline comment and review JSON files capture the
  initial empty collections. No separate crash log or workflow run was linked.
  No installation or Docker failure on the reporter's computer can be proved
  from those records.
- Registry review identified one missing upstream integration. The
  [Agent Commander report](agent-commander-99.json) includes reproduction,
  a direct Pi workaround and proposed registry changes.

## Reproduction and fault boundaries

In a terminal with no selected server and no working Docker service, invoke
`router with claude`, `router with qwen`, `router with gemini`, `router with agent`
and `router with cursor-agent` on 1.33.0. Record the status immediately after
each command. Compare `router with --verbose claude` and `with-router --verbose qwen`.
Try `router with agy` and `router with pi`. Repeat with Codex, Grok and OpenCode
to cover the other three accepted names.

The two launch binaries share `rust/src/with_command.rs`. Before spawning a
client, the previous path could reject an unsupported client (Cursor), reject
an incompatible Claude version, discover a deployment, acquire managed Docker,
authenticate and check the catalog. Any failure there ended the launch.
The Claude log interceptor and quiet process diagnostic path could consume
the error before the terminal saw it. This explains silent **reporting**.
The transcript alone cannot identify which preflight failed on each invocation.
The CLI enum independently explains the deterministic parser rejection.
An empty configuration also had no built-in source of tested inference routes.

For the next occurrence, capture the failing command, exit code and redacted
`--verbose` output. Correlate Claude's launch ID in
`$DATA_DIR/launcher/launcher.log` with `$DATA_DIR/logs/operational.log`.
Look for provider availability/cache status, the loopback endpoint, client
startup and exit. Never attach credentials, raw configuration or user prompts.
The fix keeps ordinary startup diagnostics in the log and exposes redacted
terminal failures. A privacy notice precedes free discovery.

## Requirements, design and verification map

| Request | Implementation and evidence to collect |
| --- | --- |
| Restore interactive launches across the registry | Retain vendor argv, use an interactive Agent launch and disposable homes. `rust/src/local_session_tests.rs` exercises all ten entries with an injected runner. Check actual vendor TUIs and terminal restoration separately. |
| Temporary configuration and Router lifetime | Follow [formal-ai client integrations](https://github.com/link-assistant/formal-ai/blob/f59a3198c10300ad25e8589bae98c527ebca0f01/data/seed/client-integrations.lino). Own the listener in the launch future, bind only loopback, require a fresh token and drop the home and listener at child exit. Keep explicit server, managed, local and permanent choices. Verify cleanup on success and failure. |
| Cursor | The native Connect API has no Router adapter. Use formal-ai's HTTP MCP approach with a disposable Cursor configuration. Native login remains necessary. The mock gateway checks tool requests. |
| Add Antigravity and Pi, inspect and report upstream gaps | [Hive Mind](https://github.com/link-assistant/hive-mind/blob/20981b9bf5e44527d869702c2ffbe7c98fdb94f6/src/lib/tools/antigravity.mjs) supplies the Gemini settings pattern. [Agent Commander](https://github.com/link-assistant/agent-commander/blob/39451b3010facb9d924f9caafe809b5d8d2ab236/js/src/tools/index.mjs) already registers agy. Use [Pi custom model configuration](https://github.com/badlogic/pi-mono/blob/9df9d5dfa92bc2dfec393969a0f74efcf26d4213/packages/coding-agent/docs/models.md) directly. Pi registry support was requested in [Agent Commander #99](https://github.com/link-assistant/agent-commander/issues/99). |
| Find and compare free sources, use eligible local defaults, avoid wasting tokens | [Five-project inventory and exclusions](../../../../../../docs/use-cases/free-providers.md). Require a list and a minimal successful completion. Existing Router protocol adapters translate requests. Account-only offers need credentials and some can bill after a grant. No common guaranteed free ping was found. |
| Cache both outcomes for seven days, never use free discovery in Actions | The JavaScript and native tests cover synthetic provider results, expiration and CI guards. Native cases also exercise concurrent launches and failed listings. Hosted tests must never send a real probe. |
| Confirm routing and useful errors | `js/test/native-local-session.test.mjs`, `rust/src/local_session_tests.rs` and `rust/src/logging.rs` cover authentication, selected models, request budgets, protocol conversion and diagnostic selection. |

Source-draft status at publication: local tests, compilation, live model
availability and real vendor launches unverified. A mock completion cannot
establish real-world availability or interactive compatibility. The inventory
distinguishes upstream listings from implemented routes. This work makes no
translation parity claim.

## First hosted regression run

On December 22, 2026 the first published head was
`fdd9bd40b34e118196cc8682e6db0360dc29b2be`. The following excerpts use
line numbers from the individual Actions job downloads, which include setup.

- [Bun](https://github.com/link-assistant/router/actions/runs/51158206223/job/157996713758)
  lines 546–570 and [Node](https://github.com/link-assistant/router/actions/runs/51158206223/job/157996713743)
  lines 793–798 reported `10 !== 8` at
  `js/test/native-operation-fixtures.mjs:145:64`. The fixture counted the old
  registry. Commit `ae3370abe` checks the ten names. Both runners passed the
  initial discovery, opt-out, pricing and listener tests (lines 906–909 and
  568–571 respectively). Lint and TypeScript passed in that workflow.
- [Another Bun job](https://github.com/link-assistant/router/actions/runs/51158275617/job/157997589179)
  lines 457–459 reported `killed 1 dangling process` and a 5000 ms timeout in
  the independent persistence case at `js/test/native-core.test.mjs:100`.
  It submits 20 concurrent admissions to two disk-backed managers.
  Each serialized transaction acquires a lock via a helper process.
  Other runners passed this case on the same head, including the first
  Bun job above. The logs do not establish which transaction stalled.
  The deadline and concurrency case remain unchanged.

These failures blocked native verification on that head. All new listener
tests use in-process loopback fixtures, without sending prompts to providers.

## Second hosted regression run

Head `39881fd73a753cf6e84986763b567a1530fdef75` passed the JavaScript
stages. [Bun](https://github.com/link-assistant/router/actions/runs/51162040106/job/158009697325)
lines 454, 535 and 871–878 and [Node](https://github.com/link-assistant/router/actions/runs/51162040106/job/158009697138)
lines 509, 570–577 and 616 include the persistence test, corrected client
fixture and eight session cases. The separate [real client capture](https://github.com/link-assistant/router/actions/runs/51162040580/job/158014991025)
passed against an offline mock. Its installation list includes five clients.
The original capture cases exercise Claude Code, Codex and OpenCode.

- [Bindings](https://github.com/link-assistant/router/actions/runs/51162040580/job/158013829986)
  lines 2201–2206 located a second count of eight in the binary integration
  suite. The Python binding contained the same assumption. Both now compare
  the client names.
- [Semver](https://github.com/link-assistant/router/actions/runs/51162040580/job/158013829964)
  lines 1661–1669 caught the change to the numeric value of the server-only
  kind. Keep `OpenAiChat` at 8 and account for its absence from the CLI table.
- [Formatting](https://github.com/link-assistant/router/actions/runs/51162040354/job/158018612622)
  reported differences from line 901. [Tests](https://github.com/link-assistant/router/actions/runs/51162040354/job/158019818990)
  line 1658 and coverage stopped on the deprecated atomic update method.
  The next patch applies the hosted formatting and uses `try_update` as in
  the existing WebSocket recorder.
- [JavaScript CodeQL](https://github.com/link-assistant/router/actions/runs/51162040106/job/158013687038)
  lines 30798–30800 reported the existing token fingerprint and JWT signature
  checks. The new client names changed the two whole-file checksums. The
  [credential fingerprint](https://github.com/link-assistant/router/blob/39881fd73a753cf6e84986763b567a1530fdef75/js/src/emergency-auth.mjs#L12)
  and [JWT verification](https://github.com/link-assistant/router/blob/39881fd73a753cf6e84986763b567a1530fdef75/js/src/tokens.mjs#L121)
  lines are unchanged. Only the two source hashes and evidence URLs in the
  existing review records change.

### Third hosted run

On `ed14e3631a76470c05cf43d289146025f7e2138d`, the [security workflow](https://github.com/link-assistant/router/actions/runs/51168077085)
and [policy workflow](https://github.com/link-assistant/router/actions/runs/51168077517)
passed, including bindings and semver. [Native tests](https://github.com/link-assistant/router/actions/runs/51168077603/job/158036467784)
lines 5747 and 7335–7368 passed the terminal and session regressions.
Line 8527 and [coverage](https://github.com/link-assistant/router/actions/runs/51168077603/job/158036467966)
line 8012 exposed an ordering error at `management_security_test.rs:793`.
The fixture starts a local listener, locks a launcher credential and clears
PATH. The draft checked for a client before discovering that listener, so
the management endpoint received zero requests. Restore selection, recorded
managed state and bounded local health discovery before the disposable
fallback. Reuse the discovered origin and keep the original single-request
redirect and credential assertions. The JavaScript discovery test also
asserts that a healthy listener prevents a free-provider lookup.

[Clippy](https://github.com/link-assistant/router/actions/runs/51168077603/job/158034241350)
lines 1361–1438 identified five diagnostics. The follow-up narrows JSON
ownership, uses option combinators, fixes module visibility and corrects
documentation formatting. These follow-ups are unverified locally.

### Fourth hosted run

On `bef63e2e434ba7748db64bc412f84e6ff617b9dd`, [native tests](https://github.com/link-assistant/router/actions/runs/51173903203/job/158055414102)
and [lint](https://github.com/link-assistant/router/actions/runs/51173903203/job/158054152848)
passed. The [coverage job](https://github.com/link-assistant/router/actions/runs/51173903203/job/158055414101)
confirmed the redirect case at line 7996. Lines 12431–12447 reported
92,310 of 106,640 lines covered (86.56% against 86.64%). Its LCOV artifact
showed 196/278 lines in the temporary gateway, 143/219 in discovery and
212/243 in session setup. Add offline tests for stream completion, MCP
control traffic, error redaction, invalid models and mixed provider outcomes.
Keep the baseline unchanged.

[Node](https://github.com/link-assistant/router/actions/runs/51173902871/job/158050761948)
lines 569–576 and [Bun](https://github.com/link-assistant/router/actions/runs/51173902871/job/158050761995)
lines 872–879 ran eight session cases. The discovery precedence test was
outside the active `native-*` selection. Move it into the session suite.
Follow-up source review also extends the Agent interactive flag to selected
servers, adds OrcaRouter's provider-specific aliases and checks the time
under each cache lock to avoid spending another token after contention.
These additions remain locally unverified.

### Fifth hosted run

On `c5906e74ac64b14db1a45d9137b3538c114b9ed5` the [native suite](https://github.com/link-assistant/router/actions/runs/51180124368/job/158080358236)
passed. The [coverage log](https://github.com/link-assistant/router/actions/runs/51180124368/job/158080358205)
records all nine session tests at lines 6820–6831 and 92,488 of 106,646
lines covered at lines 12436–12447. The job required committing the new
86.724303% baseline (lines 12472–12479). [Lint](https://github.com/link-assistant/router/actions/runs/51180124368/job/158078396364)
line 901 and both Nix jobs requested the same line wrap for the Agent
assertion at `rust/src/client_launch_tests.rs:589`. Apply that diff and
retain the expanded test coverage.

[Node](https://github.com/link-assistant/router/actions/runs/51180124486/job/158072310103)
and [Bun](https://github.com/link-assistant/router/actions/runs/51180124486/job/158072310551)
both exercised local discovery precedence and the ten session cases.
The [security](https://github.com/link-assistant/router/actions/runs/51180123793)
and [fuzz](https://github.com/link-assistant/router/actions/runs/51180124157)
workflows passed. Source review also identified an inherited Cursor data
directory that could bypass the disposable home. Remove that override and
exercise both Cursor directory variables. Local execution remains unverified.

### Offline coverage review

On `72b116a5295c14edf456be14c886cff69568bcbd` all five workflows passed.
The [capture artifact](https://github.com/link-assistant/router/actions/runs/51190919156/artifacts/17604671585)
lists [14 offline cases and one separate host skip](offline-cases-72b116a52.txt).
The job installed Gemini and Qwen without running either binary. The other
three clients used a mock server with an explicit target. That leaves the
disposable listener and startup on a terminal untested with real binaries.

Extend the same offline tier with one request and one pseudo-terminal case
for each installed client. Inject only a loopback route after discovery,
use a disposable Git workspace and clear vendor credentials. Require the
fixture to receive the prompt and the executable to print the synthetic
answer. A live first-run screen proves startup only. Leave trust decisions
to the user. Source review also identified missing bounded decoding for
compressed Codex requests. Exercise the supported route and refusals in
JavaScript and Rust. These additions are locally unverified.

### First disposable vendor capture

On `a7c1123f269aa57c3e8e61aed4e9bb3f284efb3c` the
[capture](https://github.com/link-assistant/router/actions/runs/51199112621/artifacts/17607132603)
reported [nine successes and one failure](disposable-cases-a7c1123f2.txt)
at lines 118–144 of `real-clients.log`. All five pseudo-terminals reached
a live prompt. Codex, Gemini, OpenCode and Qwen completed a synthetic
exchange. Claude Code 2.1.332 exited with HTTP 400 before inference.
Its metadata identifier exceeded the 64-character Chat field limit.
The bridge validated that field before the temporary gateway discarded it.
Omit the private identifier before conversion on this route, preserve
strict validation on the general bridge, and test that no identifier
reaches the fixture. The JavaScript adapter also strips ephemeral cache
placement hints from Claude text blocks in this disposable session.

[Lint](https://github.com/link-assistant/router/actions/runs/51199112743/job/158140405478)
lines 902–960 and both Nix jobs requested four formatting changes in the
offline test sources. Commit `83113fa16` incorporates these diffs. The
[Node](https://github.com/link-assistant/router/actions/runs/51199112743/job/158137491153)
and [Bun](https://github.com/link-assistant/router/actions/runs/51199112743/job/158137491218)
jobs passed the request decoding cases at lines 581 and 882. The follow-up
Claude changes have no local execution evidence.

[Native tests](https://github.com/link-assistant/router/actions/runs/51199112743/job/158141374046)
passed the verification selector at line 7312 and request decoding at line
7375. The [coverage job](https://github.com/link-assistant/router/actions/runs/51199112743/job/158141374059)
at lines 12464–12508 measured 92,516 of 106,656 lines and required the
baseline increase from 86.724303 to 86.742424. Record the measured value.
Additional opt-in vendor cases cover installed Agent, Grok, Antigravity,
Pi and Cursor. Missing clients must produce visible skips. These additions
are locally unverified.

### Second disposable vendor capture

On `c8bcda3805fdcc5aadca129336b5524a2c6d131e` the
[capture](https://github.com/link-assistant/router/actions/runs/51204408316/artifacts/17609828796)
reached the next validation step. At lines 122–125 of `real-clients.log`,
Claude Code 2.1.332 returned HTTP 400 because Chat cannot perform Anthropic
`context_management` edits. The [filtered results](disposable-cases-c8bcda380.txt)
show nine successful cases, one failure and nine missing-binary skips in
this group. There was also a separate host prerequisite skip.

Follow [Claude's gateway guidance](https://code.claude.com/docs/en/llm-gateway-protocol#disable-pre-release-capabilities)
by setting `CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS=1` on that temporary
process. Also use [`CLAUDE_CODE_DISABLE_THINKING=1`](https://code.claude.com/docs/en/env-vars)
because the beta switch alone leaves adaptive thinking in the request and
Chat cannot continue signed thinking history. Preserve the refusal for
unrepresentable context edits. The new profile assertions and vendor
exchange remain locally unverified.

### Third disposable vendor capture

On `7fd48ae53b1b26f9a1dac448b1e02b1a959fe74c` the
[capture](https://github.com/link-assistant/router/actions/runs/51211499513/artifacts/17613158144)
passed the provider-control checks. In the [filtered log](disposable-cases-7fd48ae53.txt)
Claude Code stopped at the next check with HTTP 400 and
`messages[1] has unsupported role system` (original lines 122–125).
[Claude's protocol](https://code.claude.com/docs/en/llm-gateway-protocol#feature-pass-through)
uses mid-conversation system entries for reminders and attachments on
unrecognized gateway aliases, even without experimental betas.

The native Chat converter already preserves the order of text entries.
Its validator previously allowed only user and assistant roles in the
history. Allow system text when targeting Chat, keeping the top-level
system prompt in place. Refuse per-turn effort and non-text system blocks.
The JavaScript translator already preserved the role but also accepted
tool calls there. Add positive and negative regression cases to both
implementations and exercise the full temporary route. These changes
remain locally unverified.

### Successful exchanges with five installed clients

On `9b14b0f45a907eb5c9d3a9a78f0c13d8319a0591`, [Node](https://github.com/link-assistant/router/actions/runs/51217584677/job/158199470972)
lines 569–580 and [Bun](https://github.com/link-assistant/router/actions/runs/51217584677/job/158199470862)
lines 872–883 passed the disposable-session cases. The native run passed
the system reminder case at line 1991 and the session protocol and
ten-client profile cases at lines 6876 and 6880 of the
[coverage job](https://github.com/link-assistant/router/actions/runs/51217584914/job/158203670631).
Lines 12486–12531 recorded 92,539 of 106,664 lines covered and required an
increase to 86.757481%. Apply that measured baseline.

The [offline capture](https://github.com/link-assistant/router/actions/runs/51217584844/artifacts/17614947575)
at lines 106–148 of `real-clients.log` records
[ten executed disposable cases and explicit skips](disposable-cases-9b14b0f45.txt).
Claude Code 2.1.332, Codex 0.172.0, Gemini 0.71.1, OpenCode 1.19.6 and
Qwen 0.29.1 each reached a terminal or first-run prompt. Each also sent a
prompt through the temporary listener and printed the synthetic reply in
a separate one-shot invocation. The fixture injects the route after discovery.

The [job summary](https://github.com/link-assistant/router/actions/runs/51217584844/job/158203146892)
at lines 1429–1430 reports zero failures and ten skips. The Rust harness
also counts returning early for a missing prerequisite as a successful exit.
Nine skips cover missing Agent, Grok, Antigravity, Pi and Cursor binaries.
One covers the separate credentialed host test. Actual behavior of these five
clients, the reporter's environment and live provider availability remain
unverified. There was no local execution or free-provider traffic in CI.

### Pi credential lookup

[Agent Commander #100](https://github.com/link-assistant/agent-commander/pull/100)
merged at 21:49:23 UTC on 2026-12-22. Its [report](agent-commander-100.json)
records a fixture executable and both launchers using an environment reference.
Comparing that change with [Pi's model configuration](https://github.com/earendil-works/pi/blob/44b229acaec99398e1dc98a2dc7e63a7d53fd8cc/packages/coding-agent/docs/models.md#configure-a-compatible-endpoint)
and [template parser](https://github.com/earendil-works/pi/blob/44b229acaec99398e1dc98a2dc7e63a7d53fd8cc/packages/coding-agent/src/core/resolve-config-value.ts#L25-L87)
revealed a defect in the Router draft. A bare variable name is literal text.
Sending it as a bearer token would fail listener authentication.

Write `$LINK_ASSISTANT_TOKEN` to Pi's private `models.json` in both launchers.
The earlier native test read the token directly from the child environment,
bypassing the faulty reference. It now opens the file under the child's
`PI_CODING_AGENT_DIR`, resolves the reference there and uses it to request
the loopback catalog. Both languages check that an inherited directory is
overridden and the token value stays out of the file. Locally unverified.
The real Pi executable remains a separate verification prerequisite.
