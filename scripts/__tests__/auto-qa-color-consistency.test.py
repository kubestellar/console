#!/usr/bin/env python3
"""Regression tests for the Auto-QA color-consistency scanner (no YAML dependency).

Run: python3 scripts/__tests__/auto-qa-color-consistency.test.py

Every finding run 48791370843 filed for the wrong-success/wrong-error checks
(#25715) was a heuristic false positive on current main: ternaries and state
mappings legitimately put the success color and the failure color on one line
(healthy ? 'bg-green-400' : 'bg-red-400'), and negation guards apply red only
when NOT healthy. These tests pin the corrected behaviour.
"""
from pathlib import Path
import os
import subprocess
import tempfile
import textwrap
import unittest

WORKFLOW = (Path(__file__).resolve().parents[2] / '.github/workflows/auto-qa.yml').read_text()


class ColorConsistencyScannerTests(unittest.TestCase):
    def scan(self, tree):
        start = WORKFLOW.index('          # Find inconsistent status colors')
        end = WORKFLOW.index('          # Find inconsistent color shades for similar purposes', start)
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

    def test_ternary_success_error_pair_is_not_a_finding(self):
        # The flagged PodDrillDown/ClusterFocus shape: healthy ? green : red.
        out = self.scan({
            'src/components/ClusterFocus.tsx': (
                '<div className={`w-2 h-2 rounded-full ${cluster?.healthy ? '
                "'bg-green-400' : 'bg-red-400'}}`} />\n"
            ),
        })
        self.assertNotIn('non-green', out)

    def test_object_literal_status_map_is_not_a_finding(self):
        # CardFactoryTemplates badgeColors { healthy: green, error: red }.
        out = self.scan({
            'src/components/CardFactoryTemplates.tsx': (
                "badgeColors: { healthy: 'bg-green-500/10 text-status-success', "
                "error: 'bg-red-500/10 text-status-error' }\n"
            ),
        })
        self.assertNotIn('non-green', out)

    def test_negated_healthy_red_is_not_a_finding(self):
        # CoreDNSStatus: !cluster.healthy && 'hover:bg-red-500/15'.
        out = self.scan({
            'src/components/CoreDNSStatus.tsx': (
                "cluster.healthy ? 'bg-secondary/30' : clusterColors.bg,\n"
                "!cluster.healthy && 'border hover:bg-red-500/15',\n"
            ),
        })
        self.assertNotIn('non-green', out)

    def test_unhealthy_key_with_red_is_not_a_finding(self):
        # ProactiveGPUNodeHealthMonitor: unhealthy: { bg: 'bg-red-500/10' }.
        out = self.scan({
            'src/components/ProactiveGPUNodeHealthMonitor.tsx': (
                "unhealthy: { icon: XCircle, bg: 'bg-red-500/10', text: 'text-red-400' }\n"
            ),
        })
        self.assertNotIn('non-green', out)

    def test_error_ternary_green_branch_is_not_a_finding(self):
        # NamespaceTreeNode: status === 'Running' ? green : red — the error
        # half flagged this because green sits on the error-word line.
        out = self.scan({
            'src/components/NamespaceTreeNode.tsx': (
                "pod.status === 'Running' ? 'text-status-success' : 'text-status-error'\n"
            ),
        })
        self.assertNotIn('non-red', out)

    def test_real_success_uses_red_is_still_reported(self):
        out = self.scan({
            'src/components/Bad.tsx': (
                "const successBadge = 'bg-red-500/20 text-red-400'\n"
            ),
        })
        self.assertIn('non-green', out)

    def test_real_error_uses_green_is_still_reported(self):
        out = self.scan({
            'src/components/Bad.tsx': (
                "const errorBadge = 'bg-green-500/20 text-green-400'\n"
            ),
        })
        self.assertIn('non-red', out)


if __name__ == '__main__':
    unittest.main()
