"""Diff the two sides of a serde_json `assert_eq!` failure printed with Debug.

Usage: python3 -I experiments/issue-835-debug-json-diff.py <log> <left-line> <right-line>
Lines are 1-based. Prints JSON paths whose values differ.
"""
import json, re, sys

def debug_to_json(text):
    text = text[text.index('Object'):] if 'Object' in text else text
    out, i, n = [], 0, len(text)
    while i < n:
        c = text[i]
        if c == '"':
            j = i + 1
            while text[j] != '"':
                j += 2 if text[j] == '\\' else 1
            out.append(text[i:j + 1]); i = j + 1; continue
        for word, rep in (('Object ', ''), ('Array ', ''), ('String(', ''), ('Number(', ''), ('Bool(', ''), ('Null', 'null')):
            if text.startswith(word, i):
                out.append(rep); i += len(word); break
        else:
            if c == ')':
                i += 1; continue
            out.append(c); i += 1
    return json.loads(''.join(out))

def walk(left, right, path=''):
    if type(left) != type(right):
        print(f'{path}: type {type(left).__name__} != {type(right).__name__}'); return
    if isinstance(left, dict):
        for key in sorted(set(left) | set(right)):
            if key not in left: print(f'{path}/{key}: only right = {json.dumps(right[key])[:300]}')
            elif key not in right: print(f'{path}/{key}: only left = {json.dumps(left[key])[:300]}')
            else: walk(left[key], right[key], f'{path}/{key}')
    elif isinstance(left, list):
        if len(left) != len(right): print(f'{path}: len {len(left)} != {len(right)}')
        for index, (a, b) in enumerate(zip(left, right)):
            walk(a, b, f'{path}/{index}')
    elif left != right:
        print(f'{path}: {json.dumps(left)[:300]} != {json.dumps(right)[:300]}')

lines = open(sys.argv[1], encoding='utf-8').read().split('\n')
left = debug_to_json(lines[int(sys.argv[2]) - 1])
right = debug_to_json(lines[int(sys.argv[3]) - 1])
walk(left, right)
