"""Independent cases for the NuGet selection boundary (source draft)."""

import importlib.util
import contextlib
import io
from pathlib import Path
import tempfile
import unittest
from unittest import mock

SPEC = importlib.util.spec_from_file_location("nuget_credential", Path(__file__).parents[1] / "nuget_credential.py")
AUTH = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(AUTH)


class NugetCredentialTests(unittest.TestCase):
    def test_trusted_success_ignores_invalid_unused_secret(self):
        def unexpected(*args):
            self.fail("Fallback must not be used")

        self.assertEqual(AUTH.resolve_credential({
            "NUGET_OIDC_OUTCOME": "success", "NUGET_OIDC_KEY": "short-lived",
            "NUGET_API_KEY": "unused-invalid",
        }, unexpected), ("short-lived", "trusted publishing"))

    def test_failed_or_unavailable_exchange_checks_original_fallback(self):
        for outcome in ("failure", "skipped", "success"):
            with self.subTest(outcome=outcome):
                def verify(url, key):
                    self.assertEqual(url, "https://www.nuget.org/api/v2/package/create-verification-key/Example.Package")
                    self.assertEqual(key, "original-key")
                    return {"Key": "derived-verification-only-key"}

                self.assertEqual(AUTH.resolve_credential({
                    "NUGET_OIDC_OUTCOME": outcome, "NUGET_API_KEY": "original-key",
                    "NUGET_PACKAGE_ID": "Example.Package",
                }, verify), ("original-key", "validated token fallback"))

    def test_unavailable_or_malformed_verification_is_fatal(self):
        env = {"NUGET_API_KEY": "secret", "NUGET_PACKAGE_ID": "Example.Package"}
        def unavailable(*args):
            raise OSError("private response secret")

        for request in (lambda *args: {}, lambda *args: {"Key": None}, unavailable):
            with self.assertRaisesRegex(ValueError, "validity check failed"):
                AUTH.resolve_credential(env, request)
        for key in ("", "bad\noutput=inject"):
            with self.assertRaisesRegex(ValueError, "no usable fallback"):
                AUTH.resolve_credential({**env, "NUGET_API_KEY": key})

    def test_selected_key_reaches_only_child_environment(self):
        for trusted in (True, False):
            with self.subTest(trusted=trusted), tempfile.TemporaryDirectory() as directory:
                output = Path(directory) / "output"
                environment = Path(directory) / "environment"
                output.write_text("existing-output\n")
                environment.write_text("existing-environment\n")
                env = {
                    "NUGET_OIDC_OUTCOME": "success" if trusted else "failure",
                    "NUGET_OIDC_KEY": "trusted-secret",
                    "NUGET_API_KEY": "fallback-secret",
                    "NUGET_PACKAGE_ID": "Example.Package",
                    "GITHUB_OUTPUT": str(output), "GITHUB_ENV": str(environment),
                    "OTHER_SETTING": "preserved",
                }
                selected = "trusted-secret" if trusted else "fallback-secret"
                command = ["bash", "scripts/publish-release.sh"]
                stdout, stderr = io.StringIO(), io.StringIO()
                with mock.patch.dict(AUTH.os.environ, env, clear=True), \
                        mock.patch.object(AUTH, "verification_request", return_value={"Key": "derived-secret"}) as verify, \
                        mock.patch.object(AUTH.subprocess, "run", return_value=mock.Mock(returncode=0)) as run, \
                        contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                    # The resolver's injectable request has its own existing
                    # selection cases; override its default for this CLI case.
                    original = AUTH.resolve_credential
                    with mock.patch.object(AUTH, "resolve_credential", side_effect=lambda values: original(values, verify)):
                        self.assertEqual(AUTH.main(["--", *command]), 0)
                args, options = run.call_args
                self.assertEqual(args, (command,))
                self.assertEqual(options["env"]["NUGET_API_KEY"], selected)
                self.assertEqual(options["env"]["OTHER_SETTING"], "preserved")
                self.assertNotIn("NUGET_OIDC_KEY", options["env"])
                self.assertNotIn("NUGET_OIDC_OUTCOME", options["env"])
                self.assertFalse(options["check"])
                self.assertNotIn("shell", options)
                self.assertEqual(verify.call_count, 0 if trusted else 1)
                for key in ("trusted-secret", "fallback-secret", "derived-secret", "::add-mask::"):
                    self.assertNotIn(key, stdout.getvalue() + stderr.getvalue())
                self.assertEqual(output.read_text(), "existing-output\n")
                self.assertEqual(environment.read_text(), "existing-environment\n")

    def test_publish_needs_no_runner_output_file_and_preserves_child_failure(self):
        env = {"NUGET_OIDC_OUTCOME": "success", "NUGET_OIDC_KEY": "short-lived"}
        for child_status, expected in ((0, 0), (17, 17), (-9, 137)):
            with self.subTest(status=child_status), mock.patch.dict(AUTH.os.environ, env, clear=True), \
                    mock.patch.object(AUTH.subprocess, "run", return_value=mock.Mock(returncode=child_status)), \
                    contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(AUTH.main(["--", "bash", "scripts/publish-release.sh"]), expected)

    def test_rejected_selection_blocks_publishing_without_leaking_exception(self):
        stdout, stderr = io.StringIO(), io.StringIO()
        with mock.patch.object(AUTH, "resolve_credential", side_effect=ValueError("private-key-and-response")), \
                mock.patch.object(AUTH.subprocess, "run") as run, \
                contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            self.assertEqual(AUTH.main(["--", "bash", "scripts/publish-release.sh"]), 1)
        run.assert_not_called()
        self.assertIn("publication is blocked", stdout.getvalue())
        self.assertNotIn("private-key-and-response", stdout.getvalue() + stderr.getvalue())

    def test_failed_preflight_selection_still_collects_all_original_probes(self):
        with mock.patch.object(AUTH, "resolve_credential", side_effect=ValueError("private-key")), \
                mock.patch.object(AUTH.subprocess, "run", return_value=mock.Mock(returncode=0)) as run, \
                contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(AUTH.main(["--preflight", "--", "bash", "scripts/preflight-credentials.sh"]), 1)
        run.assert_called_once()
        self.assertEqual(run.call_args.args[0], ["bash", "scripts/preflight-credentials.sh"])
        self.assertNotIn("NUGET_API_KEY", run.call_args.kwargs["env"])

    def test_disabled_target_and_pull_request_report_skip_selection(self):
        env = {"NUGET_AUTH_REQUIRED": "false", "NUGET_API_KEY": "unused-secret", "NUGET_OIDC_KEY": "unused-oidc"}
        with mock.patch.dict(AUTH.os.environ, env, clear=True), \
                mock.patch.object(AUTH, "resolve_credential") as select, \
                mock.patch.object(AUTH.subprocess, "run", return_value=mock.Mock(returncode=0)) as run:
            self.assertEqual(AUTH.main(["--", "bash", "scripts/preflight-credentials.sh"]), 0)
        select.assert_not_called()
        self.assertNotIn("NUGET_API_KEY", run.call_args.kwargs["env"])
        self.assertNotIn("NUGET_OIDC_KEY", run.call_args.kwargs["env"])

    def test_missing_command_and_spawn_error_fail_without_private_diagnostics(self):
        stdout = io.StringIO()
        with mock.patch.object(AUTH.subprocess, "run") as run, contextlib.redirect_stdout(stdout):
            for args in ([], ["--"], ["--preflight", "--"], ["bash", "publish.sh"]):
                self.assertEqual(AUTH.main(args), 1)
        run.assert_not_called()
        with mock.patch.dict(AUTH.os.environ, {"NUGET_AUTH_REQUIRED": "false"}, clear=True), \
                mock.patch.object(AUTH.subprocess, "run", side_effect=OSError("private-path")), \
                contextlib.redirect_stdout(stdout):
            self.assertEqual(AUTH.main(["--", "missing-command"]), 1)
        self.assertNotIn("private-path", stdout.getvalue())


if __name__ == "__main__":
    unittest.main()
