# Router CI investigation for [#920](https://github.com/link-assistant/router/issues/920)

[PR #921](https://github.com/link-assistant/router/pull/921) starts from main at
`800ca5f8dbe88d63995db72d4f52f259b143d32e`. The [issue snapshot](issue.json)
lists 21 runs on several revisions. Fourteen succeeded, six failed or were
cancelled, and one skipped. The initial issue comments, sub-issues, PR discussion,
inline comments and reviews were empty. No screenshots were attached.

## Evidence

[Archive receipts](archives.tsv) identify the original downloads for all 21 runs,
four attempts at publishing v1.34.0 and an older release. [Excerpts](excerpts.txt)
use one-based line numbers in the named job log, or the combined delivery log.
The [retention query](retention.tsv) covers all eight incomplete tags. For each
run, `gh api repos/link-assistant/router/actions/runs/RUN_ID/logs` returns the ZIP.
For earlier attempts use `runs/RUN_ID/attempts/N/logs`. The delivery text came from
`gh run view 51970314589 --repo link-assistant/router --log`. Original downloads
stay locally under `runs/` and mutable responses under `live/` to avoid publishing
runner metadata. Tracked TSVs include job IDs, conclusions, times where available,
and failed steps. The empty ZIP for the skipped workflow has no steps to inspect.
[Related changes](related.txt) include the release policies from PRs #872 and #875.

## Timeline, requirements and regression coverage

All dates are UTC in 2026. Source changes and proposed checks below require
same-commit CI evidence. A green PR cannot restore a tagged asset.

1. **Verify GitHub Releases.** The Dec 26 inventory in run 51952880741
   (job 160630329521, lines 1185–1256) found eight incomplete stable releases.
   Latest provenance passed independently. The historical audit must keep failing
   until the files exist. It now tells maintainers how to distinguish a retry from
   a provenance-sensitive restore. The inventory uses each tagged workflow's
   matrix, including older checksum names. See `scripts/check-historical-releases.mjs`
   and `experiments/issue-865/`.
   * v0.72.0 through v0.76.0 and v0.116.0 predate tagged replay. Delivery log
     lines 5241–5246 link six possible parent runs. GitHub returned HTTP 410 for
     their logs and no retained artifacts. The parent records show packaging or
     release creation failures or cancellation. Missing version steps prevent
     identifying a verified publication or a more specific cause.
   * For v1.15.0 on Sep 30, run 36764352534 records a missing rust-script
     executable at upload on all four platforms (lines 1974, 1978, 1984 and
     1988 in the respective logs). Current packaging already installs it.
     Only Docker build records and coverage remain. These seven tags pin
     serde_json 1.0.150 or 1.0.151, below the 1.0.157 audit floor recorded by
     recovery. A patched release cannot supply the original, verifiable payloads.
   * For v1.34.0, stable promotion completed Dec 23 at 14:39. Both Darwin jobs
     were cancelled in attempts 1 and 2 of run 51349756172. AMD64 completed
     during attempt 3. ARM64 failed to acquire a runner again in attempt 4 on
     Dec 24. See [annotation](runs/159160750492.annotations.txt), [publication
     receipts](tracker.tsv) and [live asset names](runs/asset-inventory.tsv).
     The archive, SBOM and checksum are absent. The three automatic retries
     are exhausted. A release operator can retry the original failed jobs after
     checking capacity and tag identity. Do not move a tag, fabricate provenance
     or publish credentials from PR CI.
2. **Merged Source Delivery.** On Dec 26 run 51970314589 delivered the current
   source successfully. Reconciliation failed at lines 5247–5248 for the older
   v1.34.0 files alone. Reproduce with a newer stable release, an exhausted
   tagged run and a cancelled packaging job with no steps. The new
   `release-recovery.test.mjs` case verifies that the terminal record and visible
   historical finding survive, with no new dispatch. A direct trigger, latest
   version, registry gap or undeclared name still fails. The historical verifier
   still reports the missing files. The retry budget and permissions are unchanged.
3. **macOS Keychain.** Run 47872204909 on Dec 7 stopped before a runner was
   assigned ([annotation](runs/146853690038.annotations.txt)). No Keychain
   assertion ran. Later commit `a1778343f` disabled this CI path under the Linux
   test policy. The source and local credential tests remain. The protected
   Darwin packaging jobs remain active. See `scripts/test/linux-only-ci.test.mjs`.
4. **Dependabot Health.** PRs #880, #881, #883, #886 and #890 opened Dec 11.
   On Dec 25 run 51843639098 lines 286–290 correctly reported 14.4 days with
   zero rebase banners. The [open PR list](dependabot.tsv) and [checks](dependency-checks.tsv)
   are snapshots, with checks in descending PR number for the five affected PRs.
   This branch applies the Rust image digest in both consumers, Alpine 3.25,
   PHP CS Fixer 3.95.33, Vite 8.4.1 with React plugin 6.3.1, and Kotlin 2.5.0.
   The Composer change isolates the requested package to preserve unrelated
   lock data. Health still depends on the live PRs closing or being superseded.
   Keep the strict greater-than-14-days or greater-than-two-banners policy.
   On malformed later pages, an unexpected state or missing author could
   silently exclude a bot. The health test covers both and explicit nulls.
   [Upstream report](https://github.com/link-foundation/python-ai-driven-development-pipeline-template/issues/224).
5. **Downstream Operations and Contracts.** In run 51865601872 the Node 20 job
   spent 23:47:35 Dec 25 to 00:32:32 Dec 26 fetching all heads and tags
   (lines 105–106). The [45-minute deadline](runs/160352576711.annotations.txt)
   fired before tests. Node 24 and 26 completed in about four minutes. The
   transport stall itself is unexplained. No timeout was raised. Depth two
   includes both parents of GitHub's PR merge, supporting contract reads,
   semver's git archive and the mutants base diff. [Checkout documentation](https://github.com/actions/checkout#checkout-head)
   describes fetching the parent. The Linux workflow regression checks all
   three consumers. Keep full history for arbitrary benchmark bases, secret
   scans, provenance, version checks and release history.
6. **Mutants.** Run 51925135615 on Dec 26 failed in Bun at lines 1017–1056,
   before any mutation. The lease fixture starts a managed daemon before it
   tests delayed commit. The cleanup rejection masked the startup error.
   A late exit listener, lost IPC or a failed spawn with only a close event
   could strand the wait. [Node child process events](https://github.com/nodejs/node/blob/main/doc/api/child_process.md)
   distinguish close and exit. Observe both immediately, signal only the owned
   child and retain its handle until termination. Escalate within the original
   four seconds. Preserve the initial error even if cleanup fails. The exact
   first startup error was lost. Set `ROUTER_MANAGED_TRACE=1` to capture phases
   and child status without config, tokens or message contents. Regression
   coverage includes early exit, close-only and IPC loss in
   `js/test/native-managed-startup.test.mjs` and the existing real daemon
   fixtures on both Node and Bun. The gate remains fatal.
7. **Successful, skipped and warning-bearing runs.** Run 51943766008 skipped
   because recovery accepts failed tagged dispatches, not a successful main
   pipeline. No retry was warranted. Runs 47498272827 and 51773556167 logged
   a managed updater rehash warning for a multi-certificate CA bundle.
   [OpenSSL rehash](https://github.com/openssl/openssl/blob/master/doc/man1/openssl-rehash.pod.in)
   expects single objects. The three OpenAPI 3.1 notices in generated-http are
   the exact upstream beta message already distinguished from unexpected
   diagnostics by `scripts/ci/check-openapi-generator-log.mjs`. CodeQL printed
   deprecated input descriptions in metadata. No deprecated invocation follows
   from that text. Keep unknown warnings and errors visible. Pipeline, real
   clients, soak, fuzz, mirror, benchmarks, docs, links, secret scan, security,
   workflow policy and upgrade matrix had no additional failing annotations.

## Verification boundaries

[Template comparison](templates/README.md) covers all six requested projects
and the guide. The hook runner was unavailable. Manual staged checks covered
whitespace, final newlines, conflict markers, added-file sizes, YAML documents,
TOML and Python debugging statements where applicable. No hook bypass flag was
used. No local tests, builds or compiler diagnostics were run. Use the PR checks
for Node, Bun, workflow tooling, dependencies and downstream evidence.
