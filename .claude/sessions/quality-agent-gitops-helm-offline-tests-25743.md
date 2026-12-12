# Session: quality/agent-gitops-helm-offline-tests-25743 (2026-12-11)

Coverage-gap pass on kubestellar/console (repo selection: console least recently
covered by quality, last bead 2026-12-10; the other five repos all had fresher
quality beads on 2026-12-11/12).

- Finding: four kc-agent mutating handlers at 0-6.8% function coverage
  (handleDetectDrift 6.8%, handleGitopsSync 0%, handleHelmRollback 0%,
  handleHelmUninstall 0%, go-test run 48789764750 on main head bdc52b7,
  artifact go-coverage-48789764750-1). Every test that reaches them is gated
  behind KC_INTEGRATION_TESTS, which no CI workflow sets; the guards date from
  #18379 (option 2 of #18368). No e2e suite reaches the kc-agent HTTP surface
  either, so neither unit nor e2e covers them: priority 1 gap. Filed #25743;
  claim refused (filed-for-help marker), so the PR is the start signal, same
  as the #25507 session.
- Technique: the handlers call exec.CommandContext directly, so the
  fakeExecCommand seam (providers_compat.go) never intercepts them - the
  skipped tests' mocks are dead code. Instead each test installs fake
  git/kubectl/helm shell scripts on a temp PATH (the TestServer_HandleVClusterCheck
  precedent, #22615) plus the existing gitopsLookupIPAddr stub to bypass DNS.
  That drives the full request path offline: clone, argv construction
  (including the "--" separator and -n/--context flag placement), exit-code
  interpretation (kubectl diff exit 1 = drift), and output parsing.
- Files: pkg/agent/server_gitops_offline_test.go (3 test funcs: offline
  happy/failure arms, clone-failure arm, security-boundary table) and
  pkg/agent/server_helm_offline_test.go (2 test funcs: offline arms for
  rollback/uninstall success+failure, security-boundary table). No production
  code touched; the genuine live-cluster arms stay gated.
- Validation: gofmt clean; both files type-checked by building a scratch
  module copy with the _test.go suffix stripped (go test/vet are blocked
  in-pod by policy; CI on the PR is the run of record). Shim scripts
  hand-executed to confirm argv recording, exit codes, and that the scripted
  kubectl diff output parses to ConfigMap/my-cm via the real parser logic.
  No changelog.d fragment: test-only PR, matching #23614/#23948/#25469.
- Note for reviewers: the sync-failure arm pins the backend-parity contract
  (200 with success=false, not 5xx) and the argv assertions pin the
  flag-injection invariants the G204 ledger documents at server_gitops.go:165/:293
  and server_helm.go:222/:295.
