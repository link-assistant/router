"""Independent one-file selection and complete policy-preservation regressions."""

import importlib.util
from pathlib import Path
import subprocess
import tempfile
import tomllib
import unittest

SPEC = importlib.util.spec_from_file_location(
    "mutation_target", Path(__file__).resolve().parents[2] / "scripts/prepare-mutation-target.py"
)
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


class MutationTargetTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        subprocess.run(["git", "init", "--quiet", self.root], check=True)
        (self.root / ".cargo").mkdir()
        self.original = (Path(__file__).resolve().parents[2] / ".cargo/mutants.toml").read_text()
        (self.root / ".cargo/mutants.toml").write_text(self.original)
        (self.root / "one.rs").write_text("fn one() -> bool { true }\n")
        (self.root / "two.rs").write_text("fn two() -> bool { false }\n")
        subprocess.run(["git", "add", "one.rs", "two.rs"], cwd=self.root, check=True)
        self.output = self.root / "selected.toml"

    def test_selects_exactly_one_module_and_retains_every_other_policy(self):
        MODULE.prepare_target(self.root, "one.rs", self.output)
        expected = tomllib.loads(self.original)
        expected["examine_globs"] = ["one.rs"]
        self.assertEqual(tomllib.loads(self.output.read_text()), expected)
        self.assertEqual((self.root / ".cargo/mutants.toml").read_text(), self.original)
        # A stale output may not quietly select a previous dispatch's target.
        with self.assertRaises(FileExistsError):
            MODULE.prepare_target(self.root, "two.rs", self.output)

    def test_refuses_globs_escape_missing_and_untracked_sources(self):
        (self.root / "untracked.rs").write_text("// untracked\n")
        for target in ["*.rs", "../one.rs", "/one.rs", "./one.rs", "a//b.rs", "one.rs\n",
                       "missing.rs", "untracked.rs"]:
            with self.subTest(target=target), self.assertRaises((ValueError, subprocess.CalledProcessError)):
                MODULE.prepare_target(self.root, target, self.output)
            self.assertFalse(self.output.exists())

    def test_refuses_linked_source_or_output_and_unrecognized_configuration(self):
        (self.root / "link.rs").symlink_to("one.rs")
        subprocess.run(["git", "add", "link.rs"], cwd=self.root, check=True)
        with self.assertRaisesRegex(ValueError, "symlink"):
            MODULE.prepare_target(self.root, "link.rs", self.output)
        self.output.symlink_to("two.rs")
        with self.assertRaises(FileExistsError):
            MODULE.prepare_target(self.root, "one.rs", self.output)
        self.assertEqual((self.root / "two.rs").read_text(), "fn two() -> bool { false }\n")
        self.output.unlink()
        (self.root / ".cargo/mutants.toml").write_text('examine_globs = ["one.rs"]\nprofile = "other"\n')
        with self.assertRaisesRegex(ValueError, "complete original"):
            MODULE.prepare_target(self.root, "one.rs", self.output)
        self.assertFalse(self.output.exists())


if __name__ == "__main__":
    unittest.main()
