# Issue #855 · Optional remote macOS release verification

The pipeline required five secrets for a private macOS QA check before it
could create a release. On three consecutive main revisions the secret
expressions resolved to empty strings and Auto Release exited before its
version and tag steps. The scheduled delivery check then found no successful
delivery of the affected source. The release can instead verify the shipped
macOS binaries against its local fixture on every run and perform the additional
remote check when all five QA secrets are available. [Issue #855](https://github.com/link-assistant/router/issues/855) · [PR #856](https://github.com/link-assistant/router/pull/856)

## Timeline (UTC)

| Time | Event | Evidence |
| --- | --- | --- |
| 2026-12-04 08:47 | A tagged v1.29.0 macOS job verified the downloaded archive. Its SSH step returned success with empty inputs and the lifecycle step skipped, leaving a green job without lifecycle evidence. | [Run 47284573861](https://github.com/link-assistant/router/actions/runs/47284573861/job/144928435803) · [full job log](evidence/v1.29.0-macos-lifecycle-144928435803.log.xz), lines 627–629 and 655–661 |
| 2026-12-04 09:11 | The correction developed for PR #851 made the five QA secrets mandatory before publication, required a pinned SSH host key, and added a loopback lifecycle fixture for PR validation. | [Introducing commit](https://github.com/link-assistant/router/commit/1ec42e8b1c3eecbdb6534cc7b9cc6ffbff6ea795) · [predecessor analysis](../issue-850/README.md) |
| 2026-12-04 12:39 | v1.30.0 became stable. The tagged job still ran the earlier workflow and skipped remote QA. This release predates the affected main pushes. | [Stable release receipt](evidence/latest-stable-at-investigation.json) · [v1.30.0 job log](evidence/v1.30.0-tagged-macos-lifecycle-145112134796.log.xz), line 652 |
| 2026-12-04 23:52 | A metadata-only check found none of the five QA names among repository or shared organization secrets. | [Previous secret-name receipt](evidence/prior-qa-config-receipt.json) |
| 2026-12-05 08:58 | After PR #851 merged, Auto Release failed on main `7e98e02d`, reporting all five names. | [Run 47498266287](https://github.com/link-assistant/router/actions/runs/47498266287/job/145616629458) · [job log](evidence/job-145616629458.log.gz), lines 1221–1222 |
| 2026-12-05 10:39 | The main run for the PR #854 merge `a5b9e508` failed at the same check. Two subsequent delivery runs found no passing delivery for that revision. | [Run 47506581123](https://github.com/link-assistant/router/actions/runs/47506581123/job/145643634533) · [job log](evidence/job-145643634533.log.gz), lines 1213–1214 · [first delivery](evidence/delivery-47511850813.json) · [second delivery](evidence/delivery-47559443739.json) |
| 2026-12-05 21:32 | The main run for the PR #853 merge `bf3af396` passed the JavaScript gate and package build. Auto Release again failed on the missing secrets before bumping the version. | [Run 47565909944](https://github.com/link-assistant/router/actions/runs/47565909944/job/145835378914) · [job log](evidence/job-145835378914.log.gz), lines 1305–1306 · [job and step inventory](evidence/jobs-47565909944.json.gz) |
| 2026-12-06 01:52 | The delivery verifier recorded the main run's failure and that stable v1.30.0 predates the requested source. | [Run 47594861403](https://github.com/link-assistant/router/actions/runs/47594861403/job/145910214816) · [job log](evidence/job-145910214816.log.gz), lines 1338–1369 · [delivery state](evidence/delivery-47594861403.json) |
| 2026-12-06 06:57 | Issue #855 was opened. The issue API listed no comments, required sub-issues or blocking issues during the investigation. | [Issue record](evidence/issue-855.json) · [timeline](evidence/issue-855-timeline.json) |

## Root cause and scope

- **Early coupling.** The same Bash command appeared before the automatic
  version bump (including recovery), before the instant version bump, and in
  tagged `publish` credential preflight. It treated an absent, empty or
  whitespace-only value as fatal. The observed failures were before the
  automatic version bump. Source review found the same behavior in instant
  and tagged publishing. No published failed instant run was needed to
  identify that path.
- **Late coupling.** npm, PyPI and stable promotion depend on a successful
  macOS job. That dependency prevents an unverified archive from being
  promoted. Omitting the whole job would either still block delivery or
  require allowing an ambiguous skipped result. The historical v1.29.0
  receipt shows the risk of treating a missing lifecycle as verified.
- **Recovery coupling.** Registry retry separately required the tagged
  run's remote lifecycle step to have succeeded. Merely making that step
  conditional would leave properly verified releases ineligible for retry.
  The verifier now checks the new tagged receipts explicitly and continues
  to recognize historical receipts with a successful remote lifecycle.
- **Downstream symptom.** Merged Source Delivery correctly identified that
  no successful delivery run existed for the exact revision and that
  v1.30.0 was older. The error originated in the precondition, so the
  delivery verifier needs no change.

The precondition and its cause are visible in the failed jobs. Additional
verbose mode is unnecessary. The new job emits a notice and adds a summary
with missing names, which distinguishes a remote skip from a QA failure.
The existing SSH and CLI step errors continue to report failures when
remote verification runs. Secret values remain confined to the three
steps that determine availability or use the relevant credentials.

## Alternatives and related components

| Option | Effect |
| --- | --- |
| Provision all five QA secrets | Restores the old workflow for a repository with an authorized private QA Router. The same QA deployment is needed for forks and other repositories that reuse the workflow. |
| Gate the entire macOS job on secret availability | Saves a runner when QA is unavailable but also removes verification of the released archive. Allowing a generic skipped prerequisite would hide whether any shipped command ran. |
| Move live QA to an independent workflow | Keeps registry credentials and QA isolated. An independently failed live check would no longer automatically block the release. |
| Keep the local fixture mandatory and condition the two remote steps | Verifies the downloaded binaries in both paths and preserves a fatal live check whenever its inputs are available. The existing Node fixture, the GitHub Actions step-output and summary files, and pinned OpenSSH cover the needed behavior. |

GitHub documents that an unset secret expression evaluates to an empty
string and secret expressions cannot be used directly in an `if`. Passing
the five values via the configuration step's environment and publishing
only a Boolean makes the condition visible without exposing the values.
A reusable workflow can also declare optional secrets, but would still
need this same check and a way to report its outcome to registry retry.
The original SSH feature requested native, secret-safe macOS client
management, which the local and configured remote checks both exercise.
Router owns all three failing calls and the retry policy. Repository code
search and the documented GitHub behavior found no shared upstream defect
to report. [GitHub Actions secrets](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets) · [Workflow commands](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands#setting-an-output-parameter) · [Router #188](https://github.com/link-assistant/router/issues/188)

## Requirements and checks

| Requirement | Implementation and evidence |
| --- | --- |
| Gather related logs and data, reconstruct the timeline, and identify every cause | The [evidence index](evidence/README.md) includes complete logs of the failing jobs and the historical macOS comparisons, run and step metadata, and exact delivery-state artifacts. |
| Restore release availability without the five private QA secrets | [Release workflow](../../../.github/workflows/release.yml) confines the secret check to the remote phase after mandatory package verification. The [JavaScript regression](../../../scripts/test/release-macos-lifecycle-workflow.test.mjs) exercises absent, empty, whitespace, partial and complete configurations and verifies that the condition applies to both remote steps only. |
| Preserve useful QA for full configuration and fail on actual regressions | The released archive's native smoke checks and [local lifecycle](../../../scripts/test/release-macos-lifecycle.test.mjs) are mandatory. The same dependency still gates publication and promotion with the provenance check. A configured SSH or live lifecycle failure fails that job. |
| Apply the behavior to every release path and preserve exact-tag recovery | Automatic, recovery, instant and tagged preflight no longer read QA secrets. [Registry retry checks](../../../experiments/issue-715/test-release-retry.py) accept both intended new receipts and a historically verified remote lifecycle while rejecting missing, mixed, duplicate, cancelled and failed evidence. Tagged audit, attestation, package hash and registry gates continue to apply. |
| Document the fix and determine whether an upstream issue or further diagnostics are required | The alternatives and source references above explain the documented host behavior. The [testing tiers](../../testing-tiers.md#macos-release-lifecycle) and [registry retry guide](../../ci-cd/registry-publishers.md#retry-an-existing-release) describe recovery and configuration. |

## Reproduce the original failure

The five assignments match what GitHub Actions supplied on the failing jobs.
This reads the original script from the immutable main revision and invokes
only the credential check.

```bash
git show bf3af39679d2b30be441d80f3a79d2093e616864:scripts/check-release-lifecycle-secrets.sh |
  env ROUTER_SSH_TARGET= ROUTER_SSH_KEY= ROUTER_SSH_KNOWN_HOSTS= \
    ROUTER_REMOTE_ADDRESS= ROUTER_HOST_CLI_TOKEN= bash
```

The predecessor exits 1 with all five names. The JavaScript tests exercise the
new step through its real environment and output files and assert exit 0
with `configured=false` and a visible skip for missing inputs. The workflow
regressions and PR macOS matrix exercise the policy and local fixture.
Production proof comes from an immutable tagged publish run with a successful
shipped-binary lifecycle, provenance and registry publication. A real QA pass
additionally requires a configured private endpoint.

## PR follow-up on placeholder-only changes

The maintainer reported that the issue solver's initial commit and its
revert both caused CI/CD activity despite changing only the generated root
`.gitkeep`. Each commit created 17 workflow records. Job inventories count
runner jobs with recorded steps, including the required policy verdict and
the independent Git history scan. Runner seconds sum those job intervals
and exclude time queued before a runner starts.

| UTC on 2026-12-06 | Revision and event | Selectors run | Runner jobs | Runner seconds |
| --- | --- | ---: | ---: | ---: |
| 07:06 | [`40be21fb` opened the draft with the marker](https://github.com/link-assistant/router/pull/856/commits/40be21fbe59afbe04b8657c4fe86284d128d2890) | 7 | 9 | 134 |
| 07:34 | [`706da7f6` supplied the previously verified source](https://github.com/link-assistant/router/commit/706da7f6efcc4b5217f8b2fb734e8123a13eb301) | 16 | 147 | 29,787 |
| 09:06 | [`676faf06` removed the marker](https://github.com/link-assistant/router/pull/856/commits/676faf06a2e608adf25a68fd3bf7df480c6d162e) | 16 | 18 | 266 |

All seven initial selectors proved the one-path merge diff and skipped their
JavaScript gates. All sixteen cleanup selectors recovered the previous
successful merge and did the same. The source change between them exercised
the JavaScript and native lanes. Checkout and scope computation accounted for
63 and 210 of the 134 and 266 summed runner seconds for the two marker events,
respectively. A separate source review found that an empty synchronization commit
previously returned the complete PR selection before checking equivalent-tree
evidence. [Maintainer feedback](https://github.com/link-assistant/router/pull/856#issuecomment-7454885365) · [Raw follow-up evidence](evidence/README.md#placeholder-only-pr-feedback)

Workflow policy now selects its own checks and twelve PR workflow profiles
from one read-only checkout. Each selected profile runs its original
same-SHA JavaScript gate before its downstream jobs. The shared run keeps
separate TypeScript receipts for each profile and for both benchmark revisions.
The selector also compares empty commits with the previous tested merge.
The selector schedules work if history is incomplete or inputs changed. GitHub keeps the
standalone Release, Security and Fuzz workflow identities for tag and retry
receipts, CodeQL uploads, and the scheduled fuzz reporter's write permissions.
The required policy verdict and the independent introduced-history secret scan
still report their own check results.

The first hosted ready run showed that GitHub propagated the skipped child
selector through successful JavaScript jobs. The grouped downstream jobs now
use an explicit cancellation check and require success from every direct
prerequisite, including the immutable benchmark base and the upgrade build.
[Hosted ready run](https://github.com/link-assistant/router/actions/runs/47633972528) · [GitHub job dependencies](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_idneeds)

The Actions CodeQL gate also required re-review when the profile suffix
changed the JavaScript workflow file digest. The new SARIF contained the
same twelve reviewed rule, file and fingerprint combinations. The acceptance
records pin those exact findings to the updated file, and the gate still
rejects any changed fingerprint or finding count.
[CodeQL Actions job](https://github.com/link-assistant/router/actions/runs/47633390481/job/146032459450)

GitHub trigger path filters are limited to the first 300 paths and can leave
required checks pending. `dorny/paths-filter` offers in-job path matching,
including changed-file results from GitHub's PR API. Router uses local Git
diffs to also inspect marker content and compare previously verified merge
trees. A reusable-workflow dispatcher shares those comparisons and retains the
required check. The existing per-profile selector still handles main,
scheduled and manual events. GitHub's documented trigger and reuse behavior
match the observed hosted runs. The separate runner fan-out originates in
Router's workflow graph. [GitHub path comparisons](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#git-diff-comparisons) · [Reusable workflows](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows) · [Paths Changes Filter](https://github.com/dorny/paths-filter#supported-workflows)

To reproduce the runner overhead, open a draft containing only the generated
root marker, push a source change and wait for its checks, then revert only the
marker. Count jobs with steps for each head to measure runner usage.
The [scope regression](../../../scripts/test/ci-scope.test.mjs) covers marker
creation, cleanup, a tree-empty commit, and missing or mismatched prior
evidence. The [workflow audit](../../../scripts/test/manual-development.test.mjs)
checks exact caller permissions, draft conditions, receipt names and required
check wiring.
