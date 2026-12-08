#!/usr/bin/env python3
"""Fail-closed exact distribution probes for publication and immutable retries.

A missing exact version permits publishing the attested asset. Network/auth
errors and a different distribution for the same version never do. After
publication, verify all registry bytes, then ordinary exact-version installs
and imports, before any stable promotion.

Python assets are selected by exact distribution name, so the
`.publish.attestation` sidecars the PyPI publish action writes into the same
directory never count as distributions (issue #806).
"""

import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

from npm_tarball import check_npm_tarball

PYPI_PROPAGATION_SECONDS = 180
INSTALL_PROPAGATION_SECONDS = 300


def fetch(url):
    request = urllib.request.Request(url, headers={"User-Agent": "router-release-verification"})
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return response.read()
    except urllib.error.HTTPError as error:
        error.close()
        raise


def metadata(url):
    try:
        record = json.loads(fetch(url))
    except urllib.error.HTTPError as error:
        if error.code == 404:
            return None
        raise
    if record is None:
        raise ValueError(f"registry returned null metadata: {url}")
    return record


def wait_for_pypi_metadata(url, expected):
    """Wait for the version and its missing files to reach the exact endpoint."""
    deadline = time.monotonic() + PYPI_PROPAGATION_SECONDS
    delay = 2
    while True:
        record = metadata(url)
        if record is not None:
            names = {item["filename"] for item in record["urls"]}
            if not names < expected or len(names) != len(record["urls"]):
                return record
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            if record is not None:
                raise ValueError(f"PyPI distributions still missing after waiting "
                                 f"{PYPI_PROPAGATION_SECONDS} seconds: {', '.join(sorted(expected - names))}")
            raise ValueError(f"PyPI exact-version metadata is still absent after waiting "
                             f"{PYPI_PROPAGATION_SECONDS} seconds: {url}")
        time.sleep(min(delay, remaining))
        delay = min(delay * 2, 30)


NPM_PROPAGATION_SECONDS = 300

NPM_PACKAGE_URL = "https://registry.npmjs.org/@link-assistant%2frouter"


def wait_for_npm_metadata(url, load=metadata, seconds=NPM_PROPAGATION_SECONDS, packument_url=None):
    """Retry exact-version 404s through the end of npm's propagation window.

    npm answers the exact-version document and the packument from different
    caches, so a version URL that still 404s is re-checked against the
    packument: either source can win the replication race (issue #821).
    """
    version = url.rstrip("/").rsplit("/", 1)[-1]
    deadline = time.monotonic() + seconds
    delay = 1
    while True:
        record = load(url)
        if record is not None:
            return record
        if packument_url:
            packument = load(packument_url)
            if packument is not None and version in (packument.get("versions") or {}):
                return packument["versions"][version]
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise ValueError(f"npm exact-version metadata is still absent after waiting "
                             f"{seconds} seconds: {url}")
        time.sleep(min(delay, remaining))
        delay = min(delay * 2, 30)


class NpmBootstrapRequired(RuntimeError):
    """The package has never been published.

    npm Trusted Publishing can only be configured for a package that already
    exists, so the first publication happens outside the workflow with an
    npm owner's web sign-in (issue #805). Fail before `npm publish` with the
    actions to take instead of npm's generic ENEEDAUTH.
    """


def npm_bootstrap_message(version, source_run, repository):
    asset = f"link-assistant-router-{version}.tgz"
    run = f" Source run: https://github.com/{repository}/actions/runs/{source_run}." if source_run else ""
    return (
        "@link-assistant/router has never been published to npm. npm Trusted Publishing (OIDC) cannot be "
        "configured until the package exists, so this first publication happens outside the workflow with an "
        "npm owner's web sign-in (issue #805, no access token needed): as an npm owner of @link-assistant, run "
        f"scripts/bootstrap-npm-package.sh {version} --publish to publish the attested GitHub asset {asset} "
        "after npm login --auth-type=web. Afterwards add the npm trusted publisher (organization link-assistant, "
        "repository router, workflow release.yml, no environment) so every later release publishes through OIDC. "
        f"Automatic release recovery checks the delivered asset and resumes the remaining publication for v{version}."
        f"{run}"
    )


def npm_publish_preflight(version, source_run="", repository="link-assistant/router", load=metadata):
    """Return whether the package exists; raise when the first publish must happen outside CI."""
    exists = load(NPM_PACKAGE_URL) is not None
    if not exists:
        raise NpmBootstrapRequired(npm_bootstrap_message(version, source_run, repository))
    return exists


def npm_identity(version, asset, load=metadata, download=fetch):
    record = load(f"https://registry.npmjs.org/@link-assistant%2frouter/{version}")
    if record is None:
        return False
    if record.get("name") != "@link-assistant/router" or record.get("version") != version:
        raise ValueError("npm returned the wrong package identity")
    actual = download(record["dist"]["tarball"])
    expected = asset.read_bytes()
    if actual != expected:
        raise ValueError("npm exact-version tarball differs from the attested GitHub asset")
    integrity = "sha512-" + base64.b64encode(hashlib.sha512(expected).digest()).decode()
    if record["dist"].get("integrity") != integrity:
        raise ValueError("npm metadata integrity differs from the attested asset")
    return True


def missing_python_distributions(version, assets, load=metadata, download=fetch, *, allow_partial=False):
    record = load(f"https://pypi.org/pypi/link-assistant-router/{version}/json")
    if record is None:
        return assets
    if record["info"]["version"] != version or record["info"]["name"].replace("_", "-") != "link-assistant-router":
        raise ValueError("PyPI returned the wrong package identity")
    urls = {item["filename"]: item for item in record["urls"]}
    expected = {asset.name for asset in assets}
    published = set(urls)
    if len(urls) != len(record["urls"]) or published - expected or (not allow_partial and published != expected):
        raise ValueError("PyPI distribution set differs from the attested wheel and sdist")
    for asset in assets:
        item = urls.get(asset.name)
        if item is None:
            continue
        if item.get("yanked") is not False:
            raise ValueError("PyPI exact-version distribution is yanked or has no yank status")
        expected = asset.read_bytes()
        if hashlib.sha256(expected).hexdigest() != item["digests"]["sha256"] or download(item["url"]) != expected:
            raise ValueError(f"PyPI distribution differs from the attested asset: {asset.name}")
    return [asset for asset in assets if asset.name not in published]


def python_identity(version, assets, load=metadata, download=fetch):
    return not missing_python_distributions(version, assets, load, download)


# Every distribution format PyPI accepts or has accepted. Anything else in the
# directory, such as the `.publish.attestation` files pypa/gh-action-pypi-publish
# writes beside each uploaded file, is a sidecar and never a distribution.
DISTRIBUTION_SUFFIXES = (".whl", ".tar.gz", ".zip", ".tar.bz2", ".tar.xz", ".tgz", ".egg", ".exe", ".msi", ".rpm", ".dmg")


def python_distribution_assets(directory, version):
    """Return exactly the attested wheel and sdist, ignoring publication sidecars.

    pypa/gh-action-pypi-publish writes `<distribution>.publish.attestation`
    files next to the uploaded distributions (issues #805 and #806), so a broad
    `link_assistant_router-<version>*` glob is not the distribution set.

    The attested inputs must include the wheel and sdist before selecting
    which distributions still need publication.
    """
    distributions = sorted(path for path in directory.iterdir()
                           if path.is_file() and path.name.endswith(DISTRIBUTION_SUFFIXES))
    prefix = f"link_assistant_router-{version}"
    wheels = [path for path in distributions if path.name.startswith(f"{prefix}-") and path.name.endswith(".whl")]
    sdists = [path for path in distributions if path.name == f"{prefix}.tar.gz"]
    if len(wheels) != 1 or len(sdists) != 1 or len(distributions) != 2:
        names = ", ".join(path.name for path in distributions) or "none"
        raise ValueError(f"expected the exact attested Python wheel and sdist, found: {names}")
    return [*wheels, *sdists]


def install_until_available(command, cwd=None, seconds=INSTALL_PROPAGATION_SECONDS, run=subprocess.run):
    """Retry an exact-version install while the registry index catches up.

    npm and PyPI publish version metadata before their install indexes agree, so
    the first ordinary install can still report no matching version (issue #821).
    """
    deadline = time.monotonic() + seconds
    delay = 2
    while True:
        try:
            run(command, cwd=cwd, check=True)
            return
        except subprocess.CalledProcessError:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise
            time.sleep(min(delay, remaining))
            delay = min(delay * 2, 30)


def install(kind, version, root):
    if kind == "npm":
        install_until_available(["npm", "install", "--ignore-scripts", "--no-audit", "--no-fund",
                                 "--registry", "https://registry.npmjs.org", f"@link-assistant/router@{version}"], cwd=root)
        subprocess.run(["node", "--input-type=module", "-e", "import('@link-assistant/router').then(m => { if (!m.Router) throw new Error('Router export missing'); })"], cwd=root, check=True)
    else:
        subprocess.run(["python3", "-m", "venv", str(root / "venv")], check=True)
        python = root / "venv/bin/python"
        install_until_available([str(python), "-m", "pip", "install", "--no-cache-dir", "--index-url", "https://pypi.org/simple", f"link-assistant-router=={version}"])
        subprocess.run([str(python), "-c", "from link_assistant_router import Router; import importlib.metadata as m; assert m.version('link-assistant-router') == " + repr(version)], check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("kind", choices=["npm", "python"])
    parser.add_argument("--version", required=True)
    parser.add_argument("--assets", type=Path, required=True)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--probe", action="store_true")
    mode.add_argument("--verify-existing", action="store_true",
                      help="compare public registry bytes to the named GitHub assets without installing")
    mode.add_argument("--publish-preflight", action="store_true",
                      help="npm only: fail with bootstrap instructions when the package does not exist")
    parser.add_argument("--stage-missing", type=Path,
                        help="Python probe only: copy missing attested distributions to a new upload directory")
    args = parser.parse_args()
    if args.stage_missing and (args.kind != "python" or not args.probe or args.publish_preflight):
        parser.error("--stage-missing requires a Python distribution probe")
    if args.publish_preflight:
        if args.kind != "npm":
            parser.error("--publish-preflight applies to npm only")
        try:
            npm_publish_preflight(
                args.version,
                os.environ.get("SOURCE_RUN") or os.environ.get("GITHUB_RUN_ID", ""),
                os.environ.get("GITHUB_REPOSITORY") or "link-assistant/router",
            )
        except NpmBootstrapRequired as error:
            print(f"::error title=npm first-publish bootstrap required (issue #805)::{error}")
            sys.exit(1)
        check_npm_tarball(args.assets / f"link-assistant-router-{args.version}.tgz")
        print("Package exists; npm publishes through the trusted publisher (OIDC).")
        return
    if args.kind == "npm":
        load = (metadata if args.probe or args.verify_existing
                else lambda url: wait_for_npm_metadata(url, packument_url=NPM_PACKAGE_URL))
        exists = npm_identity(args.version, args.assets / f"link-assistant-router-{args.version}.tgz", load=load)
    else:
        if args.verify_existing:
            assets = [
                args.assets / f"link_assistant_router-{args.version}-py3-none-any.whl",
                args.assets / f"link_assistant_router-{args.version}.tar.gz",
            ]
        else:
            assets = python_distribution_assets(args.assets, args.version)
        if args.stage_missing:
            missing = missing_python_distributions(args.version, assets, allow_partial=True)
            if missing:
                args.stage_missing.mkdir()
                for asset in missing:
                    shutil.copyfile(asset, args.stage_missing / asset.name)
            exists = not missing
        else:
            expected = {asset.name for asset in assets}
            load = metadata if args.probe or args.verify_existing else lambda url: wait_for_pypi_metadata(url, expected)
            exists = python_identity(args.version, assets, load=load)
    if args.probe:
        print("present=true" if exists else "present=false")
    elif not exists:
        raise ValueError("exact version is absent from its registry after publication")
    elif args.verify_existing:
        print(f"Verified public exact-version {args.kind} registry bytes")
    else:
        with tempfile.TemporaryDirectory(prefix="router-registry-install-") as temporary:
            install(args.kind, args.version, Path(temporary))
        print(f"Verified registry hashes and ordinary exact-version {args.kind} install")


if __name__ == "__main__":
    main()
