# A saved port could block all three launch modes

[Issue #905](https://github.com/link-assistant/router/issues/905) ·
[Follow-up](https://github.com/link-assistant/router/issues/905#issuecomment-8068394180) ·
[PR #918](https://github.com/link-assistant/router/pull/918)

## Evidence and timeline

- **December 22, 19:41 UTC**. The [original terminal report](issue.json)
  names Router 1.33.0. Claude, Qwen, Gemini, Cursor and Agent returned to
  the shell. Clap rejected agy. The [first investigation](../906/README.md)
  traces the silent error path, eight-client parser, Docker dependency and
  lack of an automatic upstream. The transcript has no exit codes, vendor
  versions or machine logs to distinguish every original preflight failure.
- **December 22, 21:49 UTC**. Agent Commander merged [Pi support](../906/agent-commander-100.json)
  following the [reproduction and workaround](../906/agent-commander-99.json).
- **December 23, 03:02 UTC**. [PR #906](pr906.json) merged as
  `84e446206`. Router released 1.34.0 at `f65dcec9d`. Historical
  [offline results](../906/disposable-cases-9b14b0f45.txt) cover five real
  clients and list the missing executables.
- **December 25, 14:12 UTC**. The [new transcript](issues-905-comments.jsonl)
  identifies persisted configuration and a refused TCP connection at
  127.0.0.1:18080. Starting `router serve` did not change that selection.
  The local flag reported no listener. The managed flag repeated the stale
  endpoint. The token fragment in this capture has been redacted.
- **December 25, 21:17 UTC**. [Initial PR state](pr.json). The adjacent
  [sub-issue](issues-905-sub_issues.json), [conversation](issues-918-comments.json),
  [inline](pulls-918-comments.json) and [review](pulls-918-reviews.json)
  captures were empty at intake. No screenshots, additional client logs or
  machine configuration were attached. See [upstream revisions](upstreams.jsonl).

## Reproduction and fault isolation

Use a disposable home with a saved `router server use http://127.0.0.1:18080`
and leave that port closed. From a terminal with the client installed, compare
`router with --verbose claude`, `router with --local claude`,
`router with --local -- claude` and `router with --managed claude`. Repeat
with a healthy local Router on 8080, then with a stopped managed container
record. Record exit status and redacted launcher diagnostics. Keep free
traffic out of automated runs by injecting the loopback fixtures below.

1. In the released native launcher, `local_session::automatic` declined
   discovery on the mere existence of a saved URL or managed state.
   `managed_server::resolve` selected the saved URL before it examined the
   forced Docker option. Both paths explain the same failing port.
2. The local option disabled the disposable fallback. The general discovery
   helper skipped all probes if managed state existed. A stopped record can
   therefore mask even a healthy server. The report does not establish that
   this file existed or which port and health response the manual server
   provided. The launch-specific probe now checks live candidates independently.
3. JavaScript also selected persisted and managed targets ahead of the
   fallback. The temporary launch callback now invokes discovery first.
   Both implementations limit credential reuse to the discovered origin.
   They keep normal selection for global configuration and explicit deployments.
4. An authenticated but empty local catalog could stop the client before
   spawn. A distinct empty-catalog error allows fallback after credential
   cleanup. A rejected credential, malformed catalog or failed cleanup stays
   an error. File-based clients get a compatible ID in automatic mode.
5. The old provider loop chose one ID before probing and persisted a single
   result. A broken first choice suppressed its siblings. Catalog discovery now
   checks distinct eligible models in order, rejects contradictory prices and
   preserves successful answers when the provider stops accepting requests.
   The first alias stays stable and additional selectors fit Gemini paths.
   Old single-ID entries expire on their existing seven-day schedule.

## Requirement and verification map

All changes in this draft are unverified locally. The source-only rules
prohibit local tests, builds and live experiments. Prior results below apply
only to their recorded revisions.

| Requirement | Implementation and evidence to check |
| --- | --- |
| Bare and standalone launch, local reuse, managed override | Both native entry points share `with_command.rs`. Compare the stale selection cases in `rust/src/local_session_tests.rs` and `js/test/native-local-session.test.mjs`, including a healthy alternate port, unchanged selection and origin-bound token. Forced Docker skips stored selection. |
| Temporary configuration and lifetime | Follow [Formal AI's temporary homes](https://github.com/link-assistant/formal-ai/blob/f59a3198c10300ad25e8589bae98c527ebca0f01/data/seed/client-integrations.lino). Use the existing process wrapper, owner-only profile, random token and OS-assigned loopback port. Check directory removal, listener shutdown, startup failure, authorization and budgets in both session suites. |
| Every client | Fixture profiles cover Claude, Codex, Gemini, Qwen, OpenCode, Agent, Grok, Cursor, Antigravity and Pi. [Earlier real binaries](../906/README.md#successful-exchanges-with-five-installed-clients) demonstrated terminal startup and synthetic replies for the first five. The other five need installed binaries for `rust/src/local_vendor_tests.rs`. Cursor requires a native account for chat and uses the HTTP MCP tool `ask_router`. |
| Antigravity and Pi upstream | [Hive Mind](https://github.com/link-assistant/hive-mind/blob/e77820aea1fd382d4010a8e39187dda1e7440ffb/src/lib/agents/tools/antigravity.mjs#L62-L78) uses per-run settings. [Agent Commander](https://github.com/link-assistant/agent-commander/blob/70dd34071f8edd3a2a1a97aff666101e444f9260/js/src/tools/index.mjs#L24-L27) now registers agy, antigravity and Pi. Router can invoke them directly. Pi references the run token through its environment. No remaining external registration defect was identified. |
| All answering free models in temporary Claude | Verify multiple picker entries in both profile suites. The disposable gateway exposes the successful subset of the eligible catalog. A reusable authenticated Router keeps its own authorized models. No third-party model is added to that server or the user's profile. |
| Availability, quota and caching | `rust/src/local_provider_tests.rs`, the native concurrent discovery case and JS session suite cover missing lists, explicit pricing, duplicate IDs, minimal hi payloads, malformed answers, quota stops, seven-day positive and negative caching and legacy entries. The provider lock and negative reservation protect concurrent launches. A provider health or auth response cannot demonstrate inference. No portable free ping contract was found. |
| No free providers in Actions | Both entry points check the process and invocation environment before automatic discovery. Fixtures replace transport or use loopback. CI and opt-out cases check that cached routes are also disabled. Live availability remains unverified. |
| Diagnostics | Use `--verbose` before the client. Native logs record selected endpoint, local fallback, provider cache hits, available counts, timeout and refusal. Existing launcher diagnostics redact secrets. Preserve status and sanitized stderr if an installed client still exits. |

## Comparing provider sources

The [five-source comparison](../../../../../../docs/use-cases/free-providers.md)
includes aliases, registration requirements, retired offers and exclusions.
The December 25 [freellmapi registry](https://github.com/tashfeenahmed/freellmapi/blob/13acc91df9319a3911b97bd6b7b0bc68554b21a5/server/src/providers/index.ts#L172-L178)
adds Numes, Mixlayer, NagaAI and Gonka Broker. Pinecone embeddings and SerpApi
search do not supply a chat backend. NagaAI and Naga share one origin.
The [authentication inventory](https://github.com/tashfeenahmed/freellmapi/blob/13acc91df9319a3911b97bd6b7b0bc68554b21a5/docs/en/providers/01-supported-platforms.md#L11)
also includes decision and search services. OVH's reported annual anonymous
allowance could be exhausted by the check itself. AI Horde supplies queued
text for MCP. [OmniRoute's Kilo listings](https://github.com/cheaper-inference/OmniRoute/blob/e46bd2c57b82f51453ffe31d9a48d13c32a608d1/open-sse/config/freeModelCatalog.data.ts#L356-L384)
show several IDs per endpoint. Its [Kilo Code adapter](https://github.com/cheaper-inference/OmniRoute/blob/e46bd2c57b82f51453ffe31d9a48d13c32a608d1/open-sse/config/providers/registry/kilocode/index.ts)
specifies the anonymous bearer and editor header. Router identifies itself.
Registration alone cannot establish entitlement, remaining quota, support
for tools or a working answer. The discovery loop needs a successful list
and a real assistant response before offering a model.

## Hosted verification on December 25

At `8b6bcd3b1` the [native run](https://github.com/link-assistant/router/actions/runs/51851065999/job/160307708343)
passed the stale-selection and multi-model quota regressions (combined log
lines 17455 and 17507). Coverage passed. The [real-client job](https://github.com/link-assistant/router/actions/runs/51851065998/job/160305811482)
exercised Claude, Codex, Gemini, OpenCode and Qwen against loopback. Read
the [skip records alongside the test results](disposable-cases-8b6bcd3b1.txt).
Nine disposable cases returned early for five missing binaries. This
artifact cannot establish live provider availability.

The [format job](https://github.com/link-assistant/router/actions/runs/51851065999/job/160306144521)
at lines 902–930 requested two line-wrap changes in the Rust tests. Both
Nix checks reported the same diff. The [link checker](https://github.com/link-assistant/router/actions/runs/51851021098/job/160305056267)
at lines 718–737 reported HTTP 403 for the existing execve manual citation.
The follow-up applies the wraps and cites the same passage in the pinned
manual source. A [checkout](https://github.com/link-assistant/router/actions/runs/51851065998/job/160306091276)
timed out during fetch (lines 136–138). The next revision needs a fresh
run of all checks. No workflow thresholds or deadlines changed.

At `1a9b105f7` the [workflow checks](https://github.com/link-assistant/router/actions/runs/51854324745)
passed, including documentation links, both Nix platforms and the same five
installed clients. The [native tests](https://github.com/link-assistant/router/actions/runs/51854324689/job/160317761477)
and coverage passed. The [Clippy log](https://github.com/link-assistant/router/actions/runs/51854324689/job/160317010639)
at lines 1358–1514 requested documentation quoting, two visibility changes
within private modules, a direct boolean result and four diagnostic assertions.
The follow-up compares exact cache contents at expiry boundaries. Verification
of that follow-up belongs to its own revision.

At `9131bf961` all five workflows passed. The [fixture log extracts](fixture-cases-9131bf961.txt)
preserve the cases that actually ran in [Node](https://github.com/link-assistant/router/actions/runs/51857924675/job/160325926527),
[Bun](https://github.com/link-assistant/router/actions/runs/51857924675/job/160325926448)
and [Rust](https://github.com/link-assistant/router/actions/runs/51857924675/job/160327865421).
The [installed clients](https://github.com/link-assistant/router/actions/runs/51857924622/job/160327262978)
produced the same disposable results and skips as the first capture.
A log audit found that the JavaScript commands select `test/native-*.test.*`,
so the managed credential case in `local-router-discovery-draft.test.mjs`
was outside both runs. The follow-up moves it into the active local session
suite and checks the public target selection path with both a saved URL and
an environment URL. Verify its named result in both runtimes after the push.
