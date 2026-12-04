uv.lock-only dependency changes bypass the any-code classifier

Found during https://github.com/link-assistant/router/issues/852 (Router implementation: https://github.com/link-assistant/router/pull/853).

At d29dfc08c1fe1ca42e6adc52937089d3912fb8c9, [CODE_EXTENSIONS](https://github.com/link-foundation/python-ai-driven-development-pipeline-template/blob/d29dfc08c1fe1ca42e6adc52937089d3912fb8c9/scripts/detect_code_changes.py#L48) has no `.lock` entry. [detect_change_types](https://github.com/link-foundation/python-ai-driven-development-pipeline-template/blob/d29dfc08c1fe1ca42e6adc52937089d3912fb8c9/scripts/detect_code_changes.py#L132) consequently returns `any-code-changed=false` for `['uv.lock']`, even though that file controls the resolved dependency set. Extensionless `Dockerfile` and a pip `requirements.txt` input are missed as well.

Please add classifier cases for a lock-only change and extensionless build input, preserving the existing full-range/NUL Git comparisons and documentation exclusions. Classifying all non-excluded paths as code is less fragile than enumerating file extensions.

This is a source-review finding; no Python-template test or workflow was executed here. Router's corresponding CI repair includes independent regression source for the same false-negative category.
