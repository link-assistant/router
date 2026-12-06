The current Security workflow validates raw SARIF invocations and reports, while CodeQL can log a path-export error separately and still produce successful invocation metadata. The [pinned workflow](https://github.com/link-foundation/php-ai-driven-development-pipeline-template/blob/92d88ffdf474aee86f13783b8df8cdd5d9f65daa/.github/workflows/security.yml) passes only SARIF input to [the result gate](https://github.com/link-foundation/php-ai-driven-development-pipeline-template/blob/92d88ffdf474aee86f13783b8df8cdd5d9f65daa/scripts/src/CodeqlResults.php). This is separate from the invocation-notification case repaired in #58.

[CodeQL's existing report](https://github.com/github/codeql/issues/23355) links a real Actions analysis with 32 path-export errors and a successful SARIF upload. The underlying error occurred in a Router run. I did not observe a current failed extraction in this template's own CI. This template has the same source-level evidence gap when that class of diagnostic occurs.

## Reproduce the gate's evidence gap

From a checkout of `92d88ffdf474aee86f13783b8df8cdd5d9f65daa`, provide a clean SARIF invocation beside a synthetic interpreter log that contains the observed diagnostic:

```sh
fixture=$(mktemp -d)
mkdir -p "$fixture/codeql-results" "$fixture/interpreter"
printf '%s\n' '{"version":"2.1.0","runs":[{"tool":{"driver":{"name":"CodeQL"}},"invocations":[{"executionSuccessful":true}],"results":[]}]}' > "$fixture/codeql-results/actions.sarif"
printf '%s\n' 'ERROR: While processing path-problem rule actions/cache-poisoning/poisonable-step, got end node that does not appear in graph: Run Step.' > "$fixture/interpreter/interpret-results.log"
php scripts/check-codeql-results.php "$fixture/codeql-results/actions.sarif"
```

The existing gate ignores the separate file. A qualifying gate should reject this fixture and report the interpreter file and diagnostic line.

## Workaround and implementation

Inspect the complete CodeQL `interpret-results` output before treating a green scan as proof of complete export. Keep the existing raw SARIF tests and findings policy. In the workflow, configure a dedicated `--logdir` with `CODEQL_ACTION_EXTRA_OPTIONS`, retain that directory on failure, and pass it to the result gate. Require real nonempty log files and reject errors without an independently verified result-table receipt. [The Rust template](https://github.com/link-foundation/rust-ai-driven-development-pipeline-template/blob/7888b64da9b97206da6a932677133bb3efc918f1/scripts/check-codeql-results.mjs) provides a focused implementation and tests. [The Router audit](https://github.com/link-assistant/router/issues/857) tracks the corresponding evidence.
