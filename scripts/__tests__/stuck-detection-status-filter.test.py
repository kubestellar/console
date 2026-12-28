#!/usr/bin/env python3
"""Regression test: stuck-detection.yml must filter runs server-side.

The patrol lists workflow runs. Without ?status=in_progress the endpoint
returns the newest 30 runs (all completed for a stuck repo), so a stuck
in_progress run is never inspected. The status filter must be in the API URL.
"""
import re
import sys
import unittest
from pathlib import Path

WORKFLOW = Path(__file__).resolve().parents[2] / ".github" / "workflows" / "stuck-detection.yml"


class StuckDetectionStatusFilterTest(unittest.TestCase):
    def test_runs_query_filters_in_progress_server_side(self):
        text = WORKFLOW.read_text(encoding="utf-8")
        urls = re.findall(r'"repos/\$\{\{ github\.repository \}\}/actions/runs[^"]*"', text)
        self.assertTrue(urls, "no actions/runs query found in stuck-detection.yml")
        self.assertTrue(
            any(re.search(r"[?&]status=in_progress\b", u) for u in urls),
            "stuck-detection query must filter server-side with status=in_progress; got URLs: " + ", ".join(urls),
        )


if __name__ == "__main__":
    sys.exit(0 if unittest.main(exit=False).result.wasSuccessful() else 1)
