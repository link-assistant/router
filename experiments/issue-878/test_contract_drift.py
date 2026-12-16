"""Reproduce the two-stage drift in #878 without compiling a binary."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]


class ContractDrift(unittest.TestCase):
    def test_new_global_flag_reports_both_stale_layers(self):
        catalog = json.loads((ROOT / "schemas/operation-catalog.v1.json").read_text())
        for operation in catalog["operations"]:
            options = operation["options"]
            original = next(row for row in options if row["name"] == "disabled_subscriptions")
            options.append(dict(original, name="fixture_option", flag="fixture-option",
                                environment="FIXTURE_OPTION"))
        with tempfile.TemporaryDirectory() as directory:
            fixture = Path(directory) / "catalog.json"
            fixture.write_text(json.dumps(catalog))
            result = subprocess.run(
                [sys.executable, "scripts/generate-contracts.py", "--catalog", str(fixture), "--check"],
                cwd=ROOT, capture_output=True, text=True, timeout=60, check=False,
            )
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn("Stale contracts: schemas/operation-catalog.v1.json", result.stderr)
        self.assertIn("ts/catalog.json", result.stderr)
        self.assertIn("Stale bindings: js/index.d.ts, packages/python/link_assistant_router/__init__.pyi", result.stderr)


if __name__ == "__main__":
    unittest.main()
