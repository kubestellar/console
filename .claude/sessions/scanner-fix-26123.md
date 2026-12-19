# scanner session: fix-26123 (event-caller watch table widening)

2026-12-19, scanner lane, branch scanner/fix-26123 -> PR #26131.

- Widened EVENT_CALLER_WATCH_TABLE 5 -> 7 members (greetings.yml, ai-fix.yml) in scripts/lib/startup-failure-patrol.mjs; the console port of merged siblings kubestellar-mcp#1716 / console-marketplace#1440.
- Drift suite exclusion narrowed to prt-only + on:-block-scoped trigger reading (on_block/on_keys/has_class_trigger/prt_only_events helpers). The old file-wide grep matched copilot-automation.yml's permissions `issues: write` line - same latent bug docs#8094's review found in its port; fixed up front here so the jq-validity fixture (Greetings id 2 now expected) did not go red.
- Live verification: NOW=2026-07-02T12:00Z EVENT_CALLER_WINDOW_HOURS=96 reads run_count=83 detected (36 issues-event + 47 prt Greetings runs) vs 0 clean on the old table; current window clean.
- Red-first both directions on the drift suite (4 failures table-reverted, 2 failures suite-reverted).
- The workflow-file half (startup-failure-patrol.yml step comment + alarm body member list) landed in the same PR - this lane's token tier carries the Workflows permission.
