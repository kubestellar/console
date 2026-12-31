#!/usr/bin/env python3
"""Regression test: stuck-detection.yml must filter runs server-side.

The patrol lists workflow runs. Without ?status=in_progress the endpoint
returns the newest 30 runs (all completed for a stuck repo), so a stuck
in_progress run is never inspected. The status filter must be in the API URL.

The alarm half: a detected stuck run must exit 1, not just warn. A `::warning`
annotation is not a durable signal (no issue, no red run); the
workflow-failure-issue.yml catch-all files a tracker only on a red conclusion.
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

    def test_stuck_branch_fails_the_step(self):
        text = WORKFLOW.read_text(encoding="utf-8")
        # The warning branch body: from the ::warning annotation to the else.
        branch = re.search(r"::warning::[^\n]*\n(.*?)(?=\n[ ]*else\b)", text, re.DOTALL)
        self.assertIsNotNone(
            branch,
            "no warning branch found in stuck-detection.yml (the if STUCK_COUNT > 0 arm)",
        )
        self.assertIn(
            "exit 1",
            branch.group(1),
            "the stuck-detection warning branch must exit 1 so the "
            "workflow-failure-issue.yml catch-all files a tracker on the red run; "
            "a ::warning annotation alone leaves a true detection with no durable "
            "signal (#26612 alarm half, #26739)",
        )
        self.assertNotIn(
            "exit 0",
            branch.group(1),
            "the warning branch must not exit 0; a detected stuck run must conclude red",
        )

    def test_summary_step_survives_a_red_detect_step(self):
        text = WORKFLOW.read_text(encoding="utf-8")
        summary = re.search(r"- name: Summary\s*\n\s*if: always\(\)", text)
        self.assertIsNotNone(
            summary,
            "the Summary step must keep its if: always() so the report still lands "
            "when the detect step exits 1 on stuck runs",
        )


if __name__ == "__main__":
    sys.exit(0 if unittest.main(exit=False).result.wasSuccessful() else 1)
