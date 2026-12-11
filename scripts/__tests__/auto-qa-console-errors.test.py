#!/usr/bin/env python3
"""Regression tests for the actual Auto-QA shell scanners (no YAML dependency).

Run: python3 scripts/__tests__/auto-qa-console-errors.test.py
"""
import os
from pathlib import Path
import subprocess
import tempfile
import textwrap
import unittest

WORKFLOW = (Path(__file__).resolve().parents[2] / '.github/workflows/auto-qa.yml').read_text()


class ConsoleErrorScannerTests(unittest.TestCase):
    def scan(self, source, variable, filename='Fixture.tsx'):
        start = WORKFLOW.index(f'          {variable}=')
        end_marker = ('          CONSOLE_ERROR_ONLY=$(echo' if variable == 'HANDLER_PATTERN'
                      else '          if [ -n "$UNSAFE_ACCESS" ]')
        end = WORKFLOW.index(end_marker, start)
        script = textwrap.dedent(WORKFLOW[start:end])
        result_variable = 'CONSOLE_ERROR_ONLY' if variable == 'HANDLER_PATTERN' else variable
        with tempfile.TemporaryDirectory() as directory:
            src = Path(directory) / 'src'
            src.mkdir()
            (src / filename).write_text(source)
            result = subprocess.run(
                ['bash', '-eo', 'pipefail', '-c', script + f'\nprintf "%s" "${result_variable}"'],
                cwd=directory, env={**os.environ, 'LC_ALL': 'C'}, capture_output=True, text=True,
                check=True,
            )
        return result.stdout.strip()

    def test_visible_handlers_are_not_reported(self):
        for handler in ['setError(message)', 'setSubmitError(message)', 'showToast(message, "error")']:
            with self.subTest(handler=handler):
                self.assertEqual('', self.scan(f'console.error(err)\n{handler}\n', 'HANDLER_PATTERN'))

    def test_conditional_message_before_toast_is_not_reported(self):
        source = '''console.error('Failed to fetch access:', err)
setAccessEntries([])
const message = err instanceof Error && err.message?.includes('403')
  ? t('namespaces.adminAccessRequired')
  : t('namespaces.fetchAccessFailed')
showToast(message, 'error')
'''
        self.assertEqual('', self.scan(source, 'HANDLER_PATTERN'))

    def test_console_only_error_is_still_reported(self):
        self.assertIn('console.error(err)', self.scan('console.error(err)\n', 'HANDLER_PATTERN'))

    def test_spread_syntax_is_not_property_access(self):
        for source in ['[...prev, clusterName]', '{ ...MESSAGE_STYLE, alignItems: alignment }',
                       '[cluster.name, ...(cluster.aliases || [])]', '[...m.messages].reverse()']:
            with self.subTest(source=source):
                self.assertEqual('', self.scan(source, 'UNSAFE_ACCESS'))

    def test_deep_property_chain_is_still_reported(self):
        self.assertIn('data.status.capacity.storage', self.scan('data.status.capacity.storage', 'UNSAFE_ACCESS'))

    def test_test_files_are_excluded(self):
        for filename in ['Fixture.test.tsx', 'Fixture.spec.tsx']:
            with self.subTest(filename=filename):
                self.assertEqual('', self.scan('data.status.capacity.storage', 'UNSAFE_ACCESS', filename))




class GrepCountZeroBugTests(unittest.TestCase):
    """The `grep -c ... || echo "0"` pattern produced a two-line "0\\n0" value
    (grep prints its own 0 AND exits 1, so the fallback appends a second 0),
    and `[ "$HAS_CATCH" -eq 0 ]` then failed with "integer expression
    expected", silently dropping the file from the report (#25692). The
    loops now read counts through `$(( ... + 0 ))`."""

    WORKFLOW_LOOPS = WORKFLOW

    def run_async_loop(self, source, filename='Fixture.tsx'):
        start = self.WORKFLOW_LOOPS.index('          UNHANDLED_ASYNC=$(grep -rn')
        end = self.WORKFLOW_LOOPS.index('          if [ -n "$ASYNC_NO_ERROR" ]', start)
        script = textwrap.dedent(self.WORKFLOW_LOOPS[start:end])
        with tempfile.TemporaryDirectory() as directory:
            src = Path(directory) / 'src'
            src.mkdir()
            (src / filename).write_text(source)
            result = subprocess.run(
                ['bash', '-eo', 'pipefail', '-c', script + '\nprintf "%s" "$ASYNC_NO_ERROR"'],
                cwd=directory, env={**os.environ, 'LC_ALL': 'C'}, capture_output=True, text=True,
                check=True,
            )
        return result.stdout.strip()

    def test_zero_catch_file_is_reported_not_dropped(self):
        # A file whose only async function has no catch anywhere used to be
        # dropped by the double-zero bug; it must be reported.
        out = self.run_async_loop('const f = async () => {\n  await x()\n}\n')
        self.assertIn('Fixture.tsx', out)
        self.assertNotIn('integer expression expected', out)

    def test_file_with_catch_is_not_reported(self):
        # A file carrying a .catch handler is not reported; the async line
        # itself must not contain the words try/catch (the producer's own
        # exclusion) or it never enters the loop at all.
        out = self.run_async_loop(
            'const f = async () => {\n'
            '  await x()\n'
            '}\n'
            'g().catch((e) => console.warn(e))\n'
        )
        self.assertEqual('', out)


class RouteBoundaryChainTests(unittest.TestCase):
    """The ErrorBoundary check now walks the render chain: reaching a page
    (src/pages/), a card (src/components/cards/), or the router
    (src/routes/AppRoutes.tsx) counts as wrapped because every page route
    mounts inside SuspenseRoute -> PageErrorBoundary and every registered
    card renders inside DynamicCardErrorBoundary (#25692)."""

    def scan_boundary(self, tree):
        start = WORKFLOW.index('          BOUNDARY_PATTERN=')
        end = WORKFLOW.index('          if [ -n "$COMPLEX_NO_BOUNDARY" ]', start)
        script = textwrap.dedent(WORKFLOW[start:end])
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for rel, content in tree.items():
                path = root / rel
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(content)
            result = subprocess.run(
                ['bash', '-eo', 'pipefail', '-c', script + '\nprintf "%s" "$COMPLEX_NO_BOUNDARY"'],
                cwd=root, env={**os.environ, 'LC_ALL': 'C'}, capture_output=True, text=True,
                check=True,
            )
        return result.stdout.strip()

    def test_component_under_a_page_is_wrapped(self):
        out = self.scan_boundary({
            'src/components/teams/TeamList.tsx': '\n'.join(['x'] * 110) + '\n',
            'src/pages/TeamManagement.tsx': '<TeamList />\n',
        })
        self.assertEqual('', out)

    def test_component_under_a_card_is_wrapped(self):
        out = self.scan_boundary({
            'src/components/clusters/NodeDetailPanel.tsx': '\n'.join(['x'] * 110) + '\n',
            'src/components/cards/ClusterHealth.tsx': '<NodeDetailPanel />\n',
        })
        self.assertEqual('', out)

    def test_parts_file_exports_resolve_the_chain(self):
        # Clusters.parts.tsx exports ClustersBeforeCards; the chain must
        # resolve through the exported name, not the file basename.
        out = self.scan_boundary({
            'src/components/clusters/ClusterGroupsSection.tsx': '\n'.join(['x'] * 110) + '\n',
            'src/components/clusters/Clusters.parts.tsx': 'export function ClustersBeforeCards() {\n  return <ClusterGroupsSection />\n}\n',
            'src/components/clusters/Clusters.tsx': 'export function Clusters() {\n  return <ClustersBeforeCards />\n}\n',
            'src/routes/AppRoutes.tsx': '<Clusters />\n',
        })
        self.assertEqual('', out)

    def test_orphan_component_is_still_reported(self):
        out = self.scan_boundary({
            'src/components/orphan/OrphanPanel.tsx': '\n'.join(['x'] * 110) + '\n',
        })
        self.assertIn('OrphanPanel.tsx', out)

    def test_small_component_is_not_reported(self):
        out = self.scan_boundary({
            'src/components/orphan/Small.tsx': '\n'.join(['x'] * 50) + '\n',
        })
        self.assertEqual('', out)


class DeepAccessFalsePositiveTests(unittest.TestCase):
    """Template-literal locale keys and guarded `this.state.error.message`
    are not unsafe access (#25692)."""

    def scan_unsafe(self, source, filename='Fixture.tsx'):
        start = WORKFLOW.index('          UNSAFE_ACCESS=$(grep -rnE')
        end = WORKFLOW.index('          if [ -n "$UNSAFE_ACCESS" ]', start)
        script = textwrap.dedent(WORKFLOW[start:end])
        with tempfile.TemporaryDirectory() as directory:
            src = Path(directory) / 'src'
            src.mkdir()
            (src / filename).write_text(source)
            result = subprocess.run(
                ['bash', '-eo', 'pipefail', '-c', script + '\nprintf "%s" "$UNSAFE_ACCESS"'],
                cwd=directory, env={**os.environ, 'LC_ALL': 'C'}, capture_output=True, text=True,
                check=True,
            )
        return result.stdout.strip()

    def test_template_locale_keys_are_not_access(self):
        self.assertEqual('', self.scan_unsafe("title={t(`settings.notifications.signalTypes.${type}Description`)}\n"))

    def test_guarded_error_state_is_not_access(self):
        self.assertEqual('', self.scan_unsafe('{this.state.error.message}\n'))

    def test_real_deep_access_is_still_reported(self):
        self.assertIn('data.foo.bar.baz', self.scan_unsafe('const v = data.foo.bar.baz\n'))


if __name__ == '__main__':
    unittest.main()
