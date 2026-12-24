#!/usr/bin/env python3
"""Regression tests for the Auto-QA modal-consistency scanner (no YAML dependency).

Run: python3 scripts/__tests__/auto-qa-modal-consistency.test.py

Issue #26429: the MODAL_FILES extraction in the "Check: Modal and drill-down
consistency" step used BRE alternation syntax (backslash-pipe) inside a
grep -E pattern, where a literal pipe is required - so the pattern demanded
a literal `|` inside a filename and matched nothing, leaving the
"Modals/dialogs/drill-downs in INVENTORY.md but missing" arm permanently
vacuous. These tests pin the corrected alternation plus the digit-aware
name class (#26422) against both halves of the check.
"""
from pathlib import Path
import os
import subprocess
import tempfile
import textwrap
import unittest

WORKFLOW = (Path(__file__).resolve().parents[2] / '.github/workflows/auto-qa.yml').read_text()


class ModalConsistencyScannerTests(unittest.TestCase):
    def scan_modals(self, tree):
        """Extract the modal-consistency scanner block from auto-qa.yml and
        run it against a sandbox tree. Returns the MISSING_MODALS value."""
        start = WORKFLOW.index('# Extract modal/drill-down file names from INVENTORY.md')
        end = WORKFLOW.index('if [ -n "$MISSING_MODALS" ]', start)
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

    def test_listed_modal_missing_from_src_is_flagged(self):
        # The arm the broken alternation left dead: a modal listed in
        # INVENTORY.md with no file under web/src must be reported.
        out = self.scan_modals({
            'INVENTORY.md': '| ReservationFormModal | web/src/components/ReservationFormModal.tsx | `reservation_form` |\n',
        })
        self.assertIn('ReservationFormModal.tsx', out)

    def test_listed_modal_present_in_src_is_not_flagged(self):
        out = self.scan_modals({
            'INVENTORY.md': '| ReservationFormModal | web/src/components/ReservationFormModal.tsx | `reservation_form` |\n',
            'web/src/components/ReservationFormModal.tsx': 'export default function ReservationFormModal() { return null }\n',
        })
        self.assertEqual('', out)

    def test_dialog_and_drilldown_suffixes_are_extracted(self):
        # All three alternation arms must work, not just the first.
        out = self.scan_modals({
            'INVENTORY.md': (
                '| FooDialog | web/src/components/FooDialog.tsx | `foo` |\n'
                '| BarDrillDown | web/src/components/BarDrillDown.tsx | `bar` |\n'
            ),
        })
        self.assertIn('FooDialog.tsx', out)
        self.assertIn('BarDrillDown.tsx', out)

    def test_digit_named_modal_is_extracted_whole(self):
        # The #26422 digit-class defect in this family's copy of the
        # name class: NightlyE2EModal.tsx must be matched whole.
        out = self.scan_modals({
            'INVENTORY.md': '| NightlyE2EModal | web/src/components/NightlyE2EModal.tsx | `nightly_e2e` |\n',
        })
        self.assertIn('NightlyE2EModal.tsx', out)
        self.assertNotIn('EModal.tsx', out)


if __name__ == '__main__':
    unittest.main()
