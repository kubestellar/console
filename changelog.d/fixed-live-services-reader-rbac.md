- The live canary now asserts the services data path end to end: the
  `/services` page's "total services" stat carries the `services-total`
  groundtruth hook, the canary's core-routes list gained a `/services` entry
  (groundtruth + API-facts halves), and the groundtruth collector lists core
  services across reachable contexts (issue #26316). The groundtruth reader's
  ClusterRole (`deploy/testing/visual-login-groundtruth-reader.yaml`) gains the
  matching read-only `services` rule - without it `/api/mcp/services` reported
  `services: 0` for every CI cluster (each carries at least `default/kubernetes`)
  because the all-clusters aggregation logs and drops per-cluster RBAC errors,
  and the live promote pre-flight now probes `core/services` too, since that
  denial shape reads as a zero count rather than a 503.
