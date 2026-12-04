Incremental change detection accepts workflow success without successful code jobs

Found during https://github.com/link-assistant/router/issues/852; corresponding Router repair: https://github.com/link-assistant/router/pull/853.

At 3af758dde8762d0380f3ef5c79344129e3a29939, [successful_runs](https://github.com/link-foundation/rust-ai-driven-development-pipeline-template/blob/3af758dde8762d0380f3ef5c79344129e3a29939/scripts/detect-code-changes.rs#L119) queries only successful runs, and [green_pr_base / green_push_base](https://github.com/link-foundation/rust-ai-driven-development-pipeline-template/blob/3af758dde8762d0380f3ef5c79344129e3a29939/scripts/detect-code-changes.rs#L167) accept matching metadata without fetching the run attempt's jobs. A workflow conclusion of success can contain skipped code jobs. Filtering for success also hides a later failed or pending run for the same head.

Please require the latest matching run/attempt and every required code job to have completed successfully before narrowing the comparison range. A newer failed/pending attempt, skipped/missing/duplicate required job, wrong PR/base/branch or unreadable/paginated evidence should force the cumulative range (or full checks). Router avoids PR incremental reuse entirely and requires exact preceding push-head job receipts.

Suggested independent fixtures: workflow-success with all code jobs skipped; older success followed by pending/failure; attempt-specific jobs; API failure; missing history; multi-commit push followed by a documentation change.

This is a source-review finding, not an executed Rust experiment. No local Rust tool was invoked.
