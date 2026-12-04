"""Read pinned complete trees and CI source, without checkouts or dependencies."""

import gzip
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / "dev/log/issues/852/pulls/853/templates"
LANGUAGES = ("js", "rust", "python", "java", "go", "php")


def api(endpoint):
    return subprocess.check_output(["gh", "api", endpoint])


def ci_source(path):
    parts = Path(path).parts
    return (
        path.startswith((".github/", "scripts/", "ci/"))
        or any(part.lower() in {"ci", "cicd", "ci-cd"} for part in parts)
        or (len(parts) == 1 and path in {
            "Makefile", "justfile", "Taskfile.yml", "Dockerfile",
            "docker-compose.yml", "compose.yml", ".pre-commit-config.yaml",
            ".prettierrc", ".prettierignore", "eslint.config.js",
            "eslint.config.mjs", "package.json", "pyproject.toml", "Cargo.toml",
            "pom.xml", "go.mod", "composer.json", "LICENSE", "LICENSE.md",
        })
    )


def main():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    for language in LANGUAGES:
        repo = f"link-foundation/{language}-ai-driven-development-pipeline-template"
        pin = json.loads(api(f"repos/{repo}/commits/main"))["sha"]
        tree = json.loads(api(f"repos/{repo}/git/trees/{pin}?recursive=1"))
        if tree.get("truncated"):
            raise RuntimeError(f"Incomplete tree for {repo}")
        inventory = {"repository": repo, "commit": pin, "tree": tree["tree"]}
        (OUTPUT / f"{language}-tree.json").write_text(json.dumps(inventory) + "\n")
        sources = {}
        for item in tree["tree"]:
            path = item["path"]
            if item["type"] != "blob" or not ci_source(path):
                continue
            data = subprocess.check_output([
                "gh", "api", f"repos/{repo}/contents/{path}?ref={pin}",
                "-H", "Accept: application/vnd.github.raw+json",
            ])
            sources[path] = data.decode("utf-8")
        with gzip.open(OUTPUT / f"{language}-sources.json.gz", "wt") as stream:
            json.dump({"repository": repo, "commit": pin, "sources": sources}, stream)
        print(f"{language}: {pin}, {len(tree['tree'])} tree entries, {len(sources)} CI/config sources", flush=True)


if __name__ == "__main__":
    main()
