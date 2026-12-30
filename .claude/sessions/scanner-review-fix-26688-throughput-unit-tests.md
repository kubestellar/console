# Session: scanner/review-fix-26688 (throughput-unit test repair, 2026-12-29)

Review-fix pass on PR #26688 (`fix(llmd): label PDDisaggregation throughput as tokens/s, not rps`, head 963eeef6, branch `scanner/fix-26682`).

- Finding: both tests in `web/src/components/cards/llmd/__tests__/PDDisaggregation.throughput-unit.test.tsx` failed on the PR head (Coverage Report run 52611121983, retried x2). No gating check runs the llmd directory, so the red would land post-merge on main's hourly Coverage Suite — same failure shape as the flaky-coverage triages in ops notes.
- Root causes (three, verified by a debug render dump):
  1. Test 1: `screen.getByText('180')` can never match — `ServerCard`'s throughput tile renders `{server.throughput} {t('llmd.tokensPerSecond').toLowerCase()}` as separate JSX children, and RTL's default text matcher only matches a single normalized text node.
  2. Test 2: `el.className.includes('grid-cols-5')` threw `TypeError: el.className.includes is not a function` — `getByText` walks SVG elements, where `className` is an `SVGAnimatedString`.
  3. Test 2 (latent, surfaced after 2): the `CardDataContext` mock returned `shouldUseDemoData: null` (falsy), so `PDDisaggregation` rendered the "select a stack" empty state and the `grid-cols-5` summary grid under test never mounted.
- Fix (test-only, no production code touched): function matcher asserting the `font-mono` div's full `textContent === '180 tokens/s'`; `getAttribute('class')` instead of the `className` property; `shouldUseDemoData: true` in the mock to force the demo disaggregation view the test's own comment already claimed.
- Validation: both tests green locally and under `CI=true` (forks pool); mutation checks confirm each test catches its regression (tile label reverted to `t('llmd.rps')` fails test 1, summary-grid labels reverted to `rps` fail test 2); full llmd `__tests__` directory 159/159 green; eslint and `tsc --noEmit` clean for the file.
- Commit 4b3a155 on `scanner/fix-26682`, trailers `Hive-Fix-Attempt: 1/6` + `Signed-off-by`.
- Note: the `PDDisaggregation.test.tsx` sibling smoke test keeps `shouldUseDemoData: null` — it only asserts the render does not crash, and the empty-state path is the one it exercises, so it is intentionally untouched.
