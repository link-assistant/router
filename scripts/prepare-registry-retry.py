#!/usr/bin/env python3
"""Resolve an existing immutable release and require its successful delivery gates."""
import argparse
import json
from pathlib import Path
import re
import subprocess


def run(*args):
    return subprocess.check_output(args, text=True).strip()


def validate_run(record, jobs, repository, version, commit):
    if record.get("head_sha") != commit or record.get("path") != ".github/workflows/release.yml" or record.get("repository", {}).get("full_name") != repository:
        raise ValueError("source run must be this repository's exact tagged release workflow")
    if record.get("head_branch") != f"v{version}" or record.get("event") != "workflow_dispatch":
        raise ValueError("source run must use the immutable release tag")

    def named_entry(entries, name):
        matching = [entry for entry in entries if entry.get("name") == name]
        if len(matching) != 1:
            raise ValueError(f"source run did not record exactly one step or job named {name}")
        return matching[0]

    def require_success(entries, name):
        entry = named_entry(entries, name)
        if entry.get("conclusion") != "success":
            raise ValueError(f"source run did not successfully complete {name}")
        return entry

    provenance = require_success(jobs, "Verify published release provenance")
    provenance_steps = provenance.get("steps") or []
    policy_receipt = "Record disabled macOS lifecycle policy"
    if any(step.get("name") == policy_receipt for step in provenance_steps):
        require_success(provenance_steps, policy_receipt)
        lifecycle = named_entry(jobs, "Verify macOS client lifecycle")
        if lifecycle.get("conclusion") != "skipped":
            raise ValueError("source run must record the disabled macOS lifecycle as skipped")
        return

    lifecycle = require_success(jobs, "Verify macOS client lifecycle")
    steps = lifecycle.get("steps") or []
    configuration = "Check remote macOS lifecycle configuration"
    remote = "Exercise shipped host CLI against the forwarded router"
    if not any(step.get("name") == configuration for step in steps):
        # Older tagged workflows required the remote lifecycle to succeed.
        require_success(steps, remote)
        return

    require_success(steps, "Download and verify the published darwin-arm64 asset")
    require_success(steps, "Exercise shipped host CLI against the local fixture")
    require_success(steps, configuration)
    forward_result = named_entry(steps, "Forward the remote router to a localhost port").get("conclusion")
    remote_result = named_entry(steps, remote).get("conclusion")
    if (forward_result, remote_result) not in {("success", "success"), ("skipped", "skipped")}:
        raise ValueError("source run must record successful or explicitly skipped remote macOS lifecycle steps")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repository", required=True)
    parser.add_argument("--version", required=True)
    parser.add_argument("--source-run", required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if not re.fullmatch(r"\d+\.\d+\.\d+", args.version) or not re.fullmatch(r"\d+", args.source_run):
        raise ValueError("retry requires an exact stable version and numeric source run")
    tag = f"refs/tags/v{args.version}"
    run("git", "fetch", "origin", "tag", f"v{args.version}")
    commit = run("git", "rev-parse", f"{tag}^{{commit}}")
    record = json.loads(run("gh", "api", f"repos/{args.repository}/actions/runs/{args.source_run}"))
    pages = json.loads(run("gh", "api", f"repos/{args.repository}/actions/runs/{args.source_run}/jobs?per_page=100", "--paginate", "--slurp"))
    validate_run(record, [job for page in pages for job in page["jobs"]], args.repository, args.version, commit)
    release = json.loads(run("gh", "release", "view", f"v{args.version}", "--repo", args.repository, "--json", "isDraft,assets"))
    if release["isDraft"] or not release["assets"]:
        raise ValueError("retry requires an existing non-draft release with attested assets")
    with args.output.open("a") as output:
        output.write(f"version={args.version}\ncommit={commit}\n")
    print(f"Retry v{args.version} at {commit} using successful source gates from {args.source_run}")


if __name__ == "__main__":
    main()
