CodeQL TRAP caching has no single-writer boundary for schedules and reruns

Found during https://github.com/link-assistant/router/issues/852; Router's same-category repair is https://github.com/link-assistant/router/pull/853.

At 3af758dde8762d0380f3ef5c79344129e3a29939, [security.yml](https://github.com/link-foundation/rust-ai-driven-development-pipeline-template/blob/3af758dde8762d0380f3ef5c79344129e3a29939/.github/workflows/security.yml) enables CodeQL without an explicit TRAP cache policy. The workflow runs on pushes and schedules, and reruns can revisit the same default-branch SHA/language. On full analysis with a cache-supported language and a TRAP exceeding the action's size threshold, default-branch upload uses CLI version, language and SHA as an immutable key. Schedules or reruns can revisit that key. PRs do not upload these caches.

Please use `trap-caching: false` or enforce one writer for each key across default-branch events and attempts. Keep every CodeQL query and the existing SARIF findings/extraction gate. Cover unchanged scheduled heads and repeated push attempts in a workflow-policy regression.

Source-review finding only; no peer CodeQL workflow was run locally. Router disables this cache rather than downgrading cache errors to generic success.

Primary action source: [uploadTrapCaches](https://github.com/github/codeql-action/blob/915412ff23e8b7659517e607487dbeae018f2934/src/trap-caching.ts#L131). The reported issue is conditional on cache support and size; it does not claim every matrix entry saves a cache.
