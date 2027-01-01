#!/usr/bin/env python3
"""Regression test: nightly-dast.yml's Nuclei step must speak the v3 action's input surface.

The nuclei-action was pinned to v3 on 2026-04-13 (#7622) while the step kept
passing the v2-era named inputs (target/templates/severity/output/json). The
v3 action.yaml accepts only [version, install-only, args, config,
config-path, cache, token], so every input was silently ignored: the binary
ran with no arguments (an 89ms "scan" of 12024 templates, run 52699693371),
no report file existed, and every nightly run since reported 0 findings
green (issue #26745). The #23085 guard could not see it - the action exits
0, so scan_outcome reads success - which is why the guards below exist too.
"""
import re
import sys
import unittest
from pathlib import Path

WORKFLOW = Path(__file__).resolve().parents[2] / ".github" / "workflows" / "nightly-dast.yml"

# The input names the v3 action accepts; the workflow's with: block must
# not name anything outside this set (an unknown name is silently ignored
# by actions/runner, which is exactly the no-op mechanism).
V3_INPUTS = {"version", "install-only", "args", "config", "config-path", "cache", "token"}

# The v2-era named inputs the workflow passed before #26745; each of these
# on a v3 pin is the ignored-inputs signature.
V2_INPUTS = {"target", "templates", "severity", "output", "json"}


def nuclei_step(text):
    """The `Run Nuclei Scan` step block, from its name line to the next step."""
    m = re.search(r"- name: Run Nuclei Scan\n(.*?)(?=\n {6}- name: )", text, re.DOTALL)
    if m is None:
        raise AssertionError("no 'Run Nuclei Scan' step found in nightly-dast.yml")
    return m.group(1)


class NightlyDastNucleiV3ArgsTest(unittest.TestCase):
    def setUp(self):
        self.text = WORKFLOW.read_text(encoding="utf-8")

    def test_step_exists(self):
        self.assertIn("- name: Run Nuclei Scan", self.text)

    def test_with_block_names_only_v3_inputs(self):
        step = nuclei_step(self.text)
        m = re.search(r"with:\n((?:\s{10}.*\n)+)", step)
        self.assertIsNotNone(m, "the nuclei step must carry a with: block")
        names = set()
        for line in m.group(1).splitlines():
            km = re.match(r"\s{10}([A-Za-z-]+):", line)
            if km:
                names.add(km.group(1))
        self.assertTrue(names, "the with: block parsed no input names")
        ignored = names - V3_INPUTS
        self.assertEqual(
            ignored,
            set(),
            "nightly-dast.yml's nuclei step passes input(s) the v3 action ignores "
            f"({sorted(ignored)}): the v3 surface is {sorted(V3_INPUTS)}; v2-era names "
            "silently no-op the scan (issue #26745)",
        )
        self.assertNotEqual(
            names & V2_INPUTS,
            names,
            "the v2-era named inputs must not return on a v3 pin",
        )

    def test_args_carry_target_templates_severity_and_report(self):
        step = nuclei_step(self.text)
        m = re.search(r"args:\s*>-?\n((?:\s+.+\n)+)", step)
        self.assertIsNotNone(m, "the nuclei step must pass its invocation through args:")
        args = m.group(1)
        self.assertIn("-u ${{ env.TARGET_URL }}", args, "args must scan TARGET_URL")
        self.assertRegex(
            args,
            r"-tags cves,vulnerabilities,misconfiguration,exposures",
            "args must select the template sets the v2 templates: input chose",
        )
        self.assertIn("-severity medium,high,critical", args, "args must keep the severity floor")
        # #26851: the v3 CLI has no -json flag (the v2-era `-json` became
        # `-jsonl`/`-j` at the v3 module rewrite; verified in cmd/nuclei/main.go
        # at v3.2.0 through v3.11.1). assertNotIn first so the substring match
        # below can never be satisfied by a stale `-json` token riding ahead
        # of `-jsonl` in the same args string (which the #26776 pin proved
        # red at run 53104348948 with `flag provided but not defined: -json`).
        self.assertNotIn("-json ", args + " ", "args must not carry the v2-era -json flag: no v3 release defines it")
        self.assertIn("-jsonl", args, "args must emit JSONL (the v3 name of the v2 -json flag)")
        self.assertIn("-o nuclei-results.json", args, "args must write the report the parse/upload steps read")

    def test_findings_issue_repro_command_uses_jsonl(self):
        # The auto-filed findings issue embeds a "Reproduce Locally" command in
        # its body; an operator copying it must hit the same v3 CLI the scan
        # used. The v2-era `-json` there fails with the identical
        # `flag provided but not defined: -json` this suite guards the scan
        # step against (the reviewer's leftover finding on PR #26856).
        m = re.search(
            r"`### Reproduce Locally`,\s*'```bash',\s*`nuclei -u \$\{process\.env\.TARGET_URL\}([^`]+)`",
            self.text,
        )
        self.assertIsNotNone(
            m,
            "the findings-issue body must carry the Reproduce Locally command",
        )
        self.assertNotIn(
            "-json ",
            m.group(1) + " ",
            "the embedded repro command must not carry the v2-era -json flag",
        )
        self.assertIn(
            "-jsonl",
            m.group(1),
            "the embedded repro command must emit JSONL like the scan step",
        )

    def test_parse_step_fails_on_missing_report_after_success(self):
        step_m = re.search(
            r"- name: Parse Nuclei Results\n(.*?)(?=\n {6}- name: )", self.text, re.DOTALL
        )
        self.assertIsNotNone(step_m, "no 'Parse Nuclei Results' step found")
        step = step_m.group(1)
        self.assertRegex(
            step,
            r"\[ ! -f nuclei-results\.json \].*steps\.nuclei-scan\.outcome.*= \"success\"",
            "the parse step must fail when the report is absent on a success outcome - a "
            "completed scan always writes its -o file, so its absence is the ignored-inputs "
            "signature (#26745, the no-op class the #23085 outcome guard cannot see)",
        )

    def test_zap_parse_step_fails_on_missing_report_after_success(self):
        step_m = re.search(
            r"- name: Parse ZAP Results\n(.*?)(?=\n {6}- name: )", self.text, re.DOTALL
        )
        self.assertIsNotNone(step_m, "no 'Parse ZAP Results' step found")
        step = step_m.group(1)
        self.assertRegex(
            step,
            r"\[ ! -f report_json\.json \].*steps\.zap-scan\.outcome.*= \"success\"",
            "the ZAP parse step must fail when report_json.json is absent on a success "
            "outcome - zap-baseline is invoked with -J report_json.json, so its absence "
            "is the same no-op scanner class (#26745)",
        )


if __name__ == "__main__":
    sys.exit(0 if unittest.main(exit=False).result.wasSuccessful() else 1)
