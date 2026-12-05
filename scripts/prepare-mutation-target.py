#!/usr/bin/env python3
"""Select one literal tracked Rust file without discarding mutation policy."""

import json
from pathlib import Path
import re
import subprocess
import sys
import tomllib


def prepare_target(root, target, destination):
    root = Path(root).resolve()
    if not re.fullmatch(r"[A-Za-z0-9_./-]+\.rs", target) or any(
        part in ("", ".", "..") for part in target.split("/")
    ):
        raise ValueError("Mutation target must be a literal relative Rust source path")
    source = root
    for part in target.split("/"):
        source = source / part
        if source.is_symlink():
            raise ValueError("Mutation target must not contain symlinks")
    if not source.is_file():
        raise ValueError("Mutation target is not a regular file")
    subprocess.run(
        ["git", "ls-files", "--error-unmatch", "--", target],
        cwd=root, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
    )
    original = (root / ".cargo/mutants.toml").read_text()
    policy = tomllib.loads(original)
    pattern = r"(?m)^examine_globs = \[\n(?:[^\n]*\n)*?^\]"
    replacement = "examine_globs = [" + json.dumps(target) + "]"
    result, count = re.subn(pattern, lambda _: replacement, original)
    expected = {**policy, "examine_globs": [target]}
    if count != 1 or tomllib.loads(result) != expected:
        raise ValueError("Cannot preserve the complete original mutation configuration")
    # Exclusive creation refuses stale or linked output; no repository policy
    # is rewritten and the original profile, exclusions and timeout survive.
    with Path(destination).open("x") as output:
        output.write(result)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("Usage: prepare-mutation-target.py FILE OUTPUT")
    prepare_target(Path.cwd(), sys.argv[1], sys.argv[2])
