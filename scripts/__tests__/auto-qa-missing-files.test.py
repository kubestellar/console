#!/usr/bin/env python3
"""Regression tests for the Auto-QA missing-files scanner (no YAML dependency).

Run: python3 scripts/__tests__/auto-qa-missing-files.test.py

Issue #26422: the page-component half of the "Missing component files"
check extracted names from INVENTORY.md with a letter-only class
('[A-Z][A-Za-z]+\\.tsx'), which cannot match a component whose name
carries a digit. grep -o then returned the longest letter-only suffix of
the name instead - NightlyE2EStatus.tsx yielded the phantom EStatus.tsx -
and the check filed "referenced in INVENTORY.md but not found in src/"
findings for files that never existed (all 185 listed files exist). These
tests pin the corrected digit-aware behaviour.
"""
from pathlib import Path
import os
import subprocess
import tempfile
import textwrap
import unittest

WORKFLOW = (Path(__file__).resolve().parents[2] / '.github/workflows/auto-qa.yml').read_text()


class MissingFilesScannerTests(unittest.TestCase):
    def scan_pages(self, tree):
        """Extract the page-component scanner block from auto-qa.yml and run it
        against a sandbox tree. Returns the PAGE_MISSING value it computed."""
        start = WORKFLOW.index('# Check that page component files referenced exist')
        end = WORKFLOW.index('if [ -n "$PAGE_MISSING" ]', start)
        script = textwrap.dedent(WORKFLOW[start:end])
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for rel, content in tree.items():
                path = root / rel
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(content)
            (root / 'web' / 'src').mkdir(parents=True, exist_ok=True)
            result = subprocess.run(
                ['bash', '-eo', 'pipefail', '-c', script + '\nprintf "%s" "$PAGE_MISSING"'],
                cwd=root / 'web', env={**os.environ, 'LC_ALL': 'C'},
                capture_output=True, text=True, check=True,
            )
        return result.stdout.strip()

    def test_digit_named_component_is_matched_whole(self):
        # The #26422 false positive: NightlyE2EStatus.tsx exists and is
        # listed, but the letter-only class extracted EStatus.tsx from it.
        out = self.scan_pages({
            'INVENTORY.md': '| NightlyE2EStatus | web/src/components/cards/llmd/NightlyE2EStatus.tsx | `nightly_e2e_status` |\n',
            'web/src/components/cards/llmd/NightlyE2EStatus.tsx': 'export default function NightlyE2EStatus() { return null }\n',
        })
        self.assertEqual('', out)

    def test_all_digits_only_suffix_name_is_matched_whole(self):
        # Game2048.tsx / ISO27001Audit.tsx class: without digits in the
        # class the name is unmatchable from its start and grep returns
        # whatever letter-only substring starts latest.
        out = self.scan_pages({
            'INVENTORY.md': '| Game2048 | web/src/components/cards/Game2048.tsx | `game_2048` |\n',
            'web/src/components/cards/Game2048.tsx': 'export default function Game2048() { return null }\n',
        })
        self.assertEqual('', out)

    def test_genuinely_missing_page_is_still_flagged(self):
        # The check's real purpose must survive the fix: a listed page
        # with no file under web/src is still reported.
        out = self.scan_pages({
            'INVENTORY.md': '| Ghost | web/src/components/cards/Ghost.tsx | `ghost` |\n',
        })
        self.assertIn('Ghost.tsx', out)

    def test_letter_named_component_still_matches(self):
        out = self.scan_pages({
            'INVENTORY.md': '| ServiceStatus | web/src/components/cards/ServiceStatus.tsx | `service_status` |\n',
            'web/src/components/cards/ServiceStatus.tsx': 'export default function ServiceStatus() { return null }\n',
        })
        self.assertEqual('', out)

    def test_lowercase_and_test_suffixes_are_not_page_names(self):
        # The extraction stays anchored to an uppercase start, so
        # test-file names and lowercase references do not enter the set.
        out = self.scan_pages({
            'INVENTORY.md': (
                '| Foo | web/src/components/Foo.tsx | `foo` |\n'
                'Some prose mentioning foo.test.tsx and bar.md paths.\n'
            ),
            'web/src/components/Foo.tsx': 'export default function Foo() { return null }\n',
        })
        self.assertEqual('', out)


if __name__ == '__main__':
    unittest.main()
