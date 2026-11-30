# CI and delivery evidence

## Baseline at `9c5aee13fd88f4a1174ce83f9f943f7574a12517`

[Main workflow receipts](main-runs.json) and [initial PR workflow receipts](pr-runs.json) capture the run IDs, head SHAs, timestamps and conclusions. Log lines below refer to `gh run view <run> --repo link-assistant/router --log`.

| Workflows | Evidence | Cause and impact |
| --- | --- | --- |
| Downstream Operations and Contracts | [46508678950](https://github.com/link-assistant/router/actions/runs/46508678950) lines 346–347, 1668–1672, 2292–2297 and 2874 | Bun could not resolve `typescript/bin/tsc`. Node got `ERR_PACKAGE_PATH_NOT_EXPORTED` for the same subpath. The deadline auditor rejected the installed compiler because it requires TypeScript 5.9.3. The aggregate stopped Rust jobs after all four stages returned. |
| Workflow policy, Secret scan, Real Client Capture, Security, CI/CD Pipeline | [46508678894](https://github.com/link-assistant/router/actions/runs/46508678894), [46508679002](https://github.com/link-assistant/router/actions/runs/46508679002), [46508678900](https://github.com/link-assistant/router/actions/runs/46508678900), [46508678938](https://github.com/link-assistant/router/actions/runs/46508678938), [46508679085](https://github.com/link-assistant/router/actions/runs/46508679085) | Same compiler failures. The security lint checkout additionally recorded early EOF and invalid `index-pack` at lines 2477–2481, then continued after retry. |
| Changelog Fragment Check on #829 | [46341284762](https://github.com/link-assistant/router/actions/runs/46341284762/job/141603335585) lines 1144–1162 | Pending workflow dependency upgrade had no changelog fragment. |
| Maven update on #816 | [PR #816](https://github.com/link-assistant/router/pull/816) | The issue records 55 passing checks for the merged Plexus update. |

TypeScript 7's npm package exposes version metadata from the root and a native CLI. The stable programmatic JavaScript checker used by the source translator and deadline auditor remains available in the older compiler. The persistent-client test invokes the CLI through the installed alias and opts in to Node types explicitly, as required by the newer compiler defaults. [TypeScript 7 release and API status](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/), [TypeScript 6 migration and type discovery](https://devblogs.microsoft.com/typescript/announcing-typescript-6-0/).

## Release publication

[Verify GitHub Releases 46494258807](https://github.com/link-assistant/router/actions/runs/46494258807) resolved v1.26.8 and found zero downloadable assets at lines 4024–4027. [Merged Source Delivery 46413615691](https://github.com/link-assistant/router/actions/runs/46413615691) recorded `partial-publication`, `release_stable: false`, and source `a81d6bf26ec426e31eb5fa6db00b4e5814549ef9` at lines 3934–3943. The GitHub releases for [v1.26.8](https://github.com/link-assistant/router/releases/tag/v1.26.8) and [v1.26.9](https://github.com/link-assistant/router/releases/tag/v1.26.9) were prereleases with zero assets at intake. A source change can make future failures actionable. Publishing the missing assets and artifacts requires the authorized recovery workflow for the corresponding tag and the repository's existing publication credentials.

[Tagged v1.26.9 pipeline 46512695606](https://github.com/link-assistant/router/actions/runs/46512695606), source `481fd09a5f8419a210846b3e6863f7e6b2ec6f54`, stopped at [registry preflight 142203328251](https://github.com/link-assistant/router/actions/runs/46512695606/job/142203328251). The job API log records GitHub OIDC HTTP 503 for npm and PyPI at lines 197–199, accepted crates.io permission at line 200, Docker Hub cleanup requiring repository `delete` at line 201, and a GHCR cleanup path outside the allowed image upload path at line 202. The source change retries transient OIDC results with bounded delays. [Docker Hub #2538](https://github.com/docker/hub-feedback/issues/2538) requests upload-scoped cancellation. The tagged release and default-branch publication status require an authorized publisher and successful registry preflight.

[Scheduled release audit 46467743547](https://github.com/link-assistant/router/actions/runs/46467743547/job/142024273485) reported yanked `sha2` 0.11.2 at job log lines 1247–1250, 1278–1281 and 1339–1342. Current baseline source already has 0.11.3 in the applicable locks.

## Candidate verification

Repository instructions prohibit local Rust tools. Hosted Rust resolution starts only after all four active JavaScript stages pass for the same SHA. The active lane is the manual development gate. Strict translation and parity verification remain suspended under the repository's development instructions.

| Head and hosted run | Result |
| --- | --- |
| `c9318c32d990fbc6dfa6523e2f63065248aaaaf5`, [all workflow receipts](candidate-1-runs.json), [candidate run 46519804121](https://github.com/link-assistant/router/actions/runs/46519804121) | Node, Bun and TypeScript passed. The manual source auditor failed the lint stage because the temporary admin job lacked an admission guard and the workflow lacked `cancel-in-progress: false`. [Lint job](https://github.com/link-assistant/router/actions/runs/46519804121/job/142205174526), API log lines 382–402. Other triggered workflows reported the same source policy failure. The aggregate skipped Rust resolution. |
| `c9318c32d990fbc6dfa6523e2f63065248aaaaf5`, [admin asset job 142205174145](https://github.com/link-assistant/router/actions/runs/46519804121/job/142205174145) | The artifact built at PR merge SHA `9527d83f0b83e75ceb500562fbda806013438afc`; recursive byte comparison of the downloaded bundle and `ui/dist` produced no differences. |
| `ce30c53fa`, [candidate run 46521813368](https://github.com/link-assistant/router/actions/runs/46521813368) | Removed the completed admin generation job and set workflow cancellation to false. The candidate workflow generates Cargo locks under the existing fail-closed gate. |
