## Reproduction

At d22a817e26884b15314a2244057d44caa358c09f, call the health scanner with an otherwise stale bot PR whose API state is malformed.

```python
import datetime as dt
from scripts.check_dependabot_health import find_stuck

row = dict(number=10, state="unexpected", user={"login":"dependabot[bot]"},
           created_at="2026-01-01T00:00:00Z", body="")
print(find_stuck([row], now=dt.datetime(2026, 2, 1, tzinfo=dt.timezone.utc)))
```

Source inspection shows that the page validator accepts this dictionary and the state filter skips it. An open record missing its user field has the same outcome. The resulting empty finding list is indistinguishable from a successful healthy scan. This is a synthetic malformed-response case discovered while comparing link-assistant/router#920. The observed stale PRs in Router were real.

## Workaround and suggested change

Compare the paginated open pulls response with the health summary and rerun after correcting any malformed intermediary response. Validate the state enum before filtering and require a usable login for open records, handling GitHub's explicit null deleted-user value separately. Raise a clear error on unknown states and missing fields. Include a malformed row on a later page in the regression tests, alongside empty pages and valid closed records.
