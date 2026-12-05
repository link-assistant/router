CodeQL upload succeeds without a no-findings or extraction-completeness gate

Found during https://github.com/link-assistant/router/issues/852; Router's corresponding repair is https://github.com/link-assistant/router/pull/853.

At e5c17d52cc81f894e28bc5264fde570935b30aa1, [security.yml lines 49–58](https://github.com/link-foundation/php-ai-driven-development-pipeline-template/blob/e5c17d52cc81f894e28bc5264fde570935b30aa1/.github/workflows/security.yml#L49) initializes, autobuilds and analyzes the Actions language, then finishes. Successful SARIF delivery does not mean zero findings. The pipeline status job can therefore be green with an unresolved workflow security finding. This is separate from PHP language coverage, which the workflow correctly documents.

Please retain SARIF and add a fail-closed results gate: require nonempty CodeQL SARIF 2.1.0, successful invocations, no warning/error extraction diagnostics, and no unreviewed finding at any severity. Do not equate upload success with analysis completeness. If existing false positives need review, bind individual exceptions to rule, path, fingerprint, source content and occurrence count with evidence.

Also consider `trap-caching: false` unless a single writer is established for every immutable SHA/language cache key; scheduled and repeated runs currently use the action default.

Source-review report only; no peer scan or test was executed. Router found this exact delivery-versus-findings gap and is adding independent malformed-report, diagnostic and finding regressions.
