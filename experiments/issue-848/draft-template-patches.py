#!/usr/bin/env python3
"""Write unexecuted registry authentication drafts from pinned upstream sources.

Input is the selectively downloaded source directory, not another checkout or
dependency tree. This writes source only: it never applies patches, imports the
JavaScript, runs checks, authenticates to registries or publishes anything.
"""

import difflib
import gzip
import io
import json
from pathlib import Path
import re
import sys
from template_registry_drafts import augment, cpp_drafts


ROOT = Path(__file__).resolve().parents[2]
DESTINATION = ROOT / "docs/ci-cd/template-drafts"
PINS = {
    "js": "45c1edecd368202ba12969b4592c06ff56133ad4",
    "rust": "3af758dde8762d0380f3ef5c79344129e3a29939",
    "python": "d29dfc08c1fe1ca42e6adc52937089d3912fb8c9",
    "cpp": "ea8492c7c03496e1aee173b22a756ec48ed0a57a",
}
LOGIN = "docker/login-action@8aa5831fb8d48d8f76594c7ddde61ae58019f550 # v4.8.0"


def write_snapshot(target, contents):
    data = contents.encode()
    if target.exists() and gzip.decompress(target.read_bytes()) == data:
        return
    # GzipFile keeps the OS header neutral across Python versions, unlike
    # gzip.compress(..., mtime=0) on Python 3.11/3.12.
    buffer = io.BytesIO()
    with gzip.GzipFile(fileobj=buffer, mode="wb", compresslevel=1, mtime=0) as stream:
        stream.write(data)
    target.write_bytes(buffer.getvalue())


def replace_once(source, before, after):
    if source.count(before) != 1:
        raise ValueError(f"Expected one source anchor: {before[:80]!r}")
    return source.replace(before, after, 1)


def job(source, name, transform):
    marker = f"  {name}:\n"
    start = source.index(marker)
    # Job names have exactly two spaces; nested fields have at least four.
    end = len(source)
    following = re.search(r"^  [\w-]+:\n", source[start + len(marker):], re.M)
    if following:
        end = start + len(marker) + following.start()
    return source[:start] + transform(source[start:end]) + source[end:]


def oidc_permissions(body):
    if "      id-token: write\n" in body:
        return body
    if "    permissions:\n" in body:
        return replace_once(body, "    permissions:\n", "    permissions:\n      id-token: write\n")
    return replace_once(body, "    steps:\n", "    permissions:\n      contents: read\n      id-token: write\n    steps:\n")


def resolver_step(indent, image, username, connection, token):
    lines = [
        "- name: Resolve and prove Docker Hub publishing credentials",
        "  id: dockerhub-auth",
        "  shell: bash",
        "  run: node scripts/dockerhub-auth.mjs",
        "  env:",
        f"    DOCKERHUB_IMAGE: {image}",
        f"    DOCKERHUB_USERNAME: {username}",
        f"    DOCKERHUB_OIDC_CONNECTIONID: {connection}",
        f"    DOCKERHUB_TOKEN: {token}",
        "",
    ]
    return "\n".join(" " * indent + line if line else "" for line in lines) + "\n"


def direct_login(body, image, username):
    pattern = (r"      - name: Log in to Docker Hub\n"
               r"        uses: docker/login-action@[^\n]+\n"
               r"        with:\n          username: [^\n]+\n          password: [^\n]+\n")
    after = resolver_step(6, image, username,
                          "${{ vars.DOCKERHUB_OIDC_CONNECTIONID }}",
                          "${{ secrets.DOCKERHUB_TOKEN }}")
    after += (f"      - name: Log in to Docker Hub\n        uses: {LOGIN}\n"
              "        with:\n"
              "          username: ${{ steps.dockerhub-auth.outputs.username }}\n"
              "          password: ${{ steps.dockerhub-auth.outputs.password }}\n")
    result, count = re.subn(pattern, lambda _: after, body)
    if count != 1:
        raise ValueError("Expected one Docker login")
    return oidc_permissions(result)


def docker_preflight(source):
    start = source.index("check_docker_hub() {\n")
    end = source.index("\n}\n", start) + len("\n}\n")
    original = source[start:end].replace("check_docker_hub() {", "check_docker_hub_token() {", 1)
    replacement = '''check_docker_hub() {
  local result status
  if [ -z "${DOCKERHUB_OIDC_CONNECTIONID:-}" ]; then
    # Preserve the existing token probe, endpoint overrides and regressions.
    check_docker_hub_token
    return 0
  fi
  printf 'Docker Hub:\\n'
  if [ -z "${DOCKERHUB_IMAGE:-}" ]; then
    printf '  SKIP: DOCKERHUB_IMAGE is not set -- Docker publishing is disabled\\n'
    return 0
  fi
  result=$(node "$(dirname "$0")/dockerhub-preflight.mjs")
  status=$?
  case "$status" in
    0) ok "$result" ;;
    1) bad "$result" ;;
    *) unknown "$result" ;;
  esac
  return 0
}
'''
    return source[:start] + original + "\n" + replacement + source[end:]


PREFLIGHT = '''#!/usr/bin/env node
import { resolveDockerHubCredentials } from './dockerhub-auth.mjs';
import { ProbeFailure } from './registry-access.mjs';

try {
  const { method, detail } = await resolveDockerHubCredentials(process.env);
  console.log(`Docker Hub: ${method}. ${detail}`);
} catch (error) {
  console.log(error instanceof ProbeFailure ? error.message : 'Docker Hub endpoint unreachable or response invalid');
  process.exitCode = error instanceof ProbeFailure && error.verdict === 'denied' ? 1 : 2;
}
'''


def drafts(language, upstream):
    workflow = upstream[".github/workflows/release.yml"]
    # Every existing preflight/config environment that had a fallback now also
    # receives the non-secret connection ID. No credential becomes global.
    workflow = re.sub(
        r"(?m)^( +)DOCKERHUB_TOKEN: \$\{\{ secrets.DOCKERHUB_TOKEN \}\}$",
        lambda match: match[1] + "DOCKERHUB_OIDC_CONNECTIONID: ${{ vars.DOCKERHUB_OIDC_CONNECTIONID }}\n"
        + match[1] + "DOCKERHUB_TOKEN: ${{ secrets.DOCKERHUB_TOKEN }}",
        workflow,
    )
    result = {"scripts/preflight-credentials.sh": docker_preflight(upstream["scripts/preflight-credentials.sh"])}
    if language == "js":
        workflow = job(workflow, "docker-publish-build", oidc_permissions)
        workflow = workflow.replace("          token: ${{ secrets.DOCKERHUB_TOKEN }}\n",
                                    "          oidc-connection-id: ${{ vars.DOCKERHUB_OIDC_CONNECTIONID }}\n"
                                    "          token: ${{ secrets.DOCKERHUB_TOKEN }}\n")
        workflow = job(workflow, "docker-publish", lambda b: direct_login(
            b, "${{ needs.docker-publish-config.outputs.image }}", "${{ vars.DOCKERHUB_USERNAME }}"))
        config = upstream["scripts/check-docker-publish.mjs"]
        config = config.replace("  if (!token) {", "  if (!token && !clean(env.DOCKERHUB_OIDC_CONNECTIONID)) {")
        config = config.replace("DOCKERHUB_TOKEN is required when DOCKERHUB_IMAGE is set",
                                "Configure DOCKERHUB_OIDC_CONNECTIONID or supply a valid DOCKERHUB_TOKEN when DOCKERHUB_IMAGE is set")
        config = config.replace(" * - DOCKERHUB_TOKEN: Docker Hub access token", " * - DOCKERHUB_OIDC_CONNECTIONID: Docker organization OIDC connection\n * - DOCKERHUB_TOKEN: optional validated fallback token")
        result["scripts/check-docker-publish.mjs"] = config
        action = upstream[".github/actions/publish-dockerhub/action.yml"]
        action = replace_once(action, "  token:\n    description: Docker Hub access token.\n    required: true\n",
                              "  oidc-connection-id:\n    description: Docker organization OIDC connection ID.\n    required: false\n"
                              "  token:\n    description: Optional fallback token, proved before use.\n    required: false\n")
        start = action.index("    - name: Log in to Docker Hub\n")
        end = action.index("    - name: Extract Docker metadata\n", start)
        action = action[:start] + resolver_step(4, "${{ inputs.image }}", "${{ inputs.username }}",
                                               "${{ inputs.oidc-connection-id }}", "${{ inputs.token }}") + (
            f"    - name: Log in to Docker Hub\n      uses: {LOGIN}\n      with:\n"
            "        username: ${{ steps.dockerhub-auth.outputs.username }}\n"
            "        password: ${{ steps.dockerhub-auth.outputs.password }}\n\n") + action[end:]
        result[".github/actions/publish-dockerhub/action.yml"] = action
    elif language == "rust":
        for name in ["docker-publish", "docker-merge-manifest"]:
            workflow = job(workflow, name, lambda b: direct_login(
                b, "${{ env.DOCKERHUB_IMAGE }}", "${{ vars.DOCKERHUB_USERNAME || secrets.DOCKERHUB_USERNAME }}"))
    else:
        for name in ["docker-publish-build", "docker-publish"]:
            workflow = job(workflow, name, lambda b: direct_login(
                b, "${{ needs.docker-publish-config.outputs.image }}", "${{ vars.DOCKERHUB_USERNAME }}"))
        workflow = job(workflow, "docker-publish", lambda b: replace_once(
            b, "    steps:\n", "    steps:\n"
            "      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1\n"
            "        with:\n          persist-credentials: false\n\n"))
        workflow = replace_once(workflow,
            '          elif [ -z "$DOCKERHUB_IMAGE" ] || [ -z "$DOCKERHUB_USERNAME" ] || [ -z "$DOCKERHUB_TOKEN" ]; then\n'
            '            echo "::notice::Skipping Docker publish because Docker Hub is not configured"\n'
            '            echo "enabled=false" >> "$GITHUB_OUTPUT"\n',
            '          elif [ -z "$DOCKERHUB_IMAGE" ]; then\n'
            '            echo "enabled=false" >> "$GITHUB_OUTPUT"\n'
            '          elif [ -z "$DOCKERHUB_USERNAME" ] || { [ -z "$DOCKERHUB_OIDC_CONNECTIONID" ] && [ -z "$DOCKERHUB_TOKEN" ]; }; then\n'
            '            echo "::error::Configured Docker publishing requires trusted authentication or a valid fallback"\n'
            '            exit 1\n')
    result[".github/workflows/release.yml"] = workflow
    for path in ["scripts/dockerhub-auth.mjs", "scripts/registry-access.mjs",
                 "experiments/issue-848/dockerhub-auth.test.mjs"]:
        result[path] = (ROOT / path).read_text()
    result["scripts/dockerhub-preflight.mjs"] = PREFLIGHT
    checks = upstream[".github/workflows/workflows.yml"]
    checks = job(checks, "actionlint", lambda body: body.rstrip() + "\n"
                 "      - name: Test Docker Hub credential selection\n"
                 "        run: node --test experiments/issue-848/*.test.mjs\n\n")
    checks = checks.replace("      - '.github/**'\n", "      - '.github/**'\n"
                            "      - 'scripts/dockerhub-*.mjs'\n"
                            "      - 'scripts/registry-access.mjs'\n"
                            "      - 'experiments/issue-848/**'\n")
    result[".github/workflows/workflows.yml"] = checks
    return result


def receiving_notes(language):
    notes = '''# Trusted publishing credential policy (unverified draft)

Prefer the registry's supported trusted exchange. A successful exchange takes
priority over an unused fallback secret. If unavailable or rejected, use only a
supplied fallback and preserve fatal registry authentication/upload checks.

These are source drafts from Router issue #848. Neither receiving checks nor
live publication have run. Do not mark the rollout complete from source review.
Keep the complete existing CI, package availability checks, consumer checks and
immutable source identity. Run the new regression cases and the repository's
complete checks on the receiving commit before release.
'''
    if language in ("js", "rust", "python"):
        notes += '''
## Docker Hub

Set DOCKERHUB_IMAGE and DOCKERHUB_USERNAME. For trusted publishing, an eligible
Docker organization administrator creates a GitHub OIDC connection, configures
the exact repository/ref subject and image Push (including Pull) permissions,
and sets the DOCKERHUB_OIDC_CONNECTIONID repository variable to its UUID.
Personal namespaces cannot use organization OIDC. See
https://docs.docker.com/security/authentication/oidc-connections/create-manage/
and https://docs.docker.com/security/authentication/oidc-connections/rulesets-claims/.

DOCKERHUB_TOKEN is an optional fallback secret. Both credentials must pass an
empty upload POST for the exact image before login; DELETE cleanup is best
effort and needs no additional credential permission. Each publishing job gets
its own short-lived credential. Missing or invalid credentials fail a configured
target. Docker publishing remains disabled when no image is configured.

Run node --test experiments/issue-848/*.test.mjs in the receiving repository.
'''
    if language == "js":
        notes += '''
## npm

Configure the package's release.yml trusted publisher, including permission for
direct npm publish. The locked npm CLI performs trusted-first authentication.
Preflight accepts a successful exchange without probing an unused NPM_TOKEN.
A rejected exchange may recover only through the supplied token's existing
identity/maintainer checks. Actual publication must enforce package scope.
Do not treat whoami or a trusted mapping as proof of upload authorization.
'''
    elif language == "rust":
        notes += '''
## crates.io

Configure the crate's trusted publisher for this repository and release.yml.
The official crates.io action is attempted without an opt-in bypass. Its failure
may reach CARGO_REGISTRY_TOKEN (or CARGO_TOKEN), but the selected credential
must pass the existing exact missing-archive publish probe. The actual upload
uses the token that passed; publication still enforces ownership. JavaScript
prerequisites remain required on the same SHA before any Rust execution.
'''
    elif language == "python":
        notes += '''
## PyPI

Configure PyPI's trusted publisher for this repository and release.yml. Both
automatic and manual publication first use the official PyPI action's trusted
exchange and attested upload. Only a failed attempt with a supplied
PYPI_API_TOKEN reaches token publication; a final mandatory outcome gate fails
if neither upload succeeded. No helper exports or logs a selected password.
PyPI has no safe public non-mutating upload-token
validation API: preflight reports a supplied fallback as unknown, and the real
PyPI action or Twine upload must authenticate it and fail fatally if rejected.
An invalid unused secret cannot override a successful trusted exchange.
The standalone publish_to_pypi.py shares selection in GitHub Actions; local
TWINE_PASSWORD token uploads remain Python-only. --dry-run remains available.
'''
    else:
        notes += '''
## NuGet

Enable NUGET_PUBLISH, set NUGET_PACKAGE_ID and configure NUGET_USER with an exact
NuGet trusted-publisher policy. The official NuGet/login exchange is preferred.
A supplied NUGET_API_KEY is checked using NuGet's verification-key endpoint if
the exchange is unavailable/rejected. A derived key proves validity, not the
original package glob: keep the original-key version verification probe and
fatal push. The helper launches preflight/publish with the selected original
key only in its child environment; it never logs the key or writes it to a
GitHub command file. Disabled targets and pull-request reports bypass selection;
preflight still collects every probe when selection fails and returns failure.
Conan's configured
remote retains its existing authentication and fatal upload requirements.

Run python3 -m unittest discover -s scripts/tests -p test_nuget_credential.py,
then the existing complete script and workflow checks in the receiving repo.
'''
    return notes


def main():
    # Snapshot mode constructs source proposals from the retained original
    # files; it does not apply or validate the implementation being drafted.
    source = None if sys.argv[1] == "--from-snapshots" else Path(sys.argv[1])
    for language, pin in PINS.items():
        paths = [".github/workflows/release.yml"]
        if language != "cpp":
            paths += [".github/workflows/workflows.yml", "scripts/preflight-credentials.sh"]
        if language == "js":
            paths += ["scripts/check-docker-publish.mjs", ".github/actions/publish-dockerhub/action.yml",
                      "tests/docker-publish.test.js", "tests/release-preflight.test.js"]
        elif language == "rust":
            paths += ["scripts/crates-publish-preflight.mjs"]
        elif language == "python":
            paths += ["scripts/publish_to_pypi.py"]
        directory = DESTINATION / language
        upstream = {
            name: ((source / language / name).read_text() if source is not None else
                   gzip.decompress((directory / "before" / (name + ".gz")).read_bytes()).decode())
            for name in paths
        }
        if language == "cpp":
            projected = cpp_drafts(upstream, ROOT, job, oidc_permissions, replace_once)
        else:
            projected = augment(language, upstream, drafts(language, upstream), ROOT, job, replace_once)
        if language == "js":
            name = "experiments/issue-848/npm-selection.test.mjs"
            projected[name] = (ROOT / "experiments/issue-848/template-sources/js" / name).read_text()
            projected[".changeset/trusted-publishing-fallback.md"] = (
                '---\n"@link-foundation/example-package-name": patch\n---\n\n'
                'Prefer trusted publishing and require a usable supplied fallback for configured registries.\n')
        else:
            projected["changelog.d/20261204_195000_trusted_publishing.md"] = (
                ('---\nbump: patch\n---\n\n' if language == "cpp" else '')
                + '### Fixed\n\n- Prefer trusted publishing and keep supplied fallback authentication and uploads fatal.\n')
        projected["docs/trusted-publishing-issue-848.md"] = receiving_notes(language)
        directory.mkdir(parents=True, exist_ok=True)
        if source is not None:
            (directory / "LICENSE").write_bytes((source / language / "LICENSE").read_bytes())
        records = []
        for name, after in projected.items():
            before = upstream.get(name, "")
            for kind, contents in [("before", before), ("after", after)]:
                target = directory / kind / (name + ".gz")
                target.parent.mkdir(parents=True, exist_ok=True)
                write_snapshot(target, contents)
            patch = "".join(difflib.unified_diff(before.splitlines(keepends=True), after.splitlines(keepends=True),
                         fromfile="a/" + name if name in upstream else "/dev/null", tofile="b/" + name))
            target = directory / "patches" / (name + ".patch")
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(patch)
            records.append({"path": name, "existed": name in upstream})
        (directory / "manifest.json").write_text(json.dumps({
            "repository": f"link-foundation/{language}-ai-driven-development-pipeline-template",
            "revision": pin, "status": "unexecuted-source-draft", "files": records,
            "receivingChecks": "unrun", "livePublishing": "unverified",
        }, indent=2) + "\n")


if __name__ == "__main__":
    main()
