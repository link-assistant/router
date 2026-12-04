"""Independent cases for the NuGet selection boundary (source draft)."""

import importlib.util
from pathlib import Path
import unittest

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


if __name__ == "__main__":
    unittest.main()
