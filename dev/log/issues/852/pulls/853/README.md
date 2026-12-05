# Issue #852 / PR #853 evidence

The maintained requirement/control comparison is in
`docs/case-studies/issue-852/README.md`. This directory retains original GitHub
API data and logs with immutable run/commit identifiers. Earlier run success
or failure does not certify the final pull-request head.

`evidence-index.json` maps compressed original files to ordered byte fragments,
uncompressed lengths and SHA256 hashes. Join the listed `gzipParts` bytes and
gzip-decompress them to recover exact original log lines. The template source
closures use their separate `templates/*-closure-index.json` indices. Join each
`bundle.parts` list, verify the TAR SHA256, and read the named original gzip
members without filesystem extraction. Original `splitParts` lists refer to
those members. Every compressed byte, Git blob and license/import ancestry is
retained; the standalone transport regression checks round-trip preservation.
No peer application or workflow was executed by the source collectors.

`github/historical-api-metadata.tar` retains eighteen earlier API envelopes with
their original filenames and exact bytes. Its evidence-index entry records each
member's size and hash. The current workflow inventory remains directly readable
for the collectors; historical API records are read from the archive.

`runs/initial-loose-evidence.tar` retains the initial failure logs, original
CodeQL ZIPs, template tree/open-issue inventories and early continuation check
logs. Its manifest records each full original relative name, size and SHA256,
including empty failure logs. Read named members after joining/decompressing
the indexed parts; no original byte or existing direct fragment is discarded.
This bundle keeps the complete PR below GitHub's 300-file diff limit.

`continuation-20261205/integration-cycle-two.tar` records head `b39d7fef5`:
25 members retain the full failed lint log, four original CodeQL artifacts,
all-workflow diagnostic/hash metadata, targeted native evidence and current
66 Node, 16 scope and four Python results. Join its five indexed gzip parts.
Complete downloaded workflow logs remain task-local; the manifest distinguishes
those full-log hashes from the retained native line excerpt.

Local focused verification: Node 26.13.1, Python 3.15.2, system Ruby YAML parser.
All 51 focused Node cases pass sequentially; 12 existing scheduled-report/preflight cases
and all 15 existing issue-805 cases pass.
Three independent Python evidence cases also pass. After extending the CLI-log
check to every logger channel and every unknown severity spelling, all six
affected CodeQL gate cases pass again. The latest focused rerun takes 4.120 seconds.
The existing manual-development test cannot import the absent lockfile-installed
`yaml` dependency locally and is left to its unchanged CI installation/stage.
All 22 workflow files parse and satisfy the numeric deadline policy with the
system parser. The configured hook equivalents pass for the source commit.
No local Rust tools, compiler, full suite or translation qualification was run.
No Git hook bypass was used: there is no installed pre-commit hook in this
checkout, and the equivalent checks are run explicitly before each commit.

The first checkpoint's failures and repairs are mapped in the audit. Its full
raw logs and fingerprinted SARIF are compressed losslessly here. Main-branch
release verification run 47373812731 passes, covering all 217 version-tag pages
and current stable provenance; that does not qualify unfinished v1.28.1 artifacts.
Dependabot review responses retain the five individually reviewed unused
historical-snapshot dismissals and the subsequent empty open-alert inventory.

`runs/fourth-checkpoint-job-logs.tar` preserves full Security, Nix, Fuzz and
Mutants logs, original Actions/Rust SARIF archives and decoded tables, focused
check results and final CI metadata for head 5e7799f26. Its separate pipeline
inventory streams and hashes all 91 original log members. Native Linux, macOS,
Windows, coverage, both fuzz targets and all sixteen mutation shards pass;
Security and exact oracle formatting fail. The mutation totals are 566 tested,
507 caught and 59 unviable, with no missed mutants or timeouts. These are
published-head results, not evidence that the subsequent repair head passes.
