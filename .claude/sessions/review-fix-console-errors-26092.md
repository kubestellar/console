# Session: review-fix of scanner-2/fix-26092 (PR #26100, 2026-12-18)

Follow-up commit on PR #26100 (issue #26092) fixing four review findings in
`scripts/__tests__/auto-qa-console-errors.test.py`. All four were defects in
the test file the PR added, not in the workflow detectors themselves.

- Finding 1 (correctness/high): the three new test classes sat after the
  `if __name__ == '__main__': unittest.main()` guard, and CI runs the file
  directly (`python3 scripts/__tests__/auto-qa-console-errors.test.py`,
  pre-merge-gate.yml:210), so `unittest.main()` SystemExited before the
  classes were defined — CI ran 16 of 26 tests and every new one was dead
  code. Fixed by removing the mid-file guard and adding one at the true end
  of the file, after `QuotedLocaleKeyTests`.
- Finding 2 (correctness/medium): `OnErrorWindowTests.scan` sliced the
  workflow to the `CONSOLE_ERROR_ONLY=""` init line, which precedes the
  `while` loop that populates the variable — the printf always emitted '',
  making `test_onerror_callback_is_a_handler` vacuous (passed for any input)
  and `test_console_only_is_still_reported` impossible. Fixed by ending the
  slice at the `CONSOLE_ERROR_ONLY=$(echo` normalization line (the same
  marker `ConsoleErrorScannerTests.scan` uses), so the whole while loop runs.
- Finding 3 (correctness/medium): `test_fetch_loop_excludes_mocks_and_tests`
  asserted the fetch-loop output was empty while its third fixture
  (`src/components/Real.tsx`, a bare `await fetch(url)` with no handling
  anywhere) is exactly what the loop lists — the arm failed whenever it
  actually ran. Fixed by asserting the two exclusions hold
  (`handlers.integrations.ts`, `stellar.test.ts` absent) and `Real.tsx`
  stays reported.
- Finding 4 (intent-alignment/medium): the PR body's regression-test claim
  ("the real-gap arms still report") was not delivered as wired, for the
  finding-1 mechanism. Fixed by finding 1.

Verification: direct invocation now runs 26 tests, all green. Against the
pre-PR workflow (31e234d26a) the seven fix-specific arms fail while the
three "still reported" arms pass — the arms genuinely guard the detector
fixes. No changelog fragment needed: `scripts/__tests__/` is an exempt path.
