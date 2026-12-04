# Issue #848 template source drafts

These are **unverified source proposals**, not changes installed in the template
repositories. See the [ten-template inventory](../trusted-publishing-templates.md)
and [acceptance ledger](../../development/issue-848-requirements.md).

Four directories contain proposed changes: `js`, `rust`, `python`, and `cpp`.
Each `manifest.json` identifies the upstream repository and exact reviewed SHA.
`LICENSE` retains its original license. For every changed path:

- `before/<path>.gz` retains the complete original bytes. An empty snapshot and
  `existed: false` identify a new file.
- `after/<path>.gz` retains the complete projected source.
- `patches/<path>.patch` is a readable per-file unified patch against that pin.

Compression keeps complete workflows and test histories without large duplicate
text files. The snapshots are deterministic gzip streams; decompress them for
source review. Preserve executable modes of existing files when applying a patch.
No patch application, syntax check, test, build or receiving publication has run.
Do not treat successful construction of a source proposal as verification.

The source writer is
[`experiments/issue-848/draft-template-patches.py`](../../../experiments/issue-848/draft-template-patches.py),
with non-Docker transforms in
[`template_registry_drafts.py`](../../../experiments/issue-848/template_registry_drafts.py).
Its input is a selectively downloaded source directory, laid out as
`<input>/<language>/<original path>`, at the manifest's pin. It writes source
only and never applies patches, imports the JavaScript, authenticates to a
registry, or starts verification. Router's two Docker modules and its independent
authentication regression file are copied as one closure. New registry-specific
source is retained under `experiments/issue-848/template-sources/`.

Adoption requires a receiving change based on the recorded pin, review of its
complete diff and all original tests, then independent regression cases and the
receiving repository's full required checks on its candidate SHA. Rebase against
newer upstream changes before proposing adoption. Preserve every original gate,
deadline, release trigger and consumer check; passing Router checks cannot stand
in for those obligations. The drafted release fragments prepare normal release
automation without manually editing version files.

The other six template rows retain their audited pins in the inventory. No
unsupported exchange was invented for GitHub's native job token, tag-based
module distribution, or arbitrary Conan/Maven remotes. C# already contains a
trusted-first selection helper; its receiving authentication and upload tests
remain required. Verify Central's configured publishing capability against its
official documentation before declaring Kotlin's row complete.

Docker-side organization eligibility and exact trust subjects, npm/PyPI/crates.io
publisher mappings and NuGet publisher policy require administrator configuration.
A PyPI fallback is explicitly unverified until its real upload succeeds. NuGet's
derived verification key proves validity while the original-key probe and actual
push enforce package scope. No credential, publisher mapping, release digest,
completed receiving suite or successful template rollout is asserted here.
