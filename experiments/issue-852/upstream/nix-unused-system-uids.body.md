Verified a caller-side workaround using the existing `NIX_FIRST_BUILD_UID`
override, without changing `/etc/login.defs` or patching `useradd`.

Before invoking the pinned official installer, inventory the effective passwd
database and system UID limits, then choose a contiguous unused range inside
those limits for the installer's unchanged builder count. Refuse existing
`nixbldN` accounts, insufficient space, ambiguous policy or an incomplete
inventory. Pass only the selected first UID to the installer.

Both hosted Linux jobs pass the locked flake checks and both CLI entry points:

- [x86_64](https://github.com/link-assistant/router/actions/runs/47501281546/job/145616589830):
  raw line 255 selects `113..120`; lines 376 and 439–446 confirm the actual
  installer allocation. There are no `useradd`/`SYS_UID_MAX` warnings.
- [aarch64](https://github.com/link-assistant/router/actions/runs/47501281546/job/145616589814):
  raw line 250 selects `112..119`; there are no `useradd`/`SYS_UID_MAX` warnings.

[Exact helper source](https://github.com/link-assistant/router/blob/b39d7fef5fa04a7889d63350f958c813b545987d/scripts/prepare-nix-build-users.mjs),
[independent account/policy fixtures](https://github.com/link-assistant/router/blob/b39d7fef5fa04a7889d63350f958c813b545987d/experiments/issue-852/nix-build-users.test.mjs).
The verified installer, daemon isolation, trust settings and builder count are
preserved. These are disposable-runner results; existing installations still
need their existing account ownership respected. Other Nix diagnostics are
separate from this UID-policy issue.
