# Issue 878 investigation for [PR 879](https://github.com/link-assistant/router/pull/879)

## Evidence and reproduction

The December 16 issue snapshot lists 21 runs. Its December 9 comment also
names older attempts. The union is 33 distinct IDs. See runs.tsv for creation
time in UTC, result and exact commit. The empty sub-issue, review and inline
comment files record empty API results at collection. The previous drafting
session failed on account access before addressing CI.

Join evidence.tar.part* in numeric order and extract the TAR in a fresh directory.
Decompress mutants.zip.xz to raw/49659034343.zip. Run
`sha256sum -c SHA256SUMS` there. The archive was compared against the local
files before committing. Each run ZIP retains GitHub's job logs. Use the job
filename and one-based line number in diagnostics.tsv. Skipped workflows can
return empty archives. Run 32949273299 returned HTTP 410, preserved as JSON.
The extra 36764352534 log and legacy-failures.tsv cover upload failures.

## Sequence, remedies and gates

- December 7, 47872204909. Keychain job 146853690038 never acquired a
  hosted Mac. GitHub returned no steps or runner name and the three messages
  in keychain.txt. Commit a1778343f subsequently removed this job from active
  CI under the Linux-only policy. Preserve the test and its opt-in local
  instructions. No Keychain success can be inferred. Retrying this old SHA
  cannot validate current code.
- December 9, 21:04 UTC. After #877 and #876, main cd6c8d8 had 2,523 README
  lines (48404917272, line 609). Move the directory diagram to the linked
  guide, retaining the existing section anchor and 2,500-line gate.
- 48404917386 reported three stale catalogs on every Node version. Compare
  the two inventory objects from 49659034343 at contract_inventory_test.rs:45.
  Each of 62 operations lacked the two global subscription switches from
  rust/src/cli.rs. Restore all copies including the crate asset manifest.
  The TS copy still claimed 1.24.1 because the generator omitted it. Include
  it in generate-contracts.py --check and release generation. Verify in the
  bindings matrix, shared asset check and Rust inventory test.
- 48404917755 lint line 899 showed the credential refusal formatting diff.
  The cache report at 1097 then warned about an absent server even though
  compilation was skipped. Require a started cargo-check step before reporting
  lint counters. Keep reporting on compiler failure. Tests and coverage exited
  101 because Rust 1.100 denies both deprecated fetch_update calls. Apply the
  compiler's try_update replacement with identical ordering and closures.
  The Linux policy receipt used to come after tests, so early failures also
  reported absent Windows and macOS jobs. Record the policy first and retain
  mandatory job success. Both workflow assertions cover this ordering.
- Security 48404917165 and 49429361436. The JS review digest expired on the
  addition of la_rc_ redaction. Line 75 still fingerprints validated tokens
  for grouping. Renew only its exact source digest and evidence URL. Remove
  interpolated test secrets at both Rust sinks, retaining the assertions.
  Recheck with the SARIF gate. No global exclusion or audit exception added.
- December 15, 21:16 UTC. GHSA-rfgr-cjwv-66j6 covered semver 7.7.4 pinned
  by @peggyjs/from-mem. This explains the later npm audit difference on
  unchanged source. Scope the 7.8.6 override to that edge. The ECDSA yank
  independently broke both audited Rust locks via jsonwebtoken and P-256/384.
  Use the registry checksum for 0.17.1 with existing elliptic-curve 0.14.3.
  Recheck both audits (49690773620, lines 1164 and 1450).
- December 15, 22:05 UTC. Fifteen mutation shards failed the catalog baseline.
  Shard 4 line 9351 instead saw an apparently live Claude process missing
  HOME. A concurrent fixture kills its child, and Linux can return empty
  environ between reading status and inspecting an exiting process. This
  race is inferred. Route empty reads through the existing bounded recheck.
  The new regression distinguishes an exited PID from a persistently unknown
  writer. Retain the refusal for the latter.
- December 16, 49736902541 line 1484. No successful publication for the
  merged SHA followed the failed native and audit jobs. A skipped recovery
  listener on a non-tagged event is expected. Require the next eligible
  main publication and exact delivery receipts. A PR cannot certify them.
- 49701173960. All seven pages in release-pages.tsv have zero assets.
  The 1.15.0 upload job could not find rust-script (exit 127). The 0.116.0
  creation step failed and its logs expired. The other five tags lack a
  proven recovery run. The two newer source locks also fail today's audit
  for serde_json 1.0.151. The API returned only Docker build records and
  coverage across both source runs. Historical repair requires independently
  authenticated original bytes or authorized, audited exact-tag rebuilding
  and provenance. Never attach current binaries under old versions. Keep
  verification fatal until the missing assets can be verified.

## Template comparison and remaining evidence

The TAR includes six complete non-truncated Git tree responses and source
archives pinned to their SHA. files.tsv compares 2,193 paths by content with
the working tree. templates.tsv lists 693 workflow, action, script and related
paths with control markers. These are comparison aids, not execution evidence.
raw/practices.md is the retrieved Hive Mind guide. Apply its controls as follows.

| Peer | Applicable controls and Router counterpart |
| --- | --- |
| JavaScript | Keep change scope, Node/Bun gates, lock audits and public link retries. Reported matching semver issue in upstream.txt. |
| Rust | Keep same-SHA stages, fatal Clippy, native tests, lock audits, SARIF checks and native image builds. Use release receipts to distinguish missing steps from success. |
| Python | Keep uv lock audit, bindings matrix, Dependabot health and package identity verification. |
| Java | Reuse workflow lint, permissions, deadlines and concurrency policy. No separately published JVM package was identified. |
| Go | Preserve scoped dependency checks and native multiarchitecture builds. Generated consumers do not require a separate release pipeline. |
| PHP | Preserve link validation, secret scanning and actionlint checks. No independent Composer distribution was identified. |

Keep merge-result verification, changelog fragments, preflight and trusted
publisher checks. The peer rerun helpers address hosted capacity. Replaying a
privileged release workflow without exact receipts is unsafe, and the affected
Keychain job is no longer scheduled. Transient documentation retries in the
logs succeeded. No broken links were established by those notices.
The source comparison does not certify every peer control or language.
Local Rust and repository test execution were left to CI. Hook equivalents
are run separately before commits. No release or parity claim is made.

## PR cycle 259df66b

Concatenate cycle-259df66b.tar.part* for the native pipeline ZIP (49804798787),
coverage ZIP and scope log (153446148373). The four JS stages, tests, audit,
Security and Workflow policy passed. Clippy job 153448617396 found four
16,440-byte futures and four test idiom issues. Box the four futures, use
map_or_default and path comparisons, and spawn both writers with eager array
mapping before joining them. Job 153449770143 recorded 91,371 of 105,545
lines (86.57% vs 86.59%). Exercise the previously uncovered recording I/O,
profile markers and disappeared credential paths. The original floors apply.

The draft push and ready events arrived in the same second. Workflow policy
49804798483 and Fuzz 49804798174 were cancelled. The surviving workflow
selected the bindings and mutation profiles but skipped the ready-only jobs.
Separate draft and ready PR concurrency groups in those two workflows.
The workflow regression rejects the original colliding group. Verify the
selected jobs actually start on the next ready head.

## PR cycle eb2aab47

Join cycle-eb2aab47.tar.part* for workflow 49809634849. All eight mutation
shards ran successfully. Jobs 23, 24 and 26 (lines 1884, 1888 and 1890)
passed contract generation and then exposed stale declarations. Regenerate
the two subscription fields in all TypeScript and Python option types.
The separate binding check used to read the old catalog when contracts
drifted. Check both layers against the same in-memory source on that error
path. The new fixture adds a global flag without changing the working tree
and requires both diagnostics. Keep both original freshness checks.

Job 25 lines 3618 and 3629 reported GHSA-q8xj-qg45-4pvq and
GHSA-fhrc-5gm6-wm85 in the generated HTTP consumer. Update the locked
Guzzle and PSR-7 releases within the existing Composer constraints. The PHP
template's lock does not include Guzzle. Retain the Composer audit.

Join cycle-native-eb2aab47.tar.part* for 49809634794. The Linux tests,
lint, and dependency audit passed. Coverage job 153475686425 improved
from a baseline of 86.586790 to 86.624789 and required the exact new
value to be committed. Apply the emitted diff and rerun the unchanged gate.

## Historical release recovery audit

The seven stable releases still have zero assets. All seven workflows
predate tagged publish mode. Their Cargo locks pin serde_json 1.0.150
(v0.72.0 through v0.74.0) or 1.0.151 (the other four). Both fall in the
range rejected for RUSTSEC-2026-0649 and RUSTSEC-2026-0650 by
`serdeJsonReleaseDefect` in scripts/release-recovery-state.mjs.
Replaying an old workflow cannot safely substitute for asset recovery.

The August receipts list each parent run ID, selected job IDs, names,
conclusions and failed or cancelled step names, then the empty artifact
list and HTTP 410 log response. Compare the
[earlier job records](../../../857/pulls/858/github/historical-jobs).

| Tags | Parent runs | Failure and evidence |
| --- | --- | --- |
| v0.72.0, v0.74.0, v0.75.0, v0.76.0 | 31820812402, 31867287226, 31873524247, 31883615151 | Both architectures failed. The shared CycloneDX override already contained the extension, producing a double suffix. The [saved v0.76.0 log](../../../184/pulls/185/ci-logs/ci-cd-pipeline-31883615151.log#L21092) shows the missing file at lines 21092 and 24968. The earlier three have the same source defect. [PR 185](https://github.com/link-assistant/router/pull/185) corrected the basename. |
| v0.73.0 | 31866291060 | Creation and publication were cancelled. PR 185 restored the release page and restricted cancellation to PRs. |
| v0.116.0 | 32949273299 | [PR 325](https://github.com/link-assistant/router/pull/325) records HTTP 422 for a 139,121-character release body. [PR 326](https://github.com/link-assistant/router/pull/326) added page backfill. Binary publication was skipped. |
| v1.15.0 | 36764352534 | The [archived log](../../../648/pulls/649/ci-logs/ci-cd-pipeline-36764352534.log#L71081) shows missing rust-script after attestation at lines 71081, 73093, 75116 and 77135. Commit 6364393c9 fixed the job setup. |

For v1.15.0, native-attestations.json records the subject digests from
GitHub attestation pages 51594982, 51595265, 51596619 and 51596725.
native-bundles.json contains the four public Sigstore bundles retrieved
by archive digest from the repository attestations API. Each names an
archive, SBOM and checksum. The workflow ran on parent 906d9ff68.
Its release job checked out 7804433a9 and required the tag, release commit
and checkout to agree before building. Distinguish those two revisions
when checking provenance.

No matching files were retained in Actions. The bundles supply identifiers
for a future search and cannot restore the twelve payloads. Before any
upload, independently verify each candidate against the signed provenance,
workflow identity, tag and expected digest. No signature or payload
verification is claimed here. Recovery requires original files or a
maintainer decision on audited reconstruction under the security policy.
Keep the historical verifier fatal and preserve tag and channel identity.
