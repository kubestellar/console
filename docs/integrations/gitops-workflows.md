# GitOps Workflows: operating Flux and Argo CD through the Console

> *Operator guide — GitOps integration RFC Phase 4, issue #26059. The card-level references live in `docs/components/` (FluxStatus, ArgoCDApplications, ArgoCDApplicationSets); this page connects the cards into the workflows an operator actually runs.*

This guide walks the GitOps story end to end: connecting clusters, reading the GitOps dashboard, acting on a degraded rollout through a guided mission, reading grouped rollouts, investigating drift, and managing the Console itself declaratively through `ConsoleConfiguration`. Every step below assumes Tracks 1-3 of the [GitOps integration RFC](../plans/GITOPS-INTEGRATION-RFC.md), all delivered: observability parity (#25340), the declarative configuration surface (#25370/#25989/#25990), and the Mission Control workflows (#25988/#25992/#25998).

---

## 1. Connect your clusters

The Console reads Flux and Argo CD resources through `kc-agent`, the local agent that shares your kubeconfig:

1. Start the Console (`./start-dev.sh` or `./startup-oauth.sh`) and connect the agent when prompted.
2. Every cluster in your kubeconfig that runs Flux v2.x or Argo CD is discovered automatically — no per-cluster registration.
3. The GitOps dashboard preset (`gitops`) lays out the six GitOps cards in one view: Flux Status, ArgoCD Applications, GitOps Drift, ArgoCD Health, Kustomization Status, and the ApplicationSets rollup.

Verification: the Flux Status card lists HelmReleases, Kustomizations, and all four Source kinds per cluster; the ArgoCD Applications card lists discovered Applications. Cards that find no CRDs fall back to demo data with a purple integration banner — that banner is the "not connected" signal, not an error.

For Argo CD sync-triggering (the only write the integration performs), see the authentication options in [argocd.md](argocd.md): an ArgoCD API token in production, or the local `argocd` CLI in development.

## 2. Read the dashboard

- **Flux Status** aggregates every Flux-managed resource's readiness across clusters, with per-cluster error counts.
- **ArgoCD Applications** lists every Application with sync status and health; clicking a row opens its drill-down, and a **Sync** action triggers a hard sync through the authenticated path above.
- **GitOps Drift** surfaces divergence between desired state in Git and live cluster state, ordered by severity.
- **Kustomization Status** shows last-applied revision, ready state, source reference, and reconcile interval for every Kustomization.

## 3. Act on a degraded rollout (guided missions)

Every not-ready row on the Flux Status and ArgoCD cards carries a **Guided mission** button (#25992). The mission is read-only: it launches a `troubleshoot` mission that names the degraded resource, its controller kind, and the failure family, so the AI assistant starts from the operator's view of the problem instead of a cold prompt.

The failure family follows the row's kind:

| Degraded resource | Failure family | Why |
|---|---|---|
| A Flux Source (GitRepository / HelmRepository / OCIRepository / Bucket) | `dependency-failure` | A degraded Source blocks every reconciler consuming it |
| A Kustomization or HelmRelease | `blocked-reconciliation` | The reconciler itself is stuck |
| An ArgoCD Application | `controller-health` | The Application's health/sync state is degraded |

The launch fires the `ksc_gitops_mission_launched` usage event (carrying `controller_kind` and `failure_family`), which feeds the GitOps adoption rows in [ADOPTION-METRICS.md](../ADOPTION-METRICS.md).

## 4. Read grouped rollouts

The **ArgoCD ApplicationSets** card's Sets/Groups toggle (#25998) switches between the flat per-cluster set list and the grouped-rollout view: one group per ApplicationSet, joined to the Applications it generated (through the `argocd.argoproj.io/appset-name` label the controller stamps on every generated Application). Per-group sync health, degraded-member counts, and the guided-mission launcher on degraded groups let you read one rollout as one operational story. Clicking a member row drills into the Application's detail view carrying the set context forward.

## 5. Investigate drift

The GitOps Drift card ranks divergence between Git and the cluster. From a drifted resource, the drill-down carries the resource's identity and drift details into the detail panel, where the AI assistant's diagnose/repair actions start from the drift context.

## 6. Manage the Console itself through Git (ConsoleConfiguration)

Track 2's declarative surface (`#25370` schema and contract, `#25989` reconciler, `#25990` read API) lets a GitOps operator manage the Console through the same workflow as the workloads it observes:

1. Apply a `ConsoleConfiguration` manifest — the demo at [deploy/demo/consoleconfiguration-demo.yaml](../../deploy/demo/consoleconfiguration-demo.yaml) is a complete working example declaring the GitOps dashboard's cards, an enabled preset, settings, and mission-control flags.
2. The reconciler (`pkg/consoleconfig`) resolves the declaration into the cluster-defaults snapshot served at `GET /api/console-configuration`.
3. On Netlify (no cluster), `web/netlify/functions/console-configuration.mts` serves the same snapshot statically; a parity test holds the two together.

### The contract rules that matter to an operator

- **Rule 1 — defaults only**: a browser that saved its own layout or settings keeps them. A `ConsoleConfiguration` changes only what a fresh browser sees. Applying one never resets a user's saved dashboards.
- **Rule 2 — listed ids replace, unlisted ids keep defaults**: the `dashboards` entry REPLACES the compiled-in default for that dashboard id; ids not listed keep their compiled-in defaults. Scoping a change to one dashboard never touches the others.

See [docs/plans/GITOPS-TRACK2-CONSOLECONFIG-CONTRACT.md](../plans/GITOPS-TRACK2-CONSOLECONFIG-CONTRACT.md) for the full contract.

### Upgrade and migration notes (declarative configuration)

- **First apply of a `ConsoleConfiguration`**: nothing changes for existing users. Saved per-browser layouts and settings (localStorage) win over the declaration; only fresh browsers see the declared defaults. There is no migration step and no data to back up.
- **Running alongside an existing installation**: the reconciler is additive. A cluster with no `ConsoleConfiguration` serves the compiled-in defaults exactly as before; applying one only narrows what a fresh browser sees.
- **Removing a declaration**: deleting the `ConsoleConfiguration` object returns the cluster to compiled-in defaults for fresh browsers. Saved per-browser state is never touched in either direction.
- **What the declaration never overrides**: per-user saved state (dashboard layouts, settings chosen in the UI), the Netlify static snapshot's parity contract, and any dashboard id the declaration does not list.

## 7. Demo mode

Without a cluster (or on the hosted Netlify deployment), the GitOps cards serve demo data with the purple integration banner. The grouped-rollout relation carries through the demo data too: each mock Application names a set the mock ApplicationSets generator produces, so the Sets/Groups toggle is explorable without a live Argo CD. The `ConsoleConfiguration` demo manifest above applies cleanly to any cluster and exercises both contract rules.

---

## Where to go next

- Card-level references: [FluxStatus](../components/FluxStatus.md), [ArgoCDApplications](../components/ArgoCDApplications.md), [ArgoCDApplicationSets](../components/ArgoCDApplicationSets.md)
- Partner guides: [flux.md](flux.md), [argocd.md](argocd.md)
- The RFC: [GITOPS-INTEGRATION-RFC.md](../plans/GITOPS-INTEGRATION-RFC.md)
