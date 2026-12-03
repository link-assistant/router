"""Add budget_usd/budget_reset to IssueClientTokenRequest in a copy of the catalog.

Mirrors the new `#[serde(default)]` fields on the Rust request (issue #840);
AGENTS.md forbids local cargo, so the schemars output is reproduced here.
Usage: python3 -I issue-840-client-token-budget-schema.py SRC DST
"""
import copy, json, sys

src, dst = sys.argv[1], sys.argv[2]
c = json.load(open(src))
ordinary = c['types']['IssueTokenRequest']
client = c['types']['IssueClientTokenRequest']
client['$defs'] = copy.deepcopy(ordinary['$defs'])
props = client['properties']
props['budget_usd'] = dict(copy.deepcopy(ordinary['properties']['budget_usd']), description=(
    "Dollar limit spent across every model the token reaches (issue\n"
    "#835), so a server application bound to `openai-chat` holds one\n"
    "budgeted token (issue #840). Omit for no monetary limit."
))
props['budget_reset'] = copy.deepcopy(ordinary['properties']['budget_reset'])
client['properties'] = dict(sorted(props.items()))
c['types']['IssueClientTokenRequest'] = dict(sorted(client.items()))
json.dump(c, open(dst, 'w'), indent=2, sort_keys=True, ensure_ascii=True)
open(dst, 'a').write('\n')
