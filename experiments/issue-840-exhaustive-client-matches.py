#!/usr/bin/env python3
"""List `match` blocks whose arms name ClientKind variants and have no `_ =>`.

AGENTS.md forbids local cargo, so this approximates the compiler's
non-exhaustive-match check for a new ClientKind variant (issue #840).
Usage: issue-840-exhaustive-client-matches.py rust/src
"""
import os, re, sys

VARIANTS = r"(ClientKind|Self|Kind)::(Codex|ClaudeCode|Cursor|GeminiCli|GrokCli|Opencode|QwenCode|Agent|OpenAiChat)\b"
root = sys.argv[1]
for dirpath, _, files in os.walk(root):
    for name in files:
        if not name.endswith('.rs'):
            continue
        path = os.path.join(dirpath, name)
        src = open(path).read()
        if 'ClientKind' not in src:
            continue
        for m in re.finditer(r'\bmatch\b[^{;]*\{', src):
            start = m.end()
            depth, i = 1, start
            while i < len(src) and depth:
                depth += {'{': 1, '}': -1}.get(src[i], 0)
                i += 1
            body = src[start:i]
            # top-level arms only: strip nested braces
            flat, d = [], 0
            for ch in body:
                if ch == '{': d += 1
                elif ch == '}': d -= 1
                elif d == 0: flat.append(ch)
            flat = ''.join(flat)
            arms = [a.group(0) for a in re.finditer(VARIANTS + r'[^=]*=>', flat)]
            if len(arms) < 2:
                continue
            if re.search(r'(^|\n)\s*(_|other|[a-z_]+)\s*(if [^=]*)?=>', flat):
                continue
            # every variant of an or-pattern arm, not only the first one
            named = set(v[1] for arm in arms for v in re.findall(VARIANTS, arm))
            missing = 'OpenAiChat' not in named
            line = src[:m.start()].count('\n') + 1
            print(f"{path}:{line}: {'MISSING' if missing else 'ok'} {sorted(named)}")
