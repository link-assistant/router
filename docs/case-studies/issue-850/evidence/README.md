# Evidence index

The `runs-*.json` files retain workflow run inventories. The `jobs-*.json` files retain job and step statuses and timestamps selected through the paginated Actions API. Queued and in-progress runs are baseline snapshots. The `runs-92f58a9b-final.json` inventory and the fourteen corresponding `run-*.log` archives record the terminal outcome of every workflow triggered by the original cleanup. The `runs-a7ad2e72-final.json` inventory records all seventeen workflows for the published candidate. `pr-844-artifact-details.jsonl` retains the previous green release workflow's artifact names, originating head and expiration metadata. The two placeholder files retain the exact bytes as committed.

The compressed snapshots under `archives/` were obtained using `gh run view --log` for the relevant completed release, security, service, and scheduled check runs, and `gh run view --job --log` for the decisive tagged preflight and the previous green JavaScript aggregate. The macOS test, Bun, selector, lint, package, automatic release, and prerelease snapshots came from the Actions job log endpoint. For runs `47168243508`, `47190481106`, `47199588301`, `47219265822`, `47208719809`, and `47222313154`, the Actions run log ZIP supplied the complete top-level job logs. The archived text preserves their contents, adds job-name separators and omits the ZIP's duplicate per-step logs. A job that never acquired a runner has no raw log. Its API receipt is retained separately. Very large logs are split into ordered parts so each tracked file fits the repository's pre-commit limit. For example, restore the log for run `47058814983` from the repository root.

```bash
cat docs/case-studies/issue-850/evidence/archives/run-47058814983.log.xz.* |
  xz -dc > /tmp/router-850-run-47058814983.log
sha256sum /tmp/router-850-run-47058814983.log
```

Compare the digest to `archives/uncompressed.sha256`. The case-study line numbers refer to restored data.

The `fe89` Release gate and change detection logs record admission and the input flags for merge `6ab9f908`. The same merge's Release audit and lint logs preserve the editable Python package build and the exact terminology failure. The Actions analysis log preserves the completed upload and the same 31 exporter diagnostics. The CodeQL receipts distinguish a successful PR check from the pre-existing alert on the exact-release audit job. The Docker and upgrade logs record the real DNS relay, fresh upgrade build, and the ordinary upgrade from v1.29.0.

`jobs-47292282530.json` and `jobs-47292282706.json` record the four passing Nix platforms and six passing downstream binding builds for `6ab9f908`. `python-template-audit-186.json` records the related report about the Python template's redundant bootstrap build.

`runs-fe89d42a4-final.json` records the seventeen terminal workflows for that candidate. `jobs-47292282815.json` records Release's thirty-six terminal job conclusions. The first-attempt ZIP supplied all seventeen job logs with steps for `run-47292282815.log`. Its headings mark macOS at combined line 139, Linux at 15479, Windows at 30610, coverage at 263946 and lint at 276833. Combined lines 15455–15458 and 263921–263924 preserve the macOS and Windows cache reports. Lines 278867–278877 preserve the single terminology failure.

`d63a7c243-scope-receipts.json` records all sixteen decisions on the complete 382-path Git comparison. `d63a7c243-scope-jobs.log` preserves each complete selector log with headings that identify its workflow run and job. `d63a7c243-history-144981489354.log` covers the independent history scan of 82 commits. `release-qa-config-receipt.json` records the result of filtering repository and shared organization secret metadata to the five required QA inputs. `template-fix-receipts.json` records the exact merged commits and linked reports for three upstream fixes.

The `d63a7c243` CodeQL receipts identify all four completed language analyses, the successful app check and the fixed alert on the PR. The Actions analysis log preserves the 31 path exporter errors at raw lines 1736–1766 and the successful upload at 1774–1778. The direct Release lint and audit logs retain both failures, at raw lines 2008–2023 and 1739–1752 respectively. `jobs-47315538590.json` records all fourteen passing downstream jobs. `d63a7c243-bindings-metadata.log` combines the full logs of the six bindings jobs, each of which verified both Python distributions' Markdown descriptions.

The `d63a7c243` benchmark log records the measured medians and passing 25% threshold at raw lines 2232–2249. Its artifact receipt retains exact TypeScript evidence for `2f65c351` and `89e22fd3`. The two Soak logs show cold release builds and exercises with zero failed requests. Linux completed 1,697 requests at raw line 1310 and macOS completed 1,520 at line 1354. The Soak artifact receipt retains both platform logs and the merge's TypeScript evidence. The Nix, Benchmark, Security and Soak job receipts retain the terminal step outcomes for those workflows.

`runs-d63a7c243-final.json` records all seventeen completed workflows. `jobs-47315538267.json` records the thirty-six Release jobs, including nineteen skips. `run-47315538267.log` is the complete 287,968-line CLI export. It records the uv option error at line 8920, five terminology findings at lines 10995–11005, the native macOS credential lifecycle at line 24303, coverage at line 54421, the Windows process ownership checks at line 58072, and the final Windows cache counters at lines 287809–287812.

`pr-847-managed-health-bun.json` records the first Real Client Capture Bun failure and its successful retry on the same incoming main PR head. Both complete job logs are archived. The first log shows the public health timeout at raw lines 955–1021. The retry shows the passing managed lifecycle fixture at line 962 and all 447 cases passing at lines 986–987.

`pr-844-direct-merge-tree.diff` is the two-commit raw Git comparison of the archived tested merge `633273d7` and the final main merge `8baa0ad3`. It records the exact blob and mode removed. `v1.27.0-source.json` identifies the immutable tag source and the dependency version its audit reads. The `codeql-analysis-*.json` receipts record processing and result counts for the Actions scans on main and the two pull requests. The first-upload and all-languages receipts preserve the CodeQL app's interim warning and final success for `ab6285f88`. The Security job receipt gives each language job's completion time.

The managed Dependabot uv update records include the failed job's annotations and exact-head run receipt. The two raw job logs compare its failed update-job authorization with the successful response on the previous version commit using the same updater image.

`default-open-dependabot-alerts.jsonl` and `default-open-dependabot-alerts-2026-12-04.json` retain the open default-branch alerts reported by two pushes. All point to the same captured `formal-ai` manifest.

`checkout-144512119720.json` records the successful checkout and job alongside the two failure annotations from the recovered Git fetch. The complete Security workflow archive is `run-47178843468.log`.

`github-status-ty2lj8g7ps5q.json` retains the GitHub Status incident updates and times that overlap the cancelled v1.28.1 source resolver.

The upgrade and Docker workflow job receipts for `ab6285f88` show the skipped PR cache save after binary upload, the three passing upgrade cases, and the passing complete runtime build and smoke tests.

`npm-cache-144766998850-annotations.json` retains the rate-limit warning from the otherwise successful bindings job. Its raw log and the successful Release dependency audit are in the archive.

The four native test logs for `ab6285f88` show the passing Docker workflow regression and the failed assertion about the timing of the prerelease drift check. The Windows job log also records successful process ownership tests and the compiler cache's GitHub layer counters. The terminal workflow inventory, release job receipt, and complete Action log `run-47246876113.log` record all of the candidate's workflow outcomes.

The `d1977dd29` logs show the first four-stage aggregate, all 48 hosted lint cases for the same merge, and the complete 258-path Release comparison. The v1.29.0 tag receipt and three main job logs identify the tested pre-tag package source, the successful commit and tag push, and the subsequent immutable resolver outputs. The resolver log uses the implementation already on main.

The v1.29.0 JavaScript aggregate and exact-source audit logs record successful checks for the immutable source. The managed uv log and run receipt record successful service authorization with the same updater image as the earlier HTTP 403. The later success leaves the earlier job's credential failure cause unverified.

The macOS Keychain log and step receipt record a cache miss, passing native tests and a skipped PR cache save. The main prerelease log traces the two orphan checks, creation of v1.29.0 and dispatch of its exact-tag publishing workflow. The initial release receipt was collected before tagged publishing finished.

`d1977-nix-linux-144880848557.log` and `d1977-nix-arm-linux-144880848621.log` preserve the hosted formatter's identical proposed edits and the Nix build-user warnings on both Linux architectures. The x86_64 log also records the warning while packaging the pinned Rust toolchain. [Nix installer report](https://github.com/NixOS/nix/issues/16953), [patchelf diagnostic report](https://github.com/NixOS/patchelf/issues/686).

`run-47267612559.log` preserves the full failed Nix workflow with both Darwin runs. `jobs-47267612559.json` records its terminal job conclusions. All four architectures reached the same formatting error. The full log locates the formatter output at raw lines 6232–6242, 8614–8624, 11500–11510 and 14847–14857.

The v1.29.0 tagged JavaScript log records the active gate on the independent publishing dispatch. The `d1977dd29` logs record the successful required Workflow policy verdict and the active Release gate for merge `027bcdf8`.

`d1977-change-detect-144884130725.log` records the successful Release input classification on that same merge. `d1977-bindings-npm-144880069737.log` and `jobs-144880069737.json` record the Linux Node 26 job's restore miss, successful checks and skipped npm cache save.

`d1977-release-lint-144885112531.log` records the same formatting error as the Nix jobs. `v1.29.0-tagged-windows-144879821340.log` records that the existing tagged Windows workflow passed its native cases but used PowerShell to execute Bash-style environment exports and handled no compiler requests.

`d1977-mutants-144881735599.log` and `jobs-47267612551.json` record the shared Cargo restore and the skipped save in every PR shard. `d1977-docker-144886095260.log` records a shared cache import request and a local image export, with no GitHub Actions cache export. The shipped-command and real DNS/relay checks passed and the build record was still uploaded.

`d1977-codeql-actions-144883457912.log` preserves the 31 Actions path export errors and the completed upload. `codeql-027bcdf8-analyses.json` records all four successful analysis submissions for the merge. The two check receipts for `144889746423` preserve the temporary missing-configuration warning and the later success. `v1.29.0-tagged-package-144891401487.log` records the successful tagged package validation using the restored release cache.

`d1977-benchmarks-144891213448.log` and `d1977-benchmarks-artifacts.json` record the shared cache restore attempt, exact merge and base, benchmark verdict, and separate TypeScript artifacts for the two inputs. The artifacts were active when the receipts were collected.

`runs-d1977dd29-final.json` and `jobs-47267612690.json` record the terminal candidate and all Release jobs. `run-47267612690.log` combines all seventeen job logs from the first-attempt ZIP. The four passing prerelease assertions occur at combined lines 9330, 24066, 80606 and 270675. The Windows request summary appears at line 261413 and the single Release formatter failure at lines 277524–277536. Each job log begins on the line after its `===== ... =====` heading. The headings for Linux, coverage, Windows and macOS are at combined lines 138, 15261, 28124 and 261435.

`run-47284573861-receipt.json` and `jobs-47284573861.json` record the terminal v1.29.0 tagged run on `89e22fd3`. Its first-attempt ZIP supplied all 36 job logs with steps. `run-47284573861.log` preserves those job logs in the ZIP's numeric order, with a heading before each job. Seven other jobs skipped. The direct stable job log records publication to crates.io at raw lines 1197–1199, version visibility at 1218–1219, GitHub promotion at 1243, and the historical orphan warning at 1255–1260. `v1.29.0-stable-release.json` preserves the API asset inventory after the release became stable. The earlier macOS lifecycle step receipt still records a skipped SSH exercise on that tag.

`original-cleanup-jobs-terminal.jsonl` captures each job in the terminal attempt of the original PR #844 cleanup. Count jobs that acquired a runner using `has_steps` and sum the intervals from each job's start to completion. The workflow elapsed interval is measured separately and includes queue time. From the evidence directory, run the following to obtain the counts and both timings in seconds.

```bash
jq -s '{jobs_with_steps: (map(select(.has_steps)) | length), skipped_jobs: (map(select(.conclusion == "skipped")) | length), runner_seconds: (map(select(.has_steps) | (.completed_at | fromdateiso8601) - (.started_at | fromdateiso8601)) | add)}' original-cleanup-jobs-terminal.jsonl
jq '(map(.updated_at | fromdateiso8601) | max) - (map(.created_at | fromdateiso8601) | min)' runs-92f58a9b-final.json
```
