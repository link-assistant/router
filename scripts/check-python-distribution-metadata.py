#!/usr/bin/env python3
"""Verify the README metadata in both Router Python build artifacts."""

import argparse
from email import policy
from email.parser import BytesParser
from pathlib import Path
import tarfile
from zipfile import ZipFile


def check_description(path, stream):
    metadata = BytesParser(policy=policy.default).parse(stream)
    content_type = metadata.get("Description-Content-Type", "").partition(";")[0]
    if content_type != "text/markdown" or not metadata.get_payload().strip():
        raise SystemExit(f"{path.name} must include the Markdown project description")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("wheel", type=Path)
    parser.add_argument("sdist", type=Path)
    args = parser.parse_args()
    with ZipFile(args.wheel) as wheel:
        entries = [name for name in wheel.namelist() if name.endswith(".dist-info/METADATA")]
        if len(entries) != 1:
            raise SystemExit(f"{args.wheel.name} must contain exactly one METADATA member")
        with wheel.open(entries[0]) as stream:
            check_description(args.wheel, stream)

    with tarfile.open(args.sdist, mode="r:gz") as sdist:
        pkg_info = f"{args.sdist.name.removesuffix('.tar.gz')}/PKG-INFO"
        stream = sdist.extractfile(pkg_info)
        if stream is None:
            raise SystemExit(f"{args.sdist.name} must contain PKG-INFO")
        with stream:
            check_description(args.sdist, stream)
    print("Verified Markdown project descriptions in the Python wheel and sdist")


if __name__ == "__main__":
    main()
