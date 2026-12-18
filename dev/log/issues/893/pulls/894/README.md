# Manual installation case study

## Timeline and evidence

- 2026-11-29. [PR #822](related-822.json) dealt with registry propagation for npm and PyPI. It did not address startup after successful installation.
- 2026-12-16. [History](history.txt) shows the documentation check repair. The README at base 27805339a placed Quick Start at line 156, server setup at 275, and configuration at 914.
- 2026-12-17 23:46 UTC. [Issue #893](issues-893.json) reported the Artix setup sequence. The user had to make a directory, generate a key, change its permissions and export the path. The example PATH also lacked dollar signs.
- 2026-12-18 00:12 UTC. [Draft PR #894](pr.json) opened. Initial issue comments, sub-issues, PR discussion, inline comments and reviews are archived alongside this note. They were empty. No user logs, screenshots or crash dumps were attached. The Artix instructions are a report, not a recorded successful run.

## Reproduction and requirement map

At the base revision, in a clean account without signing variables or a configuration file, install with Cargo and run `router serve`. The CLI file resolver returns no value and `Config::build` rejects a missing key before binding. Generating a fresh environment value on every restart instead loses the ability to validate earlier tokens or decrypt provider keys. A separate terminal also loses a shell export. Discovery alone finds a URL without the credential that `prepare_credential` requires.

| Requirement | Cause and implementation | Evidence required |
| --- | --- | --- |
| Manual-first, concise navigation | Archives, source, service, API and developer details competed with first launch. Keep the three commands in README and move reference sections into docs/reference. | Review links and run the documentation gate. |
| Separate OS installation and tests | Dependencies and PATH vary. docs/install covers Artix, Arch, Ubuntu, Debian, Fedora, RHEL, openSUSE, Alpine, macOS, Windows and WSL. | Run each page on its OS including restart, health and a signed-in Claude session. |
| Secure generation and global reuse | Use the existing absolute XDG or home config root, a private raw file compatible with the supplied OpenSSL recipe and atomic no-clobber publication. Avoid loading arbitrary working-directory secrets. | js/test/native-user-secret.test.mjs and rust/src/token_secret/user.rs cover parallel creation, privacy, reuse and invalid files. |
| Explicit generation and replacement | Use process-only key maintenance commands. Refuse unconfirmed replacement and retain explicit secret and file priority. | rust/tests/management_security_test.rs exercises the installed CLI paths and redaction. |
| Simple server and client experience | Resolve the key before serving and read it on reload and local signing. Use a private, locked per-port bootstrap credential only on local discovery for the default combined HTTP listener. The client gets a scoped run token. | Rust launcher lock test covers explicit credentials, split origins, shutdown and restart. Real client authentication still needs a smoke test. |
| Investigation and related projects | Archive evidence and review current implementations. Existing verbose logging plus the new key path diagnostic identify resolution without logging the key. | Inspect startup with --verbose. No upstream defect identified, so no external issue filed. |

## Component selection and limitations

[Cargo installation](https://doc.rust-lang.org/cargo/commands/cargo-install.html) uses an installation root with a bin directory. The [tempfile API](https://docs.rs/tempfile/latest/tempfile/struct.NamedTempFile.html) distinguishes replacement from no-clobber publication. Those online references informed the PATH and concurrency choices. Some repeat requests failed during TLS negotiation. See [research notes](research.txt). Router already depends on getrandom, hex, tempfile and rustix. Node provides randomBytes and filesystem links. No password manager, shell-specific global export or new dependency is required.

The server key and local administrative credential both require a private home. Windows relies on inherited permissions. The lock indicates a running process and does not provide cryptographic peer identity. A custom listener, remote selection or explicit server key retains the existing authentication flow. Rotation requires reissuing credentials and restoring encrypted providers. This draft does not claim JS/Rust parity or completed testing. Local runtime tests and compilation were not run under the repository source-only instruction. Hosted results belong to the exact PR head.

## First hosted feedback on 425c7c526

[Job excerpts](initial-failures.txt) record the failures. The [secret scan](https://github.com/link-assistant/router/actions/runs/50191986069) reported six matches including the merge diff. A redacted Git history audit with the same checksum-pinned scanner found three unique matches in fe3390fd0. The abbreviated example JWT in the API and installation guides and the deliberately invalid bearer header in the testing guide were moved from README. Replace them with descriptive placeholders and shell variables. The three historical fingerprints in .gitleaksignore apply only to those lines in that commit.

[Node](https://github.com/link-assistant/router/actions/runs/50191986506/job/154791466605) lines 789–795 and Bun both reported a record crossing the invocation boundary in native-operation-context.test.mjs line 13. The first implementation copied the configured key into the explicit options before resolving invocation overrides. Pass the fallback mode through context creation instead. The regression remains unchanged. The new key test is named native-user-secret.test.mjs for both native test globs.

## Hosted feedback on 944657cc1

[Compiler and formatting excerpts](rust-feedback.txt) show two independent failures. Reload now prepares the key through a mutable CLI reference. Passing the same closure to both arguments of `map_or_else` moved it twice. Match the optional operation context first and invoke the closure only in the selected branch. The formatting difference affected the local issuance assertion and was also reported by both Nix jobs.

## Hosted feedback on f8fcc860e

[Job excerpts](hosted-checks.txt) show the four new Rust regressions passed. The README contract still requires three canonical GitHub paths, so the short guide retains them. Clippy requires the private module to set the visibility boundary once. CodeQL re-reported an existing deserialization finding because the whole file hash changed. Lines 54–62 still check the schema before decoding. The existing review pins the new file hash and source link with the same fingerprint and count.

The generated PHP client audit flagged the locked Guzzle 8.6.5 release. The probe now locks 8.8.1 using Packagist metadata, with the existing compatible PSR-7 dependency. The catalog fixture failed to connect in the ordinary client revocation suite but passed under coverage on the same commit. The fixture supplies an explicit key, bypassing generation. These logs do not establish why the loopback connection failed. Keep its original deadline and assertions.

## Coverage on cb6aa7910

The ordinary Rust suite passed including the catalog case. [Coverage](coverage.txt) fell below the existing ratchet. The hosted LCOV report marked the secret command and key management as unexecuted even though the CLI test passed. The test cleared LLVM_PROFILE_FILE with the environment. Preserve the coverage destination as in observability_test.rs. Exercise the help paths, corrupted keys, explicit deployment overrides, invalidated bootstrap credentials and loopback redirect refusal. The baseline and CI policy remain in force.
