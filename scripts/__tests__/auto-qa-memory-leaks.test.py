#!/usr/bin/env python3
"""Regression tests for the Auto-QA memory-leaks scanner (no YAML dependency).

Run: python3 scripts/__tests__/auto-qa-memory-leaks.test.py

Every finding run 49081381895 filed for this focus day (#25800) was a
heuristic false positive on current main: the timer half flagged three test
files whose timer references are comment mentions of the API under test,
vitest's own timer-API calls (vi.useFakeTimers/vi.clearAllTimers, the test
cleanup itself), or an awaited one-shot sleep. Test files are not runtime
components, and the components under test all clean their timers up in
effect returns. The listener half also read grep -c counts through the
`|| echo "0"` idiom that appends a second line and breaks `[ -gt ]` on a
zero-match file (#25692 shape). These tests pin the corrected behaviour.
"""
from pathlib import Path
import os
import subprocess
import tempfile
import textwrap
import unittest

WORKFLOW = (Path(__file__).resolve().parents[2] / '.github/workflows/auto-qa.yml').read_text()


class MemoryLeaksScannerTests(unittest.TestCase):
    def scan_timers(self, tree):
        start = WORKFLOW.index('          # Find useEffect with setInterval/setTimeout but no cleanup.')
        end = WORKFLOW.index('          # Find addEventListener without removeEventListener.', start)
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

    def scan_listeners(self, tree):
        start = WORKFLOW.index('          # Find addEventListener without removeEventListener.')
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

    def test_comment_mention_of_timer_api_is_not_a_leak(self):
        # useVersionCheck.provider.test.tsx matched on its own comment
        # ('Capture the hook's internal setInterval so afterEach can clear it')
        # while the suite itself guards with vi.clearAllTimers()/useRealTimers.
        out = self.scan_timers({
            'src/hooks/__tests__/useVersionCheck.provider.test.tsx': (
                'beforeEach(() => {\n'
                '  // Capture the hook\'s internal setInterval so afterEach can clear it.\n'
                '  vi.useFakeTimers({ shouldAdvanceTime: true })\n'
                '})\n'
                'afterEach(() => {\n'
                '  vi.clearAllTimers()\n'
                '  vi.useRealTimers()\n'
                '})\n'
            ),
        })
        self.assertEqual('', out)

    def test_vitest_timer_api_calls_are_not_a_leak(self):
        # AISuggestionsSection.test.tsx matched on 'setTimeout' inside its
        # RETRY_DELAY_MS mock comment; vitest timer calls are the cleanup.
        out = self.scan_timers({
            'src/components/dashboard/customizer/sections/__tests__/AISuggestionsSection.test.tsx': (
                '// Mock RETRY_DELAY_MS to 0 so setTimeout resolves near-instantly\n'
                'vi.mock(\'../../lib/constants/network\', async (importOriginal) => {\n'
                '  return { ...(await importOriginal()), RETRY_DELAY_MS: 0 }\n'
                '})\n'
                'afterEach(() => { vi.clearAllTimers(); vi.useRealTimers() })\n'
            ),
        })
        self.assertEqual('', out)

    def test_awaited_one_shot_sleep_is_not_a_leak(self):
        # WeatherSearch.test.tsx matched on an awaited one-shot
        # setTimeout(resolve, 400) inside the test body, which dies with the
        # test worker and can never outlive a component.
        out = self.scan_timers({
            'src/components/cards/weather/WeatherSearch.test.tsx': (
                'it(\'does not call the geocoding API in demo mode\', async () => {\n'
                '  await new Promise(resolve => setTimeout(resolve, 400))\n'
                '  expect(fetchMock).not.toHaveBeenCalled()\n'
                '})\n'
            ),
        })
        self.assertEqual('', out)

    def test_real_timer_gap_is_still_reported(self):
        # A runtime component that sets a timer and returns no cleanup is the
        # real leak class the scan exists for; it must still be filed.
        out = self.scan_timers({
            'src/components/PollingPanel.tsx': (
                'useEffect(() => {\n'
                '  setInterval(() => { void refresh() }, 30_000)\n'
                '}, [refresh])\n'
            ),
        })
        self.assertIn('PollingPanel.tsx', out)

    def test_cleaned_up_timer_is_not_reported(self):
        out = self.scan_timers({
            'src/components/PollingPanel.tsx': (
                'useEffect(() => {\n'
                '  const id = setInterval(() => { void refresh() }, 30_000)\n'
                '  return () => clearInterval(id)\n'
                '}, [refresh])\n'
            ),
        })
        self.assertEqual('', out)

    def test_listener_count_zero_match_does_not_break_the_loop(self):
        # A file with no addEventListener at all makes bare `grep -c` exit 1
        # and `|| echo "0"` append a second line (#25692); the loop must
        # skip it, not error out of the scan.
        out = self.scan_listeners({
            'src/components/PlainPanel.tsx': (
                'const PlainPanel = () => <div>plain</div>\n'
                'export default PlainPanel\n'
            ),
        })
        self.assertEqual('', out)

    def test_listener_gap_is_still_reported(self):
        out = self.scan_listeners({
            'src/components/ResizePanel.tsx': (
                'useEffect(() => {\n'
                '  window.addEventListener(\'resize\', handleResize)\n'
                '  window.addEventListener(\'scroll\', handleScroll)\n'
                '}, [])\n'
            ),
        })
        self.assertIn('ResizePanel.tsx', out)

    def test_listener_mock_in_test_file_is_not_a_leak(self):
        # A test file's matchMedia/jsdom listener wiring is harness setup,
        # not a component leak (#25800).
        out = self.scan_listeners({
            'src/components/__tests__/ResizePanel.test.tsx': (
                'window.addEventListener = vi.fn()\n'
            ),
        })
        self.assertEqual('', out)


if __name__ == '__main__':
    unittest.main()
