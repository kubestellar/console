#!/usr/bin/env python3
"""Regression tests for the Auto-QA magic-numbers scanner (no YAML dependency).

Run: python3 scripts/__tests__/auto-qa-magic-numbers.test.py

Every finding run 48791370843 filed for this focus day (#25714) was a
heuristic false positive on current main: named-constant declarations matched
by the '[><=]\\s*[0-9]{2,}' pattern (the very fix the finding proposes),
test/mock files, issue numbers in comments on timer lines, and display-cap
patterns outside the repo's written no-magic-numbers gate. These tests pin
the corrected behaviour.
"""
from pathlib import Path
import os
import subprocess
import tempfile
import textwrap
import unittest

WORKFLOW = (Path(__file__).resolve().parents[2] / '.github/workflows/auto-qa.yml').read_text()


class MagicNumbersScannerTests(unittest.TestCase):
    def scan_thresholds(self, tree):
        start = WORKFLOW.index('          # Find numeric comparisons that look like thresholds.')
        end = WORKFLOW.index('          if [ -n "$THRESHOLDS" ]', start)
        script = textwrap.dedent(WORKFLOW[start:end])
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for rel, content in tree.items():
                path = root / rel
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(content)
            result = subprocess.run(
                ['bash', '-eo', 'pipefail', '-c', script + '\nprintf "%s" "$THRESHOLDS"'],
                cwd=root, env={**os.environ, 'LC_ALL': 'C'}, capture_output=True, text=True,
                check=True,
            )
        return result.stdout.strip()

    def scan_timers(self, tree):
        start = WORKFLOW.index('          # Find setTimeout/setInterval with magic numbers.')
        end = WORKFLOW.index('          if [ -n "$TIMERS" ]', start)
        script = textwrap.dedent(WORKFLOW[start:end])
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for rel, content in tree.items():
                path = root / rel
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(content)
            result = subprocess.run(
                ['bash', '-eo', 'pipefail', '-c', script + '\nprintf "%s" "$TIMERS"'],
                cwd=root, env={**os.environ, 'LC_ALL': 'C'}, capture_output=True, text=True,
                check=True,
            )
        return result.stdout.strip()

    def test_named_constant_declaration_is_not_a_threshold(self):
        # main.tsx: const STALE_CHECK_INTERVAL_MS = 120_000 — the old pattern
        # matched the '=' and filed the fix as a finding.
        out = self.scan_thresholds({
            'src/main.tsx': 'const STALE_CHECK_INTERVAL_MS = 120_000\n',
            'src/components/Foo.tsx': (
                'export const GLOBE_HEIGHT_SEGMENTS = 48\n'
                'const AI_DIAGNOSIS_SAFETY_TIMEOUT_MS = 60_000\n'
            ),
        })
        self.assertEqual('', out)

    def test_test_and_mock_files_are_excluded_thresholds(self):
        out = self.scan_thresholds({
            'src/components/Foo.tsx': 'x\n',
            'src/__tests__/mockApiFallback.spec.ts': 'const OK_STATUS = 200\n',
            'src/mocks/handlers.fixtures.ts': 'export const DEMO_30_SEC_MS = 30_000\n',
        })
        self.assertEqual('', out)

    def test_percent_and_default_props_are_not_thresholds(self):
        # Outside the repo gate's .length/.size threshold definition.
        out = self.scan_thresholds({
            'src/components/GPUOverview.tsx': (
                "gpuUtilization > 80 ? 'text-red-500' : gpuUtilization > 50 ? 'text-yellow-500' : 'text-green-400'\n"
            ),
            'src/components/charts/Gauge.tsx': 'max = 100,\n',
        })
        self.assertEqual('', out)

    def test_cards_dir_is_left_to_the_gate(self):
        # web/src/test/no-magic-numbers.test.ts ratchets the cards dir;
        # this check must not duplicate it.
        out = self.scan_thresholds({
            'src/components/cards/SomeCard.tsx': 'items.length > 12 ? a : b\n',
        })
        self.assertEqual('', out)

    def test_real_length_threshold_is_still_reported(self):
        out = self.scan_thresholds({
            'src/components/Foo.tsx': 'if (items.length > 42) return null\n',
        })
        self.assertIn('Foo.tsx', out)

    def test_issue_numbers_in_comments_are_not_timer_values(self):
        out = self.scan_timers({
            'src/hooks/useSelfUpgrade.ts': (
                '// prevent unhandled promise rejections from setInterval (#7788)\n'
                'const id = setInterval(tick, POLL_INTERVAL_MS)\n'
            ),
            'src/components/cards/useKubeKongGame.ts': (
                '// Game loop — also halts on pause (issue #8944) so the setInterval\n'
                'const id = setInterval(loop, GAME_TICK_MS)\n'
            ),
        })
        self.assertEqual('', out)

    def test_test_file_timer_mocks_are_excluded(self):
        out = self.scan_timers({
            'src/hooks/Foo.ts': 'x\n',
            'src/hooks/__tests__/shared.test.ts': 'const t = setTimeout(() => {}, 9999)\n',
        })
        self.assertEqual('', out)

    def test_real_timer_literal_is_still_reported(self):
        out = self.scan_timers({
            'src/components/Foo.tsx': 'const id = setTimeout(save, 5000)\n',
        })
        self.assertIn('5000', out)


if __name__ == '__main__':
    unittest.main()
