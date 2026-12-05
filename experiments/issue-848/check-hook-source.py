#!/usr/bin/env python3
"""Run the requested source-only equivalents of this repository's commit hooks.

No application imports, tests, compilers, translation or registry calls. Requires
the system Python's already installed PyYAML parser; does not install dependencies
or hooks. Invoke with /usr/bin/python3 in this environment.
"""

import ast
from pathlib import Path
import re
import subprocess
import tomllib

import yaml


def main():
    paths = subprocess.check_output(
        ["git", "diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"]
    ).decode().split("\0")
    config = yaml.safe_load(Path(".pre-commit-config.yaml").read_text())
    hooks = {item["id"]: item for repo in config["repos"] for item in repo["hooks"]}
    failures = []
    for name in filter(None, paths):
        data = Path(name).read_bytes()
        if len(data) > 500 * 1024:
            failures.append(f"{name}: exceeds check-added-large-files default (500 KiB)")
        try:
            source = data.decode("utf-8")
        except UnicodeDecodeError:
            continue
        if "\0" in source:
            continue
        for hook in ["trailing-whitespace", "end-of-file-fixer"]:
            if re.search(hooks[hook].get("exclude", r"(?!)"), name):
                continue
            if hook == "trailing-whitespace":
                for number, line in enumerate(source.splitlines(), 1):
                    if line.rstrip(" \t") != line:
                        failures.append(f"{name}:{number}: trailing whitespace")
            elif source and (not source.endswith("\n") or source.endswith("\n\n")):
                failures.append(f"{name}: expected exactly one final newline")
        for number, line in enumerate(source.splitlines(), 1):
            if re.match(r"^(<<<<<<< |=======|>>>>>>> )", line):
                failures.append(f"{name}:{number}: possible merge conflict marker")
        if name.endswith((".yaml", ".yml")):
            try:
                list(yaml.safe_load_all(source))
            except yaml.YAMLError:
                failures.append(f"{name}: invalid YAML")
        if name.endswith(".toml"):
            try:
                tomllib.loads(source)
            except tomllib.TOMLDecodeError:
                failures.append(f"{name}: invalid TOML")
        if name.endswith(".py"):
            try:
                tree = ast.parse(source, filename=name)
            except SyntaxError:
                failures.append(f"{name}: debug-statements hook cannot parse Python")
                continue
            for node in ast.walk(tree):
                if isinstance(node, (ast.Import, ast.ImportFrom)):
                    modules = [alias.name for alias in node.names] if isinstance(node, ast.Import) else [node.module or ""]
                    if any(module.split(".")[0] in {"pdb", "ipdb", "pudb", "rpdb"} for module in modules):
                        failures.append(f"{name}:{node.lineno}: debugger import")
                if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == "breakpoint":
                    failures.append(f"{name}:{node.lineno}: debugger call")
    if failures:
        print("\n".join(failures))
        return 1
    print("Hook-equivalent source checks passed for staged paths (no behavior verification).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
