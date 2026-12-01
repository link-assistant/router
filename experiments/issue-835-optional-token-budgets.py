"""Make UsageSnapshot.token_budgets optional in a copy of the operation catalog.

Mirrors `#[schemars(default)]` on the Rust field (AGENTS.md forbids local
cargo). Usage: python3 -I issue-835-optional-token-budgets.py SRC DST
"""
import json, sys

src, dst = sys.argv[1], sys.argv[2]
c = json.load(open(src))
snap = c['types']['UsageSnapshot']
snap['required'] = [r for r in snap['required'] if r != 'token_budgets']
prop = snap['properties']['token_budgets']
prop['default'] = {}
prop['description'] = (
    "Dollar budgets of usable tokens, keyed by router token id (issue\n#835). "
    "Read from the token store by the usage endpoint; empty in a\nbare metrics snapshot. "
    "Optional in the published schema so the\naddition stays backward compatible with the v1 `UsageSnapshot`\n"
    "contract; the router always serializes it."
)
snap['properties']['token_budgets'] = dict(sorted(prop.items()))
json.dump(c, open(dst, 'w'), indent=2, sort_keys=True, ensure_ascii=False)
open(dst, 'a').write('\n')
