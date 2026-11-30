"""Keep the exact compressed Router package below the reviewed npm budget."""

import heapq
from pathlib import Path
import sys
import tarfile


# Conservative project budget from the JavaScript CI template's npm size check.
MAX_NPM_TARBALL_BYTES = 157 * 1024 * 1024


def check_npm_tarball(path, budget=MAX_NPM_TARBALL_BYTES):
    size = path.stat().st_size
    if 0 < size <= budget:
        print(f"npm tarball {path.name}: {size}/{budget} compressed bytes")
        return
    if size == 0:
        raise ValueError(f"npm tarball {path.name} is empty")
    with tarfile.open(path, "r|gz") as archive:
        largest = heapq.nlargest(5, (entry for entry in archive if entry.isfile()), key=lambda entry: entry.size)
    entries = ", ".join(f"{entry.name!r} ({entry.size} bytes unpacked)" for entry in largest)
    raise ValueError(f"npm tarball {path.name} has {size} compressed bytes, exceeding {budget}. Largest files: {entries}")


if __name__ == "__main__":
    check_npm_tarball(Path(sys.argv[1]))
