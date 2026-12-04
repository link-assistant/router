A Dockerfile or shell-only change is classified as no code

Found while comparing the complete template tree for https://github.com/link-assistant/router/issues/852 (implementation: https://github.com/link-assistant/router/pull/853).

At immutable commit bcb024b9e0b071f6b6667a4610b9f1389bf797b5, [scripts/detect-code-changes.mjs lines 139–155](https://github.com/link-foundation/go-ai-driven-development-pipeline-template/blob/bcb024b9e0b071f6b6667a4610b9f1389bf797b5/scripts/detect-code-changes.mjs#L139) first excludes documentation correctly, then applies an extension allowlist. An included `Dockerfile`, `Makefile`, `scripts/build.sh` or `package.json` does not match that expression, so `any-code-changed=false`. These inputs can change packaging, CI helpers or build behavior.

Minimal regression to add: feed each of those paths alone through the classifier; expect `any-code-changed=true`. Keep documentation exclusions and the existing NUL-delimited, full-range Git comparison regressions. Consider classifying every non-excluded path as code rather than maintaining an incomplete language extension list.

This report is based on source review, not an executed peer test. Router has the same historical category of false negative and now drafts independent classifier/range regressions. No template code or CI was executed locally during this comparison.
