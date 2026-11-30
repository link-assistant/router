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

## Candidate verification

The tracked source and registry work is in progress. Repository instructions prohibit local Rust tools. Lockfile candidates and embedded admin assets are generated on the hosted runner. Rust resolution starts only after all four active JavaScript stages pass for the same SHA. This record does not certify strict translation or parity.
