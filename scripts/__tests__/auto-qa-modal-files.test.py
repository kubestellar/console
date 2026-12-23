#!/usr/bin/env python3
"""Regression tests for the Auto-QA modal-consistency MODAL_FILES extraction.

Run: python3 scripts/__tests__/auto-qa-modal-files.test.py

Issue #26429: the "Modal and drill-down consistency" check extracted
modal/dialog/drill-down file names from INVENTORY.md with a BRE-style
escaped-pipe alternation ('\\|') under grep -E, where an escaped pipe is a
literal pipe character - so the pattern required a literal '|' inside a
filename, matched nothing, and the "listed in INVENTORY.md but missing"
arm never fired. The character class also carried the #26422 digit defect
(letter-only '[A-Za-z]'), which would have extracted the letter-only
suffix of a digit-bearing name (NightlyE2EStatusModal.tsx yielding
EStatusModal.tsx) once the alternation matched. These tests pin the
corrected escaped-pipe-free, digit-aware extraction, following the
auto-qa-missing-files.test.py model from #26427.
"""
from pathlib import Path
import os
import subprocess
import tempfile
import textwrap
import unittest

WORKFLOW = (Path(__file__).resolve().parents[2] / '.github/workflows/auto-qa.yml').read_text()


class ModalFilesExtractionTests(unittest.TestCase):
    def scan_modals(self, tree):
        """Extract the MODAL_FILES scanner block from auto-qa.yml and run it
        against a sandbox tree. Returns the MISSING_MODALS value it computed."""
        start = WORKFLOW.index('            # Extract modal/drill-down file names from INVENTORY.md')
        end = WORKFLOW.index('            # Check for drill-down views in source not listed in INVENTORY.md', start)
        script = textwrap.dedent(WORKFLOW[start:end])
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for rel, content in tree.items():
                path = root / rel
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(content)
            (root / 'web' / 'src').mkdir(parents=True, exist_ok=True)
            result = subprocess.run(
                ['bash', '-eo', 'pipefail', '-c', script + '\nprintf "%s" "$MISSING_MODALS"'],
                cwd=root / 'web', env={**os.environ, 'LC_ALL': 'C'},
                capture_output=True, text=True, check=True,
            )
        return result.stdout.strip()

    def test_listed_modal_present_in_src_is_not_flagged(self):
        # The alternation must match each branch: a listed modal that
        # exists under src/ produces no missing finding.
        out = self.scan_modals({
            'INVENTORY.md': '| ReservationForm | web/src/components/ReservationFormModal.tsx | `reservation_form` |\n',
            'web/src/components/ReservationFormModal.tsx': 'export default function ReservationFormModal() { return null }\n',
        })
        self.assertEqual('', out)

    def test_dialog_and_drilldown_branches_match(self):
        # With the escaped pipe, only the first alternative (Modal) could
        # ever match even if a literal pipe appeared; Dialog and DrillDown
        # names must be extracted by their own branches.
        out = self.scan_modals({
            'INVENTORY.md': (
                '| Ghost | web/src/components/GhostDialog.tsx | `ghost` |\n'
                '| Deep | web/src/components/DeepDrillDown.tsx | `deep` |\n'
            ),
        })
        self.assertIn('GhostDialog.tsx', out)
        self.assertIn('DeepDrillDown.tsx', out)

    def test_digit_named_modal_is_matched_whole(self):
        # The #26422 digit defect carried into this extraction: a
        # digit-bearing modal name must not be truncated to its
        # letter-only suffix.
        out = self.scan_modals({
            'INVENTORY.md': '| NightlyE2E | web/src/components/cards/NightlyE2EStatusModal.tsx | `nightly_e2e` |\n',
            'web/src/components/cards/NightlyE2EStatusModal.tsx': 'export default function NightlyE2EStatusModal() { return null }\n',
        })
        self.assertEqual('', out)

    def test_genuinely_missing_modal_is_still_flagged(self):
        # The check's real purpose must survive the fix: a modal listed in
        # INVENTORY.md with no file under web/src is still reported.
        out = self.scan_modals({
            'INVENTORY.md': '| Vanished | web/src/components/VanishedModal.tsx | `vanished` |\n',
        })
        self.assertIn('VanishedModal.tsx', out)


if __name__ == '__main__':
    unittest.main()
