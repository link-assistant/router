CodeQL TRAP cache still has multiple writers on repeated nonscheduled runs

Follow-up to #181, found during https://github.com/link-assistant/router/issues/852 / https://github.com/link-assistant/router/pull/853.

At d29dfc08c1fe1ca42e6adc52937089d3912fb8c9, [security.yml lines 59–65](https://github.com/link-foundation/python-ai-driven-development-pipeline-template/blob/d29dfc08c1fe1ca42e6adc52937089d3912fb8c9/.github/workflows/security.yml#L59) disables TRAP caching only for `schedule`. This fixes the scheduled writer described in #181, but a rerun of an existing default-branch push for the same SHA and language still attempts the same immutable key when its TRAP exceeds the upload threshold. The action skips default-branch restores and then attempts to save an already-owned entry. PR runs do not upload these caches.

Please either disable TRAP caching completely or prove one writer per immutable key across events and run attempts. A regression should cover the second attempt of the same default-branch push, not only schedule. Router has chosen `trap-caching: false` to remove this warning without hiding cache-save failures.

Source-review follow-up only; no peer CodeQL run was executed. This report does not claim #181's scheduled fix is absent.

Action boundary: [uploadTrapCaches](https://github.com/github/codeql-action/blob/915412ff23e8b7659517e607487dbeae018f2934/src/trap-caching.ts#L131) limits saves to the default branch and keys them by CLI version, language and SHA. This is the repeated default-branch save path described above.
