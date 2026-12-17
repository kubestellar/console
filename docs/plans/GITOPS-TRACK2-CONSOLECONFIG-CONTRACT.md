# GitOps RFC Track 2: ConsoleConfiguration schema and reconciliation contract

> Status: Phase 2 delivered (reconciler #25989, read API and frontend merge #25990; Phase 0 schema and contract closed by #25370)
> RFC: [GITOPS-INTEGRATION-RFC.md](./GITOPS-INTEGRATION-RFC.md) Track 2
> Tracker: #25377 (implementation; Phase 0 scope was #25341, closed by #25370; Phase 2 slices #25989 and #25990)
> Schema: [`deploy/crds/console.kubestellar.io_consoleconfigurations.yaml`](../../deploy/crds/console.kubestellar.io_consoleconfigurations.yaml)

---

## Decision: CRD, not ConfigMap

The RFC's Phase 0 leaves one choice open: `ConsoleConfiguration` CRD (preferred) or a
versioned ConfigMap schema (fallback). **This contract takes the CRD**, for the reasons
the RFC already states plus two grounded in the existing tree:

1. **Validation is load-bearing for this surface.** The whole point of declaring Console
   defaults in Git is that a bad declaration fails at `kubectl apply` time, not at
   runtime in a browser. A ConfigMap carries arbitrary JSON/YAML the API server never
   checks; the CRD's structural schema rejects a mistyped `position.w: "twelve"` or a
   `refreshIntervalSeconds: 0` before the manifest reaches a cluster.
2. **Rejected fields must be visible, not silent.** The contract below requires the
   reconciler to reject secret-shaped fields rather than ignore them. A CRD status
   subresource gives that rejection a first-class home (`status.rejectedFields` with a
   path and reason), where a ConfigMap consumer would have to invent one.
3. **The carrier pattern already exists.** Three `console.kubestellar.io` CRDs ship under
   `deploy/crds/` today (ClusterGroups, ManagedWorkloads, WorkloadDeployments) with a
   Helm chart that installs them, and `/api/cluster-groups` demonstrates the full
   CRUD-over-CRD loop in this codebase. A fourth CRD follows an established path; a
   parallel ConfigMap schema would be the repo's first.
4. **Future expansion.** Status conditions and observed-generation tracking (the shape
   the sibling CRDs already use) support the Phase 2 reconciliation behavior without a
   schema migration.

The cost the RFC names for the CRD path - rollout friction for installations that do not
want a new CRD - is absorbed by the Helm chart, which already installs the other three;
an operator running the chart gets the CRD with it, and one who does not run the chart
does not get the feature, which is the correct coupling.

## Scope of the declarative surface

Exactly the RFC's Track 2 initial scope, mapped to the code that exists today:

| CRD field | Backing surface | Precedence |
| --- | --- | --- |
| `spec.dashboards[]` | `UnifiedDashboardConfig.cards` / `DashboardCardPlacement` (`web/src/lib/unified/dashboard.types.ts`); per-browser layouts persist through `web/src/lib/dashboards/dashboardCardStorage.ts` keyed by the dashboard's `storageKey` | Declaration sets the stock default; a per-browser layout the user saved wins over it |
| `spec.presets[]` | Marketplace preset registry (kubestellar/console-marketplace); enablement and pinned defaults | Declaration gates availability; a user's own installed presets are untouched |
| `spec.settings` | The browser-visible, non-sensitive subset of `AllSettings` (`web/src/lib/settingsTypes.ts`): theme, aiMode, default dashboard, tour, refresh interval | Per-user value (`~/.kc/settings.json` via kc-agent) always wins |
| `spec.missionControl` | Mission Control navigation defaults (GitOps grouping/sync-state display) | Same as settings: display defaults, overridable per user |

Out of scope, deliberately:

- **Secrets of any shape.** `spec.settings` is a closed schema (`x-kubernetes-preserve-unknown-fields: false`) listing only non-sensitive fields. The API keys, notification credentials and feedback tokens that `AllSettings` carries stay where they are (encrypted, server-side, per-user); the reconciler contract below requires rejecting any secret-shaped field with a visible status condition, not ignoring it. The RFC's constraint "keep secrets out of the declarative config surface" is enforced structurally (closed schema) and behaviorally (reject with a reason).
- **Per-user preferences.** Nothing in the CRD addresses a specific user. Cluster-wide defaults only.
- **Write operations to GitOps controllers.** Read-only navigation hints (`missionControl`) are the only Mission Control surface in Track 2, matching the RFC's Phase 3 boundary.

## Reconciliation contract

The reconciler (Track 2's implementation half, not in this PR) obeys exactly these rules.
They are the acceptance criteria for that implementation:

1. **Defaults, never overrides.** A field the user has set locally (per-browser layout,
   per-user setting) is never overwritten by the reconciler. The declaration changes
   only what a fresh browser or a first-visit user sees. Concretely: the reconciler
   seeds the stock defaults served to clients; it does not write to any per-user store.
2. **Merge direction is spec-to-defaults only.** For dashboards, the declaration
   replaces the compiled-in default layout for that dashboard id (the same replace, not
   merge, that a new `storageKey` bump does today - the `-v2` pattern
   `web/src/config/dashboards/gitops.ts` uses); user-saved layouts keyed to the older
   default keep working. For presets, the declaration gates enablement; unlisted
   presets keep their current state (additive, so a declaration can add without
   disabling).
3. **Unknown dashboard ids and card types fail visibly.** A declaration naming a
   dashboard id that does not exist, or a card type that is not in the registry, sets
   `status.phase: Failed` with a condition naming the path - the same "resolve or
   reject" stance the marketplace validator enforces for preset installability
   (console-marketplace epic #1079's install-links requirement).
4. **Secret-shaped fields are rejected, not ignored.** `spec.settings` is closed; if a
   future field addition is secret-shaped, the reconciler must reject it with a
   `SecretFieldRejected`-style condition and record it in `status.rejectedFields`.
   A silent skip would teach declarative users that secrets "work" here.
5. **Read RBAC only.** The Console's service account needs `get`, `list`, `watch` on
   `consoleconfigurations` - the read verbs, not the CRUD set the ClusterGroups role
   carries, because the Console observes declarations; it does not author them. The
   author is the platform team's GitOps tooling, whose own RBAC is the operator's to
   grant. The clusterrole addition is one rule block in
   `deploy/helm/kubestellar-console/templates/clusterrole.yaml` beside the existing
   `console.kubestellar.io` block.
6. **Status is the audit trail.** `observedGeneration`, `lastApplied`, `phase`,
   per-applied counts, and `rejectedFields` record what the reconciler did with each
   declaration, so an operator can answer "did my manifest take effect" from `kubectl
   describe` without opening the Console.
7. **One active declaration.** The CRD is cluster-scoped; the reconciler reads the
   single object named `consoleconfigurations/console` (or the oldest, with a condition
   naming the conflict if several exist). Multiple objects are a declaration error,
   surfaced, not merged.

## Phase 2 exit criteria (what "reconciler delivered" means)

- A controller (or backend loop) watches `ConsoleConfiguration` and applies declarations
  per rules 1-7 above, with unit tests for each rule (especially 1, 2 and 4 - the
  precedence and secret-rejection rules are the contract's whole point).
  Delivered: `pkg/consoleconfig` (#25989).
- `/api/console-configuration` (or equivalent) serves the resolved defaults to the
  frontend, and the frontend's stock-default path consumes it with no per-user store
  writes. Delivered: `pkg/api/handlers/consoleconfig` (the Go route),
  `web/netlify/functions/console-configuration.mts` (the Netlify twin serving the demo
  declaration), and `web/src/lib/consoleConfiguration.ts` + `web/src/hooks/useConsoleConfiguration.ts`
  (the frontend merge: declared dashboard defaults feed the fallbackCards path, first-visit
  settings defaults apply only without a local value) (#25990).
- The Helm chart installs the CRD and extends the clusterrole with the read-only rule.
  Delivered with #25989.
- A demo-mode `ConsoleConfiguration` exists for the unified demo skeleton, so the
  surface is demonstrable without a live GitOps toolchain. Delivered:
  `deploy/demo/consoleconfiguration-demo.yaml`, mirrored statically by the Netlify twin
  (#25990).

## Non-goals

- No CRD conversion strategy beyond `v1alpha1` (storage version today; a `v1beta1`
  promotion happens when the schema survives its first real installation, with the
  standard conversion-review step).
- No admission webhook: structural-schema validation covers the declarative surface;
  cross-field validation (a preset id that must resolve) is the reconciler's job
  (rule 3), surfaced through status rather than rejected at admission.
- No write path from the Console UI back to the CRD. Declarations are authored in Git.
