#!/usr/bin/env python3
"""Add the issue #835 dollar-budget shapes to a copy of the operation catalog.

Mirrors what schemars derives from the Rust types, because AGENTS.md forbids
running cargo locally. Usage: issue-835-contract-types.py SRC DST
"""
import json, sys

src, dst = sys.argv[1], sys.argv[2]
c = json.load(open(src))
t = c['types']

reset = {
    "description": "When a token's spent amount returns to zero.",
    "oneOf": [
        {"const": "none", "description": "The limit is a lifetime total for the token.", "type": "string"},
        {"const": "daily", "description": "The spent amount resets at every 00:00 UTC.", "type": "string"},
    ],
}
u64 = lambda d, default=None: {**({"default": default} if default is not None else {}),
                               "description": d, "format": "uint64", "minimum": 0, "type": "integer"}
budget = {
    "description": "A token's dollar limit and what the current period has spent against it.",
    "properties": {
        "limit_microusd": u64("The limit, in micro-USD."),
        "period_started_at": {"default": 0, "description": "Unix time the current period began (00:00 UTC for a daily budget).", "format": "int64", "type": "integer"},
        "reserved_microusd": u64("Cost reserved by admitted requests that have not settled yet.", 0),
        "reset": {"$ref": "#/$defs/BudgetReset", "default": "none", "description": "When the spent amount resets."},
        "spent_microusd": u64("Cost settled during the current period, in micro-USD.", 0),
    },
    "required": ["limit_microusd"],
    "type": "object",
}

def sort_defs(s):
    s['$defs'] = dict(sorted(s['$defs'].items()))
    s['properties'] = dict(sorted(s['properties'].items()))

rec = t['TokenRecord']
rec['$defs']['BudgetReset'] = reset
rec['$defs']['TokenBudget'] = budget
rec['properties']['budget'] = {
    # `skip_serializing_if` makes schemars omit the `default: null`.
    "anyOf": [{"$ref": "#/$defs/TokenBudget"}, {"type": "null"}],
    "description": "Dollar limit spent across every model this token reaches, and what\nthe current period has spent against it (issue #835). Absent means\nno monetary limit.",
}
sort_defs(rec)

def usd_fields(default):
    d = {"default": None} if default else {}
    return d

for name, docs, default in [
    ('IssueTokenRequest', (
        "Dollar limit spent across every model the token reaches (issue\n#835). Omit for no monetary limit.",
        "When the spent amount resets: `\"daily\"` at 00:00 UTC, or `\"none\"`\n(the default) for a lifetime total. Needs `budget_usd`."), True),
    ('RotateClientTokenRequest', (
        "Replacement dollar limit across every model (issue #835). The\ncurrent period's spend carries over to the replacement.",
        "Replacement dollar-budget reset."), False),
]:
    s = t[name]
    d = usd_fields(default)
    s.setdefault('$defs', {})['BudgetReset'] = reset
    s['properties']['budget_usd'] = {**d, "description": docs[0], "format": "double", "type": ["number", "null"]}
    s['properties']['budget_reset'] = {"anyOf": [{"$ref": "#/$defs/BudgetReset"}, {"type": "null"}], **d, "description": docs[1]}
    sort_defs(s)

snap = t['UsageSnapshot']
snap['$defs']['BudgetReset'] = reset
dbl = lambda d: {"description": d, "format": "double", "type": "number"}
snap['$defs']['TokenBudgetUsage'] = {
    "description": "One token's dollar budget as of the moment the snapshot was taken.",
    "properties": {
        "budget_reset": {"$ref": "#/$defs/BudgetReset", "description": "When the spent amount resets."},
        "budget_usd": dbl("The limit, in USD."),
        "label": {"description": "Label the token was issued with (empty when none was given).", "type": "string"},
        "remaining_usd": dbl("What new requests may still reserve this period, in USD."),
        "reserved_usd": dbl("Cost reserved by requests still in flight, in USD."),
        "reset_at": {"description": "When the current period ends (RFC 3339); null for a lifetime budget.", "type": ["string", "null"]},
        "spent_usd": dbl("Cost settled during the current period, in USD."),
    },
    "required": ["label", "budget_usd", "budget_reset", "spent_usd", "reserved_usd", "remaining_usd"],
    "type": "object",
}
snap['properties']['token_budgets'] = {
    "additionalProperties": {"$ref": "#/$defs/TokenBudgetUsage"},
    # `#[schemars(default)]` keeps the field optional (backward compatible).
    "default": {},
    "description": "Dollar budgets of usable tokens, keyed by router token id (issue\n#835). Read from the token store by the usage endpoint; empty in a\nbare metrics snapshot. Optional in the published schema so the\naddition stays backward compatible with the v1 `UsageSnapshot`\ncontract; the router always serializes it.",
    "type": "object",
}
sort_defs(snap)

json.dump(c, open(dst, 'w'), indent=2, ensure_ascii=False)
open(dst, 'a').write('\n')
