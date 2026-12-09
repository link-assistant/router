#!/usr/bin/env python3
"""Offline exact-byte and source-gate regressions, using production helpers."""
import base64
import contextlib
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock
import urllib.error

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts'))


def module(name, filename):
    spec = importlib.util.spec_from_file_location(name, ROOT / 'scripts' / filename)
    result = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(result)
    return result


registry = module('registry', 'registry-distributions.py')
retry = module('retry', 'prepare-registry-retry.py')


class Distributions(unittest.TestCase):
    def test_npm_missing_allows_publish_but_errors_and_different_bytes_fail(self):
        with tempfile.TemporaryDirectory() as root:
            asset = Path(root) / 'package.tgz'
            asset.write_bytes(b'attested tarball')
            record = {'name': '@link-assistant/router', 'version': '1.18.2', 'dist': {
                'tarball': 'https://registry.npmjs.org/exact.tgz',
                'integrity': 'sha512-' + base64.b64encode(hashlib.sha512(asset.read_bytes()).digest()).decode()}}
            self.assertFalse(registry.npm_identity('1.18.2', asset, lambda _: None))
            self.assertTrue(registry.npm_identity('1.18.2', asset, lambda _: record, lambda _: asset.read_bytes()))
            with self.assertRaisesRegex(ValueError, 'differs'):
                registry.npm_identity('1.18.2', asset, lambda _: record, lambda _: b'rebuilt')
            def unauthorized(_):
                raise PermissionError('registry denied publication')
            with self.assertRaises(PermissionError):
                registry.npm_identity('1.18.2', asset, unauthorized)
            record['version'] = '1.18.1'
            with self.assertRaisesRegex(ValueError, 'identity'):
                registry.npm_identity('1.18.2', asset, lambda _: record)

    def test_python_requires_complete_matching_unyanked_distributions(self):
        with tempfile.TemporaryDirectory() as root:
            assets = [Path(root)/'link_assistant_router-1.18.2-py3-none-any.whl', Path(root)/'link_assistant_router-1.18.2.tar.gz']
            for asset in assets:
                asset.write_bytes(asset.name.encode())
            record = {'info': {'name': 'link-assistant-router', 'version': '1.18.2'}, 'urls': [
                {'filename': a.name, 'url': a.name, 'digests': {'sha256': hashlib.sha256(a.read_bytes()).hexdigest()}, 'yanked': False}
                for a in assets]}
            self.assertFalse(registry.python_identity('1.18.2', assets, lambda _: None))
            self.assertTrue(registry.python_identity('1.18.2', assets, lambda _: record, lambda name: (Path(root)/name).read_bytes()))
            with self.assertRaisesRegex(ValueError, 'differs'):
                registry.python_identity('1.18.2', assets, lambda _: record, lambda _: b'rebuilt')
            del record['urls'][0]['yanked']
            with self.assertRaisesRegex(ValueError, 'no yank status'):
                registry.python_identity('1.18.2', assets, lambda _: record)
            record['urls'][0]['yanked'] = True
            with self.assertRaisesRegex(ValueError, 'yanked'):
                registry.python_identity('1.18.2', assets, lambda _: record)
            record['urls'].pop()
            with self.assertRaisesRegex(ValueError, 'set differs'):
                registry.python_identity('1.18.2', assets, lambda _: record)

    def test_python_distribution_assets_ignore_publish_attestation_sidecars(self):
        # Issue #806: after pypa/gh-action-pypi-publish uploads 1.25.4, dist/
        # also holds its .publish.attestation sidecars. They are not
        # distributions and must not fail the post-publication verification.
        version = '1.25.4'
        wheel, sdist = f'link_assistant_router-{version}-py3-none-any.whl', f'link_assistant_router-{version}.tar.gz'
        with tempfile.TemporaryDirectory() as root:
            dist = Path(root)
            for name in [wheel, sdist, f'{wheel}.publish.attestation', f'{sdist}.publish.attestation']:
                (dist/name).write_bytes(name.encode())
            assets = registry.python_distribution_assets(dist, version)
            self.assertEqual([a.name for a in assets], [wheel, sdist])
            record = {'info': {'name': 'link_assistant_router', 'version': version}, 'urls': [
                {'filename': a.name, 'url': a.name, 'digests': {'sha256': hashlib.sha256(a.read_bytes()).hexdigest()}, 'yanked': False}
                for a in assets]}
            self.assertTrue(registry.python_identity(version, assets, lambda _: record, lambda name: (dist/name).read_bytes()))
            record['urls'].append(record['urls'][0].copy())
            with self.assertRaisesRegex(ValueError, 'set differs'):
                registry.python_identity(version, assets, lambda _: record)
            record['urls'].pop()
            # The exact-set check against PyPI still fails closed on an unexpected third distribution.
            record['urls'].append({**record['urls'][0], 'filename': f'link_assistant_router-{version}-cp312-abi3-manylinux_2_28_x86_64.whl'})
            with self.assertRaisesRegex(ValueError, 'set differs'):
                registry.python_identity(version, assets, lambda _: record)

    def test_python_distribution_assets_reject_missing_or_extra_local_distributions(self):
        version = '1.25.4'
        wheel, sdist = f'link_assistant_router-{version}-py3-none-any.whl', f'link_assistant_router-{version}.tar.gz'
        cases = {
            'missing wheel': [sdist, f'{sdist}.publish.attestation'],
            'missing sdist': [wheel, f'{wheel}.publish.attestation'],
            'only sidecars': [f'{wheel}.publish.attestation', f'{sdist}.publish.attestation'],
            'extra wheel': [wheel, sdist, f'link_assistant_router-{version}-cp312-abi3-manylinux_2_28_x86_64.whl'],
            'extra format': [wheel, sdist, f'link_assistant_router-{version}.zip'],
            'other version': [wheel, sdist, 'link_assistant_router-1.25.40.tar.gz'],
            'prefix only': ['link_assistant_router-1.25.40-py3-none-any.whl', 'link_assistant_router-1.25.40.tar.gz'],
            'empty': [],
        }
        for case, names in cases.items():
            with self.subTest(case=case), tempfile.TemporaryDirectory() as root:
                for name in names:
                    (Path(root)/name).write_bytes(name.encode())
                with self.assertRaisesRegex(ValueError, 'exact attested Python wheel and sdist'):
                    registry.python_distribution_assets(Path(root), version)

    def test_python_cli_verifies_dist_with_attestation_sidecars(self):
        # Drive main() as the workflow does, with only the network replaced.
        version = '1.25.4'
        wheel, sdist = f'link_assistant_router-{version}-py3-none-any.whl', f'link_assistant_router-{version}.tar.gz'
        with tempfile.TemporaryDirectory() as root:
            dist = Path(root)
            for name in [wheel, sdist, f'{wheel}.publish.attestation', f'{sdist}.publish.attestation']:
                (dist/name).write_bytes(name.encode())
            record = {'info': {'name': 'link-assistant-router', 'version': version}, 'urls': [
                {'filename': n, 'url': f'https://files.pythonhosted.org/{n}',
                 'digests': {'sha256': hashlib.sha256(n.encode()).hexdigest()}, 'yanked': False}
                for n in [wheel, sdist]]}
            installed = []
            argv = ['registry-distributions.py', 'python', '--version', version, '--assets', str(dist)]

            def open_url(request, timeout):
                if request.full_url == f'https://pypi.org/pypi/link-assistant-router/{version}/json':
                    return io.BytesIO(json.dumps(record).encode())
                return io.BytesIO((dist / request.full_url.rsplit('/', 1)[-1]).read_bytes())

            with mock.patch.object(registry.urllib.request, 'urlopen', open_url), \
                    mock.patch.object(registry, 'install', lambda *call: installed.append(call)):
                for extra, expected in [([], 'Verified registry hashes'), (['--probe'], 'present=true')]:
                    output = io.StringIO()
                    with mock.patch.object(sys, 'argv', argv + extra), contextlib.redirect_stdout(output):
                        registry.main()
                    self.assertIn(expected, output.getvalue())
            self.assertEqual([call[:2] for call in installed], [('python', version)])

    def test_retry_requires_exact_tag_repository_workflow_and_successful_gates(self):
        record = {'head_sha': 'commit', 'path': '.github/workflows/release.yml', 'repository': {'full_name': 'link-assistant/router'}, 'head_branch': 'v1.18.2', 'event': 'workflow_dispatch'}
        lifecycle_step = {'name': 'Exercise shipped host CLI against the forwarded router', 'conclusion': 'success'}
        jobs = [
            {'name': 'Verify published release provenance', 'conclusion': 'success'},
            {'name': 'Verify macOS client lifecycle', 'conclusion': 'success', 'steps': [lifecycle_step]},
        ]
        retry.validate_run(record, jobs, 'link-assistant/router', '1.18.2', 'commit')
        for key, bad in [('head_sha', 'other'), ('path', 'other.yml'), ('head_branch', 'main'), ('event', 'pull_request')]:
            with self.subTest(key=key), self.assertRaises(ValueError):
                retry.validate_run({**record, key: bad}, jobs, 'link-assistant/router', '1.18.2', 'commit')
        for conclusion in ['skipped', 'failure', None]:
            with self.subTest(conclusion=conclusion), self.assertRaises(ValueError):
                retry.validate_run(record, [jobs[0], {**jobs[1], 'conclusion': conclusion}], 'link-assistant/router', '1.18.2', 'commit')
        legacy_step = {'name': 'Run the host CLI lifecycle against the forwarded router', 'conclusion': 'success'}
        for steps in [[], [{**lifecycle_step, 'conclusion': 'skipped'}], [lifecycle_step, lifecycle_step], [legacy_step]]:
            with self.subTest(steps=steps), self.assertRaisesRegex(ValueError, 'Exercise shipped host CLI'):
                retry.validate_run(record, [jobs[0], {**jobs[1], 'steps': steps}], 'link-assistant/router', '1.18.2', 'commit')

    def test_retry_accepts_an_explicit_remote_skip_only_with_successful_local_verification(self):
        repository, version, commit = 'link-assistant/router', '1.18.2', 'commit'
        record = {
            'head_sha': commit, 'path': '.github/workflows/release.yml',
            'repository': {'full_name': repository}, 'head_branch': f'v{version}', 'event': 'workflow_dispatch',
        }
        required = [
            'Download and verify the published darwin-arm64 asset',
            'Exercise shipped host CLI against the local fixture',
            'Check remote macOS lifecycle configuration',
        ]
        remote = [
            'Forward the remote router to a localhost port',
            'Exercise shipped host CLI against the forwarded router',
        ]
        skipped = dict.fromkeys(required, 'success') | dict.fromkeys(remote, 'skipped')

        def verify(outcomes, *, provenance='success', duplicate=None):
            steps = [{'name': name, 'conclusion': result} for name, result in outcomes.items()]
            if duplicate:
                steps.append({'name': duplicate, 'conclusion': outcomes[duplicate]})
            retry.validate_run(record, [
                {'name': 'Verify published release provenance', 'conclusion': provenance},
                {'name': 'Verify macOS client lifecycle', 'conclusion': 'success', 'steps': steps},
            ], repository, version, commit)

        verify(skipped)
        verify(dict.fromkeys(required + remote, 'success'))
        with self.assertRaisesRegex(ValueError, 'provenance'):
            verify(skipped, provenance='failure')
        for name in required + remote:
            with self.subTest(missing=name), self.assertRaises(ValueError):
                verify({step: result for step, result in skipped.items() if step != name})
            with self.subTest(duplicate=name), self.assertRaises(ValueError):
                verify(skipped, duplicate=name)
            for result in ('failure', 'cancelled', 'skipped' if name in required else 'success'):
                with self.subTest(name=name, result=result), self.assertRaises(ValueError):
                    verify({**skipped, name: result})

    def test_retry_requires_a_successful_policy_receipt_for_the_disabled_lifecycle(self):
        repository, version, commit = 'link-assistant/router', '1.18.2', 'commit'
        record = {
            'head_sha': commit, 'path': '.github/workflows/release.yml',
            'repository': {'full_name': repository}, 'head_branch': f'v{version}', 'event': 'workflow_dispatch',
        }
        receipt = {'name': 'Record disabled macOS lifecycle policy', 'conclusion': 'success'}
        provenance = {'name': 'Verify published release provenance', 'conclusion': 'success', 'steps': [receipt]}
        lifecycle = {'name': 'Verify macOS client lifecycle', 'conclusion': 'skipped'}
        retry.validate_run(record, [provenance, lifecycle], repository, version, commit)
        for jobs in [
            [provenance], [provenance, lifecycle, lifecycle],
            [{**provenance, 'conclusion': 'failure'}, lifecycle],
            [{**provenance, 'steps': []}, lifecycle],
            [{**provenance, 'steps': [receipt, receipt]}, lifecycle],
            [{**provenance, 'steps': [{**receipt, 'conclusion': 'cancelled'}]}, lifecycle],
            *([provenance, {**lifecycle, 'conclusion': result}] for result in ('success', 'failure', 'cancelled', None)),
        ]:
            with self.subTest(jobs=jobs), self.assertRaises(ValueError):
                retry.validate_run(record, jobs, repository, version, commit)

    def test_workflow_supports_existing_assets_and_exact_hash_checks(self):
        workflow = (ROOT/'.github/workflows/release.yml').read_text()
        self.assertTrue('prepare-registry-retry:' in workflow, "missing retry job")
        self.assertIn('scripts/registry-distributions.py npm', workflow)
        python = workflow.split('\n  publish-python:\n', 1)[1].split('\n  publish-crate:\n', 1)[0]
        python_command = 'python3 scripts/registry-distributions.py python --version "$RELEASE_VERSION" --assets dist'
        probe = python.index(f'{python_command} --probe --stage-missing dist-publish >> "$GITHUB_OUTPUT"')
        publish = python.index('uses: pypa/gh-action-pypi-publish@')
        verify = python.index(f'{python_command}\n')
        self.assertLess(probe, publish)
        self.assertLess(publish, verify)
        self.assertIn("if: steps.registry.outputs.present != 'true'", python[publish:verify])
        self.assertIn('packages-dir: dist-publish', python[publish:verify])
        self.assertIn("needs.prepare-registry-retry.result == 'success'", workflow)
        final = workflow.split('\n  finalize-release:\n', 1)[1].split('\n  publish-dockerhub:\n', 1)[0]
        for required in ["needs.publish-npm.result == 'success'", "needs.publish-crate.result == 'success'"]:
            self.assertTrue(required in final, f'promotion lost required gate: {required}')
        crate = workflow.split('\n  publish-crate:\n', 1)[1].split('\n  finalize-release:\n', 1)[0]
        self.assertLess(crate.index('Wait for Crate availability'), crate.index('Require exact non-yanked crate metadata'))
        self.assertNotIn('needs.publish-python', final)
        prepare = workflow.split('  prepare-registry-retry:', 1)[1].split('  publish-npm:', 1)[0]
        for required in ['--source-digest "$RELEASE_COMMIT"', 'sha256sum -c', 'scripts/check-release-provenance.rs']:
            self.assertTrue(required in prepare, f'retry lost identity verification: {required}')
        self.assertNotIn('cargo build', prepare)
        self.assertNotIn('gh release upload', prepare)


class PyPIPropagation(unittest.TestCase):
    version = '1.25.6'
    metadata_url = f'https://pypi.org/pypi/link-assistant-router/{version}/json'

    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.dist = Path(temporary.name)
        self.urls = {}
        for filename in [f'link_assistant_router-{self.version}-py3-none-any.whl',
                         f'link_assistant_router-{self.version}.tar.gz']:
            content = filename.encode()
            (self.dist / filename).write_bytes(content)
            self.urls[f'https://files.pythonhosted.org/{filename}'] = content
        self.record = {
            'info': {'name': 'link-assistant-router', 'version': self.version},
            'urls': [
                {'filename': url.rsplit('/', 1)[-1], 'url': url, 'yanked': False,
                 'digests': {'sha256': hashlib.sha256(content).hexdigest()}}
                for url, content in self.urls.items()
            ],
        }
        self.read_metadata = mock.Mock(return_value=self.record)
        self.requests = []
        self.install = mock.Mock()
        self.elapsed = 0
        self.clock = mock.Mock()
        self.clock.monotonic.side_effect = lambda: self.elapsed
        self.clock.sleep.side_effect = self.advance_clock

    def advance_clock(self, seconds):
        self.elapsed += seconds

    def http_error(self, status):
        return urllib.error.HTTPError(self.metadata_url, status, 'test response', {}, None)

    def open_url(self, request, timeout):
        url = request.full_url
        self.requests.append(url)
        if url == self.metadata_url:
            return io.BytesIO(json.dumps(self.read_metadata()).encode())
        return io.BytesIO(self.urls[url])

    def verify(self, *arguments):
        argv = ['registry-distributions.py', 'python', '--version', self.version,
                '--assets', str(self.dist), *arguments]
        output = io.StringIO()
        with mock.patch.object(sys, 'argv', argv), contextlib.redirect_stdout(output), \
                mock.patch.object(registry, 'time', self.clock), \
                mock.patch.object(registry.urllib.request, 'urlopen', self.open_url), \
                mock.patch.object(registry, 'install', self.install):
            registry.main()
        return output.getvalue()

    def test_post_publish_verifies_after_metadata_propagates(self):
        self.read_metadata.side_effect = [self.http_error(404) for _ in range(3)] + [self.record]
        self.assertIn('Verified registry hashes and ordinary exact-version python install', self.verify())
        self.assertEqual(self.requests, [self.metadata_url] * 4 + list(self.urls))
        self.assertEqual(self.clock.sleep.call_args_list, [mock.call(2), mock.call(4), mock.call(8)])
        self.install.assert_called_once_with('python', self.version, mock.ANY)

    def test_post_publish_fails_if_metadata_is_still_absent_after_timeout(self):
        self.read_metadata.side_effect = self.raise_http_404
        with self.assertRaisesRegex(ValueError, 'still absent after waiting 180 seconds'):
            self.verify()
        self.assertEqual(self.elapsed, 180)
        self.assertEqual(self.clock.sleep.call_args_list,
                         [mock.call(seconds) for seconds in [2, 4, 8, 16, 30, 30, 30, 30, 30]])
        self.assertEqual(self.requests, [self.metadata_url] * 10)
        self.install.assert_not_called()

    def raise_http_404(self):
        raise self.http_error(404)

    def test_pre_publish_probe_reports_missing_after_one_lookup(self):
        self.read_metadata.side_effect = [self.http_error(404)]
        self.assertEqual(self.verify('--probe'), 'present=false\n')
        self.assertEqual(self.requests, [self.metadata_url])
        self.clock.sleep.assert_not_called()
        self.install.assert_not_called()

    def test_partial_publication_stages_only_the_missing_attested_sdist(self):
        wheel, sdist = self.record['urls']
        self.read_metadata.side_effect = [{**self.record, 'urls': [wheel]}, self.record]
        upload = self.dist / 'upload'
        self.assertEqual(self.verify('--probe', '--stage-missing', str(upload)), 'present=false\n')
        self.assertEqual([asset.name for asset in upload.iterdir()], [sdist['filename']])
        self.assertEqual((upload / sdist['filename']).read_bytes(), self.urls[sdist['url']])
        self.assertEqual(self.requests, [self.metadata_url, wheel['url']])

        retry = self.dist / 'retry'
        self.assertEqual(self.verify('--probe', '--stage-missing', str(retry)), 'present=true\n')
        self.assertFalse(retry.exists())
        self.install.assert_not_called()

    def test_partial_publication_refuses_a_mismatched_existing_wheel(self):
        wheel = {**self.record['urls'][0], 'digests': {'sha256': 'wrong'}}
        self.read_metadata.return_value = {**self.record, 'urls': [wheel]}
        upload = self.dist / 'upload'
        with self.assertRaisesRegex(ValueError, 'differs from the attested asset'):
            self.verify('--probe', '--stage-missing', str(upload))
        self.assertFalse(upload.exists())

    def test_post_publish_waits_for_the_remaining_distribution_to_propagate(self):
        self.read_metadata.side_effect = [{**self.record, 'urls': self.record['urls'][:1]}, self.record]
        self.assertIn('Verified registry hashes and ordinary exact-version python install', self.verify())
        self.assertEqual(self.requests, [self.metadata_url] * 2 + list(self.urls))
        self.clock.sleep.assert_called_once_with(2)

    def test_post_publish_fails_if_the_remaining_distribution_never_appears(self):
        self.read_metadata.return_value = {**self.record, 'urls': self.record['urls'][:1]}
        with self.assertRaisesRegex(ValueError, 'distributions still missing after waiting 180 seconds'):
            self.verify()
        self.assertEqual(self.elapsed, 180)
        self.install.assert_not_called()

    def test_post_publish_does_not_retry_other_http_or_network_errors(self):
        for error in [self.http_error(401), self.http_error(403), self.http_error(503),
                      urllib.error.URLError('connection failed')]:
            with self.subTest(error=error):
                self.read_metadata.side_effect = [error, self.record]
                with self.assertRaises(type(error)) as caught:
                    self.verify()
                self.assertIs(caught.exception, error)
                if isinstance(error, urllib.error.HTTPError):
                    self.assertTrue(error.closed)
        self.assertEqual(self.requests, [self.metadata_url] * 4)
        self.clock.sleep.assert_not_called()
        self.install.assert_not_called()

    def test_post_publish_does_not_retry_invalid_visible_metadata(self):
        wheel, sdist = self.record['urls']
        cases = [
            (None, 'null metadata'),
            ({**self.record, 'info': {**self.record['info'], 'version': '1.25.5'}}, 'wrong package identity'),
            ({**self.record, 'urls': [wheel, sdist, {**wheel, 'filename': 'extra.whl'}]}, 'distribution set differs'),
            ({**self.record, 'urls': [{**wheel, 'yanked': True}, sdist]}, 'distribution is yanked'),
            ({**self.record, 'urls': [{**wheel, 'digests': {'sha256': 'bad'}}, sdist]}, 'differs from the attested asset'),
        ]
        for record, message in cases:
            with self.subTest(message=message):
                self.read_metadata.side_effect = [record, self.record]
                with self.assertRaisesRegex(ValueError, message):
                    self.verify()
        self.assertEqual(self.requests, [self.metadata_url] * len(cases))
        self.clock.sleep.assert_not_called()
        self.install.assert_not_called()


if __name__ == '__main__':
    unittest.main(verbosity=2)
