# Session: ops/federation-sort-flake-25467 (main-broken #25467, 2026-12-07)

Triage of `Main branch broken: Go Tests` (#25467, run 47847548553, commit 6c57a07 from dependabot PR #25449).

- Verdict: flaky coverage, not a real regression. PR #25449's own go-test run (47842021387) measured `pkg/agent/federation` at 100.0% on the same code; the main run measured 96.0% against the 99.5 floor.
- Root cause: the only coverable statement outside the always-covered set is the swap inside `sortProviders` (registry.go:72.59). It only executes when `All()`'s map iteration returns a non-lexicographic order; the only 2-provider tests (RegisterAndGet, OneProviderErrorDoesNotPoisonOthers) each flip a coin per run. Failed run artifact 16071159237 shows exec=0 on the swap block; five earlier successful runs show exec=1 or 2.
- Fix: `TestSortProviders_SortsOutOfOrderSlice` in registry_additional_test.go feeds sortProviders a deliberately unsorted 4-element slice (5 swaps by simulation), pinning the ordering contract and the swap coverage deterministically. No production code touched; floor unchanged (no ratchet weakening).
- Validation: gofmt clean, `go build ./pkg/agent/federation/` OK, identifier uniqueness checked; `go test`/`go vet` are blocked in-pod by policy, CI on the PR is the run of record.
- Note: main had no .go changes after 6c57a07, so no new go-test run would fire on its own; this PR's merge both fixes and re-exercises the gate.
