composer.lock and extensionless build inputs are classified as no code

Found during https://github.com/link-assistant/router/issues/852, with the Router repair in https://github.com/link-assistant/router/pull/853.

At e5c17d52cc81f894e28bc5264fde570935b30aa1, [ChangeDetector.php lines 102–115](https://github.com/link-foundation/php-ai-driven-development-pipeline-template/blob/e5c17d52cc81f894e28bc5264fde570935b30aa1/scripts/src/ChangeDetector.php#L102) recognizes `composer.lock` as `package-changed`, but [isCode lines 122–144](https://github.com/link-foundation/php-ai-driven-development-pipeline-template/blob/e5c17d52cc81f894e28bc5264fde570935b30aa1/scripts/src/ChangeDetector.php#L122) excludes it from `any-code-changed`: `.lock` is absent from the extension allowlist. `Dockerfile` and shell helpers are missed too. A dependency-only change can therefore receive contradictory package/code signals.

Minimal regression: `ChangeDetector::classify(['composer.lock'])` should set both `package-changed` and `any-code-changed` true. Add analogous cases for `Dockerfile` and `scripts/build.sh`, while retaining the explicit documentation/metadata exclusions. Treating every non-excluded path as code avoids future extension omissions.

Source-review finding only; the PHP draft was not executed in this investigation. Router now has independent regression source for this family rather than importing a peer classifier.
