#!/usr/bin/env python3
"""Regression test: stuck-detection.yml must filter runs server-side.

The patrol lists workflow runs. Without ?status=in_progress the endpoint
returns the newest 30 runs (all completed for a stuck repo), so a stuck
in_progress run is never inspected. The status filter must be in the API URL.

The alarm half: a detected stuck run must exit 1, not just warn. A `::warning`
annotation is not a durable signal (no issue, no red run); the
workflow-failure-issue.yml catch-all files a tracker only on a red conclusion.

The self-heal half (issue #26752): an in_progress run whose jobs have all
completed while the run record never concluded (the Label Helper zombie
30165202220) can never conclude on its own, so the patrol would exit 1 on it
every hour forever. The workflow must cancel that class itself, under the
#25788-style all-jobs-completed guard (a run with any job not completed is a
genuinely running run and must never be cancelled), with actions:write on the
job, and the post-sweep re-measure - not the cancel outcome - must decide the
exit.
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
        # The warning branch body: from the alarm branch's own ::warning
        # annotation (the "Found ... stuck workflow run(s)" one, not the
        # self-heal sweep's per-run warnings) to the else.
        branch = re.search(
            r"::warning::Found \$\{STUCK_COUNT\}[^\n]*\n(.*?)(?=\n[ ]*else\b)", text, re.DOTALL
        )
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

    def test_self_heal_cancels_only_all_jobs_completed_zombies(self):
        text = WORKFLOW.read_text(encoding="utf-8")
        self.assertIn(
            "-X POST",
            text,
            "the self-heal half (issue #26752) must cancel in_progress zombies "
            "whose jobs have all completed; without the cancel POST the Label "
            "Helper zombie class keeps every hourly patrol red forever",
        )
        # The #25788-style class guard: a job still not completed must skip the
        # cancel, not take it.
        guard = re.search(
            r'INCOMPLETE_JOBS=.*?\n\s*if \[ "\$\{INCOMPLETE_JOBS:-1\}" -ne 0 \]; then(.*?)fi',
            text,
            re.DOTALL,
        )
        self.assertIsNotNone(
            guard,
            "the self-heal sweep must measure each run's incomplete-jobs count "
            "before cancelling; a run with any job not completed is a genuinely "
            "running run, not a zombie (#26752, the #25788 guard shape)",
        )
        self.assertIn(
            "continue",
            guard.group(1),
            "a run with incomplete jobs must be skipped (continue), never cancelled",
        )
        self.assertNotIn(
            "cancel",
            guard.group(1).replace("cancelled", "").replace("cancelling", ""),
            "the incomplete-jobs branch must not reach a cancel call",
        )

    def test_self_heal_requires_actions_write(self):
        text = WORKFLOW.read_text(encoding="utf-8")
        perms = re.search(r"jobs:\s*\n\s*detect-stuck:\s*\n(.*?)(?=\n\s*runs-on:)", text, re.DOTALL)
        self.assertIsNotNone(perms, "no detect-stuck job header found in stuck-detection.yml")
        self.assertIn(
            "actions: write",
            perms.group(1),
            "the self-heal cancel (issue #26752) needs actions:write on the job; "
            "without it every cancel POST 403s and the zombie never clears",
        )

    def test_exit_decision_comes_from_the_re_measure_not_the_cancel(self):
        text = WORKFLOW.read_text(encoding="utf-8")
        # The second (post-sweep) STUCK_COUNT assignment must appear before the
        # alarm branch, so an accepted-but-asynchronous cancel or a refused one
        # still alarms when the run remains in_progress (the #25756 shape).
        assignments = [m.start() for m in re.finditer(r"STUCK_COUNT=\$\(echo \"\$STUCK_RUNS\" \| jq 'length'\)", text)]
        self.assertEqual(
            len(assignments),
            2,
            "the self-heal sweep must re-measure after cancelling (two STUCK_COUNT "
            "assignments: pre-sweep and post-sweep); got %d" % len(assignments),
        )
        alarm = text.find('if [ "$STUCK_COUNT" -gt 0 ]; then')
        self.assertLess(
            assignments[1],
            alarm,
            "the alarm branch must read the post-sweep re-measure, not the "
            "pre-sweep count, so an accepted cancel that has not landed yet "
            "still alarms rather than reading clean",
        )


if __name__ == "__main__":
    sys.exit(0 if unittest.main(exit=False).result.wasSuccessful() else 1)
