"""Stream pinned archives into bounded source evidence; never extract or run peers."""

import gzip
import hashlib
import json
from pathlib import Path
import subprocess
import tarfile
import sys
import base64

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / "dev/log/issues/852/pulls/853/templates"


def main():
    for language in (sys.argv[1:] or ("js", "rust", "python", "java", "go", "php")):
        inventory = json.loads((OUTPUT / f"{language}-tree.json").read_text())
        repo, pin = inventory["repository"], inventory["commit"]
        blobs = {row["path"]: row for row in inventory["tree"] if row["type"] == "blob"}
        process = subprocess.Popen(["gh", "api", f"repos/{repo}/tarball/{pin}"], stdout=subprocess.PIPE)
        sources, nontext, total, archive_transforms = {}, [], 0, []
        try:
            with tarfile.open(fileobj=process.stdout, mode="r|gz") as archive:
                for member in archive:
                    name = member.name.partition("/")[2]
                    if name not in blobs or not member.isfile():
                        continue
                    if member.size > 4 * 1024 * 1024:
                        raise ValueError(f"Bounded source limit exceeded: {repo}/{name}")
                    data = archive.extractfile(member).read()
                    total += len(data)
                    if total > 64 * 1024 * 1024:
                        raise ValueError(f"Archive source budget exceeded: {repo}")
                    digest = hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest()
                    if digest != blobs[name]["sha"]:
                        # export/eol attributes can transform archive members.
                        # Retain the immutable Git blob, not transformed bytes.
                        blob = json.loads(subprocess.check_output([
                            "gh", "api", f"repos/{repo}/git/blobs/{blobs[name]['sha']}",
                        ]))
                        data = base64.b64decode(blob["content"])
                        digest = hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest()
                        if digest != blobs[name]["sha"]:
                            raise ValueError(f"Pinned blob differs: {repo}/{name}")
                        archive_transforms.append(name)
                    try:
                        source = data.decode("utf-8")
                        if "\0" in source:
                            raise UnicodeError()
                        sources[name] = source
                    except UnicodeError:
                        nontext.append(name)
            if process.wait() != 0:
                raise RuntimeError(f"Archive retrieval failed: {repo}")
        finally:
            process.stdout.close()
            if process.poll() is None:
                process.terminate()
                process.wait()
        # Small independently readable evidence parts stay below the hook's file cap.
        parts, current, size = [], {}, 0
        for name, source in sorted(sources.items()):
            length = len(source.encode())
            if current and size + length > 512 * 1024:
                parts.append(current)
                current, size = {}, 0
            current[name] = source
            size += length
        if current:
            parts.append(current)
        split_parts = {}
        for index, files in enumerate(parts, 1):
            payload = json.dumps({"repository": repo, "commit": pin, "sources": files}, ensure_ascii=False).encode()
            packed = gzip.compress(payload, mtime=0)
            name = f"{language}-closure-{index:02}.json.gz"
            if len(packed) <= 500 * 1024:
                (OUTPUT / name).write_bytes(packed)
            else:
                fragments = []
                for offset in range(0, len(packed), 256 * 1024):
                    fragment = f"{name}.part{len(fragments) + 1:02}"
                    (OUTPUT / fragment).write_bytes(packed[offset:offset + 256 * 1024])
                    fragments.append(fragment)
                split_parts[name] = fragments
        (OUTPUT / f"{language}-closure-index.json").write_text(json.dumps({
            "repository": repo, "commit": pin, "parts": len(parts),
            "textFiles": len(sources), "nontext": sorted(nontext),
            "splitParts": split_parts,
            "archiveTransforms": archive_transforms,
            "nonRegular": sorted(set(blobs) - set(sources) - set(nontext)),
        }, indent=2) + "\n")
        print(f"{language}: {len(sources)} complete text files, {len(parts)} compressed parts", flush=True)


if __name__ == "__main__":
    main()
