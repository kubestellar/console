#!/usr/bin/env python3
"""Regression tests for the Auto-QA loading-states scanner (no YAML dependency).

Run: python3 scripts/__tests__/auto-qa-loading-states.test.py

Every finding run 48735917325 filed for this focus day (84 of them, #25689)
was a heuristic false positive on current main: test-file mocks, refetch()
callbacks matched as fetches, Loader2/animate-spin loading UIs and the
useCardLoadingState wiring missing from the word lists, and isFailed error
states missing from the error list. These tests pin the corrected behaviour.
"""
from pathlib import Path
import os
import subprocess
import tempfile
import textwrap
import unittest

WORKFLOW = (Path(__file__).resolve().parents[2] / '.github/workflows/auto-qa.yml').read_text()


class LoadingStatesScannerTests(unittest.TestCase):
    def scan(self, tree):
        start = WORKFLOW.index('          # Find fetch/useEffect with data fetching but no loading state.')
        end = WORKFLOW.index('          if [ -n "$ISSUES" ]', start)
        script = textwrap.dedent(WORKFLOW[start:end])
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for rel, content in tree.items():
                path = root / rel
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(content)
            result = subprocess.run(
                ['bash', '-eo', 'pipefail', '-c', script + '\nprintf "%s" "$ISSUES"'],
                cwd=root, env={**os.environ, 'LC_ALL': 'C'}, capture_output=True, text=True,
                check=True,
            )
        return result.stdout.strip()

    def test_test_files_are_excluded(self):
        out = self.scan({
            'src/components/Foo.tsx': 'x\n',
            'src/components/Foo.test.tsx': 'const mock = vi.fn(() => fetch("/api"))\n',
        })
        self.assertEqual('', out)

    def test_refetch_callback_is_not_a_fetch(self):
        # A refresh callback handed down by the data hook: the bare `fetch`
        # substring in `refetch(` must not count as this file fetching data.
        out = self.scan({
            'src/components/GPUInventoryHistory.tsx': (
                'const { gpuNodes, isLoading, isRefreshing, refetch } = state\n'
                '<Button onClick={() => refetch()} />\n'
            ),
        })
        self.assertEqual('', out)

    def test_loader_icon_counts_as_loading_ui(self):
        out = self.scan({
            'src/components/WeatherSearch.tsx': (
                'const response = await fetch(url)\n'
                'trailingIcon={isSearching ? <Loader2 className="w-4 h-4 animate-spin" /> : undefined}\n'
                '} catch (error) { showToast(message, "error") }\n'
            ),
        })
        self.assertEqual('', out)

    def test_card_loading_state_wiring_counts(self):
        # CLAUDE.md card rules: every card goes through useCardLoadingState.
        out = self.scan({
            'src/components/SomeCard.tsx': (
                'useEffect(() => { fetch(url) }, [])\n'
                'const { showSkeleton, showEmptyState } = useCardLoadingState({ isFailed })\n'
            ),
        })
        self.assertEqual('', out)

    def test_is_failed_counts_as_error_state(self):
        out = self.scan({
            'src/components/ACMMFeedbackLoops.tsx': (
                'const { detectedIds, isLoading, isRefreshing, isFailed, consecutiveFailures } = scan\n'
                'useEffect(() => { fetch(url) }, [])\n'
            ),
        })
        self.assertEqual('', out)

    def test_real_gap_is_still_reported(self):
        out = self.scan({
            'src/components/Gap.tsx': (
                'useEffect(() => {\n'
                '  const data = await fetch(url)\n'
                '  setData(data)\n'
                '}, [])\n'
            ),
        })
        self.assertIn('Gap.tsx', out)
        self.assertIn('loading, error', out)


if __name__ == '__main__':
    unittest.main()
