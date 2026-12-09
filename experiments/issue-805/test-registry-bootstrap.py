#!/usr/bin/env python3
"""Offline regressions for the v1.25.4 registry publication failures (issue #805).

1. npm: a package that has never existed cannot have a trusted publisher, so
   `npm publish` failed with a generic ENEEDAUTH. The publish preflight must
   fail first with the exact web sign-in bootstrap steps, and no token secret
   may bypass them.
2. npm: the exact version is not readable for a few seconds after a successful
   `npm publish`, so the post-publication verifier must retry through a bounded
   propagation window instead of reporting a correct upload as absent.
3. PyPI: pypa/gh-action-pypi-publish wrote `*.publish.attestation` files into
   `dist/`, so the post-publication verifier's broad glob saw four files and
   rejected a correct upload. Only the wheel and sdist form the distribution.
"""
import importlib.util
import io
import os
import re
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts'))
HELPER = ROOT / 'scripts' / 'registry-distributions.py'
spec = importlib.util.spec_from_file_location('registry', HELPER)
registry = importlib.util.module_from_spec(spec)
spec.loader.exec_module(registry)


class NpmPublishPreflight(unittest.TestCase):
    def test_size_budget_uses_actual_compressed_bytes(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'router.tgz'
            with tarfile.open(path, 'w:gz') as archive:
                entry = tarfile.TarInfo('package/runtime/binary')
                entry.size = 4000
                archive.addfile(entry, io.BytesIO(b'\0' * entry.size))
            registry.check_npm_tarball(path, budget=path.stat().st_size)
            with self.assertRaisesRegex(ValueError, 'exceeding .*package/runtime/binary.*4000 bytes unpacked'):
                registry.check_npm_tarball(path, budget=1)

    def test_missing_package_fails_with_bootstrap_steps(self):
        with self.assertRaises(registry.NpmBootstrapRequired) as raised:
            registry.npm_publish_preflight('1.25.4', '45694212338', 'link-assistant/router', lambda _: None)
        message = str(raised.exception)
        for required in ['never been published', 'Trusted Publishing', 'npm login --auth-type=web',
                         'Automatic release recovery', 'for v1.25.4', 'actions/runs/45694212338',
                         'scripts/bootstrap-npm-package.sh 1.25.4 --publish', 'link-assistant-router-1.25.4.tgz',
                         'workflow release.yml']:
            self.assertIn(required, message)
        self.assertNotIn('NPM_TOKEN', message)
        self.assertNotIn('gh workflow run', message)

    def test_existing_package_uses_trusted_publisher(self):
        seen = []
        self.assertTrue(registry.npm_publish_preflight('1.25.5', load=lambda url: seen.append(url) or {'name': '@link-assistant/router'}))
        self.assertEqual(seen, [registry.NPM_PACKAGE_URL])

    def test_registry_errors_are_not_treated_as_a_missing_package(self):
        def unavailable(_):
            raise OSError('registry unavailable')
        with self.assertRaises(OSError):
            registry.npm_publish_preflight('1.25.4', load=unavailable)

    def test_cli_emits_a_github_error_annotation(self):
        # Exercise the real CLI with an offline registry stub via sitecustomize.
        with tempfile.TemporaryDirectory() as root:
            Path(root, 'sitecustomize.py').write_text(
                'import urllib.request, urllib.error\n'
                'def deny(request, timeout=None):\n'
                '    raise urllib.error.HTTPError(getattr(request, "full_url", request), 404, "Not Found", {}, None)\n'
                'urllib.request.urlopen = deny\n')
            env = {**os.environ, 'PYTHONPATH': root, 'GITHUB_RUN_ID': '45694212338',
                   'GITHUB_REPOSITORY': 'link-assistant/router', 'SOURCE_RUN': ''}
            result = subprocess.run([sys.executable, str(HELPER), 'npm', '--version', '1.25.4', '--assets', root,
                                     '--publish-preflight'], env=env, capture_output=True, text=True, timeout=60)
            self.assertEqual(result.returncode, 1, result.stderr)
            self.assertTrue(result.stdout.startswith('::error title=npm first-publish bootstrap required'), result.stdout)
            self.assertIn('actions/runs/45694212338', result.stdout)
            # A token secret must not bypass the bootstrap steps any more.
            env['NPM_TOKEN_CONFIGURED'] = 'true'
            result = subprocess.run([sys.executable, str(HELPER), 'npm', '--version', '1.25.4', '--assets', root,
                                     '--publish-preflight'], env=env, capture_output=True, text=True, timeout=60)
            self.assertEqual(result.returncode, 1, result.stderr)


class NpmPropagation(unittest.TestCase):
    def test_verification_retries_until_the_exact_version_appears(self):
        records = [None, None, {'name': '@link-assistant/router'}]
        original = registry.time.sleep
        registry.time.sleep = lambda _seconds: None
        try:
            self.assertEqual(registry.wait_for_npm_metadata('u', load=lambda _: records.pop(0)),
                             {'name': '@link-assistant/router'})
        finally:
            registry.time.sleep = original
        self.assertEqual(records, [])

    def test_verification_fails_after_the_propagation_window(self):
        self.assertEqual(registry.NPM_PROPAGATION_SECONDS, 300)
        with self.assertRaisesRegex(ValueError, 'npm exact-version metadata is still absent'):
            registry.wait_for_npm_metadata('u', load=lambda _: None, seconds=0)

    def test_verification_accepts_the_packument_while_the_version_url_lags(self):
        packument = {'versions': {'1.26.2': {'name': '@link-assistant/router', 'version': '1.26.2'}}}
        def load(url):
            return packument if url == registry.NPM_PACKAGE_URL else None
        original = registry.time.sleep
        registry.time.sleep = lambda _seconds: None
        try:
            self.assertEqual(
                registry.wait_for_npm_metadata(
                    'https://registry.npmjs.org/@link-assistant%2frouter/1.26.2',
                    load=load, packument_url=registry.NPM_PACKAGE_URL),
                {'name': '@link-assistant/router', 'version': '1.26.2'})
        finally:
            registry.time.sleep = original


class InstallPropagation(unittest.TestCase):
    def test_install_retries_while_the_index_catches_up(self):
        attempts = []
        original = registry.time.sleep
        registry.time.sleep = lambda _seconds: None
        def run(_command, cwd=None, check=False):
            attempts.append(cwd)
            if len(attempts) < 3:
                raise subprocess.CalledProcessError(1, _command)
        try:
            registry.install_until_available(['npm', 'install', 'x@1.2.3'], cwd='/tmp/root', run=run)
        finally:
            registry.time.sleep = original
        self.assertEqual(len(attempts), 3)

    def test_install_fails_after_the_window(self):
        def run(_command, cwd=None, check=False):
            raise subprocess.CalledProcessError(1, _command)
        with self.assertRaises(subprocess.CalledProcessError):
            registry.install_until_available(['pip', 'install', 'x==1.2.3'], seconds=0, run=run)


class PythonDistributionSelection(unittest.TestCase):
    def write(self, root, *names):
        for name in names:
            Path(root, name).write_bytes(name.encode())

    def test_publish_attestations_do_not_change_the_distribution_set(self):
        with tempfile.TemporaryDirectory() as root:
            self.write(root, 'link_assistant_router-1.25.4-py3-none-any.whl', 'link_assistant_router-1.25.4.tar.gz',
                       'link_assistant_router-1.25.4-py3-none-any.whl.publish.attestation',
                       'link_assistant_router-1.25.4.tar.gz.publish.attestation')
            selected = registry.python_distribution_assets(Path(root), '1.25.4')
            self.assertEqual([p.name for p in selected],
                             ['link_assistant_router-1.25.4-py3-none-any.whl', 'link_assistant_router-1.25.4.tar.gz'])

    def test_missing_or_ambiguous_distributions_still_fail(self):
        cases = [
            ['link_assistant_router-1.25.4-py3-none-any.whl'],
            ['link_assistant_router-1.25.4.tar.gz'],
            ['link_assistant_router-1.25.4-py3-none-any.whl', 'link_assistant_router-1.25.4-py2-none-any.whl',
             'link_assistant_router-1.25.4.tar.gz'],
            ['link_assistant_router-1.25.40-py3-none-any.whl', 'link_assistant_router-1.25.40.tar.gz'],
        ]
        for names in cases:
            with self.subTest(names=names), tempfile.TemporaryDirectory() as root:
                self.write(root, *names)
                with self.assertRaisesRegex(ValueError, 'exact attested Python wheel and sdist'):
                    registry.python_distribution_assets(Path(root), '1.25.4')


class Workflow(unittest.TestCase):
    def test_npm_job_runs_the_preflight_before_publishing(self):
        workflow = (ROOT / '.github/workflows/release.yml').read_text()
        job = workflow.split('\n  publish-npm:\n', 1)[1].split('\n  publish-python:\n', 1)[0]
        preflight = job.index('--publish-preflight')
        self.assertLess(job.index('--probe'), preflight)
        self.assertLess(preflight, job.index('npm publish "link-assistant-router-'))
        self.assertIn('id-token: write', job)
        self.assertNotIn('NPM_TOKEN', job)
        self.assertNotIn('NODE_AUTH_TOKEN', job)

    def test_crate_publisher_verifies_the_archive_of_the_requested_release(self):
        workflow = (ROOT / '.github/workflows/release.yml').read_text()
        job = workflow.split('\n  publish-crate:\n', 1)[1].split('\n  finalize-release:\n', 1)[0]
        crate_checkout = job.split('      - name: Setup Rust', 1)[0]
        self.assertIn('ref: ${{ needs.resolve-release-source.outputs.sha }}', crate_checkout)
        self.assertIn('needs.release-javascript.result', job)
        self.assertNotIn('ref: ${{ github.sha }}', crate_checkout)
        # Current policy supplies the archive probe from a separate checkout.
        # The crate itself must still be packaged from the immutable tag.
        policy_checkout = job.index('      - name: Check out crate verification tooling from the workflow commit')
        archive_probe = job.index('      - name: Check for an already delivered identical crate')
        verify_archive = job.index('      - name: Verify the local Cargo archive before publishing')
        publish_crate = job.index('run: rust-script scripts/publish-crate.rs')
        require_archive = job.index('      - name: Require exact non-yanked crate metadata before promotion')
        self.assertIn('path: .router-ci-tools', job[policy_checkout:archive_probe])
        self.assertLess(policy_checkout, archive_probe)
        self.assertLess(archive_probe, verify_archive)
        self.assertLess(verify_archive, publish_crate)
        self.assertLess(publish_crate, require_archive)
        self.assertLess(require_archive, job.index('      - name: Attach the verified crate archive'))
        final = workflow.split('\n  finalize-release:\n', 1)[1].split('\n  publish-dockerhub:\n', 1)[0]
        self.assertIn("needs.publish-crate.result == 'success'", final)
        self.assertIn('gh release edit', final)
        source = workflow.split('  resolve-release-source:', 1)[1].split('  release-javascript:', 1)[0]
        self.assertIn('inputs.release_mode == \'retry-registries\'', source)
        self.assertIn('needs.prepare-registry-retry.outputs.release-version', source)
        script = (ROOT / 'scripts/publish-crate.rs').read_text()
        self.assertIn('does not match the release version', script)

    def test_bootstrap_script_never_rebuilds(self):
        script = (ROOT / 'scripts/bootstrap-npm-package.sh').read_text()
        self.assertIn('gh attestation verify', script)
        self.assertIn('--source-digest "$commit"', script)
        for forbidden in [r'\bnpm pack\b', r'\bnpm run build\b', r'\bcargo\b']:
            self.assertIsNone(re.search(forbidden, script), f'bootstrap must not rebuild: {forbidden}')
        subprocess.run(['bash', '-n', str(ROOT / 'scripts/bootstrap-npm-package.sh')], check=True, timeout=30)


if __name__ == '__main__':
    unittest.main(verbosity=2)
