# Session: quality/mcp-network-stats-tests-25507 (2026-12-08)

Coverage-gap pass on kubestellar/console (least-recently-covered repo selection:
console last visited 2026-12-07; homebrew-tap and console-marketplace were fresher).

- Finding: pkg/api/handlers/mcp at 67.4% (main go-test run 47999054339, HEAD 49bfeb1);
  GetPodNetworkStats covered only on demo fast path + nil-client 503;
  fetchPodInterfaceStats (kubelet stats/summary parse) had zero test references.
  E2e covers /multi-tenancy only as demo-mode route smoke, so neither unit nor e2e
  reaches the k8s source path (priority 1 gap).
- Filed #25507 with the coverage evidence and a concrete test plan; hive marked it
  filed-for-help (outside contributors) so the claim was refused - proceeded to PR
  directly per the open-PR start-signal rule.
- PR branch quality/mcp-network-stats-tests-25507: new
  pkg/api/handlers/mcp/network_stats_k8s_test.go (10 test funcs).
- Key technique: the fake clientset cannot serve CoreV1().RESTClient().AbsPath
  DoRaw (returns nil *rest.RESTClient; NewRequest panics on the nil receiver), so
  the tests build a real clientset via kubernetes.NewForConfig(&rest.Config{Host:
  httptestServer.URL}) and InjectClient it, the pattern drasi_proxy_test.go uses.
  setupTestEnv's SetRawConfig keeps HealthyClusters returning exactly one
  cluster (test-cluster), which the injected clientset serves.
- Validation: gofmt clean; package + test files type-checked by compiling a
  scratch module copy with the _test.go files renamed (go test/vet are blocked
  in-pod; CI on the PR is the run of record). No changelog.d fragment: prior
  test-only PRs (#22618, #23303, #22405) shipped test files alone.
- Note for reviewers: the rate assertions divide by NetworkStatsPollIntervalSec
  (15) using the exported constant, so a constant change cannot silently break
  the arithmetic contract.
