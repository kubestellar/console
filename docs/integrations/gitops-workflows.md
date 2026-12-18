# GitOps Operator Workflows: Flux, Argo CD, and Declarative Console Configuration

> *Operator guide — GitOps Integration RFC Phase 4 (issue #26059). The RFC's Tracks 1–3 are delivered; this page is the end-user walkthrough that connects them.*

This guide walks the full GitOps story an evaluator or operator can run today without reading the RFC: connecting Flux and Argo CD clusters, the GitOps dashboard preset, moving from a degraded card to a guided mission, reading ApplicationSet rollouts as groups, drift analysis, and managing the Console itself declaratively through `ConsoleConfiguration`. The per-card contributor references live in [docs/components/](../components/FluxStatus.md); the partner-facing per-tool guides are [flux.md](flux.md) and [argocd.md](argocd.md).

---

## 1. Connect your clusters

Both integrations are read-only and need no in-cluster Console components:

- **Flux**: `kc-agent` reads your `~/.kube/config`. Any cluster with Flux v2 installed (`flux check` passes) is discovered automatically; the console lists HelmReleases, Kustomizations, and all four Source kinds (GitRepository, HelmRepository, OCIRepository, Bucket) across every connected cluster.
- **Argo CD**: Applications and ApplicationSets are discovered per cluster. Triggering on-demand syncs from the console needs one of the three auth tiers in [argocd.md](argocd.md) (API token, local CLI, or Kubernetes API patching); everything read-only in this guide works with discovery alone.

## 2. Open the GitOps dashboard preset

Navigate to the built-in **GitOps** dashboard (route `/gitops`). It groups the GitOps cards as defaults: **Flux CD** (Flux Status), **Kustomization Status**, **GitOps Drift**, the ArgoCD Applications/ApplicationSets cards, and the sync/health summaries. Every card works on any dashboard too (**+ Add Card** → search "Flux" or "ArgoCD"); the preset is just the pre-grouped starting point (Track 1, PR #25340).

## 3. Degraded row → guided mission (the core workflow)

The RFC's Track 3 exit criterion was *"an operator can move from a GitOps alert or degraded card into a targeted mission in one step."* Delivered as a **Guided mission** button on every degraded row:

| Where you see it | What it launches |
|------------------|------------------|
| **Flux Status** — a not-ready Source row (GitRepository / HelmRepository / OCIRepository / Bucket) | A *dependency-failure* diagnosis mission: the source blocks every reconciler consuming it |
| **Flux Status** — a not-ready Kustomization or HelmRelease row | A *blocked-reconciliation* diagnosis mission |
| **ArgoCD Applications** — a degraded Application | A *controller-health* or *blocked-reconciliation* diagnosis mission (degraded apps offer both) |
| **ApplicationSets** — a degraded group in the grouped view | A *troubleshoot* mission naming the set, its member counts, and the degraded members' statuses |

Every mission is **read-only**: the prompt asks the agent to read the controller object and its events, explain the failure in operator language, and list supporting evidence — never to mutate cluster state. Cluster-supplied fields in the prompt (names, namespaces, condition reasons) pass through `sanitizeForPrompt`, so attacker-influenceable strings never reach the agent raw.

To use missions, connect an AI provider (Claude, OpenAI, or Gemini) under **Settings**; without one, the cards still surface the failure inline.

## 4. Read ApplicationSet rollouts as groups

Open the **ArgoCD ApplicationSets** card and switch the **Sets / Groups** toggle to **Groups**. The grouped-rollout view (Track 3, PR #25998) joins each ApplicationSet to the Applications it generated, so one rollout reads as one operational story: per-group sync health, degraded-member counts, and a guided-mission launcher on degraded groups. Each member row drills through to the Application with the set context carried. The toggle is a keyboard-navigable tablist (arrow keys, Home/End).

## 5. Drift analysis

The **GitOps Drift** card surfaces divergence between Git and live cluster state. From the Flux Status card, every Kustomization row carries a drift-analysis deep link (Track 3, PR #25988): the row opens the Kustomization troubleshooting drill-down, the drift icon opens drift analysis, and HelmRelease rows open the HelmRelease drill-down — with controller context (cluster, namespace, status, revision) carried into the drill-down.

## 6. Manage the Console itself declaratively (`ConsoleConfiguration`)

Track 2 made the Console manageable through GitOps: a cluster-scoped CRD whose declaration sets cluster-wide defaults.

```bash
kubectl apply -f deploy/demo/consoleconfiguration-demo.yaml
```

On a cluster running the Console, the reconciler (`pkg/consoleconfig`) resolves the declaration into the cluster-defaults snapshot served at `GET /api/console-configuration`; the frontend merges it so a fresh browser sees the declared layout. On Netlify (no cluster), `web/netlify/functions/console-configuration.mts` serves the same snapshot statically — that is what [console.kubestellar.io](https://console.kubestellar.io) demonstrates.

The contract's operator-visible rules ([full contract](../plans/GITOPS-TRACK2-CONSOLECONFIG-CONTRACT.md)):

1. **Defaults, never overrides.** A declaration changes only what a fresh browser or first-visit user sees. A layout a user saved, or a per-user setting, always wins — the reconciler never writes to any per-user store.
2. **Merge direction is spec-to-defaults only.** For a listed dashboard id, the declaration *replaces* the compiled-in default layout; ids not listed keep their compiled-in defaults. For presets, the declaration gates enablement additively.
3. **Bad declarations fail visibly.** An unknown dashboard id or unregistered card type sets `status.phase: Failed` with a condition naming the path — check `kubectl describe consoleconfiguration console`.
4. **Secrets are rejected, not ignored.** `spec.settings` is a closed schema of non-sensitive fields; secret-shaped fields are rejected with a visible condition.
5. **One active declaration.** The reconciler reads the object named `console`; multiple objects surface as a declaration error, not a merge.

For upgrade and migration behavior when introducing a declaration to a running Console, see the [upgrade notes](#7-upgrade-notes-declarative-configuration).

## 7. Upgrade notes: declarative configuration

**What a `ConsoleConfiguration` changes on first apply.** Nothing a user has already chosen. The declaration seeds the stock defaults served to fresh browsers: the dashboard layout a first-time visitor sees, which presets are enabled, and display defaults (theme, AI mode, default dashboard, tour, refresh interval) for users who never set their own. Existing per-browser layouts (saved through the dashboard's own persistence) and per-user settings (`~/.kc/settings.json` via kc-agent) keep working untouched.

**What it never overrides.** Everything local. A user who rearranged the GitOps dashboard keeps their arrangement; a user who set a theme keeps the theme. The precedence order is per-user value → declared default → compiled-in default.

**Running alongside an existing installation.** No declaration, no change: a cluster with zero `ConsoleConfiguration` objects behaves exactly as before — the compiled-in defaults serve. Applying the demo manifest is reversible the usual GitOps way (`kubectl delete -f`); the reconciler's status subresource (`observedGeneration`, `lastApplied`, `phase`) is the audit trail for "did my manifest take effect" from `kubectl describe` without opening the Console. The Helm chart installs the CRD and the read-only RBAC rule with it; an installation not running the chart simply does not get the surface.

**Demo-mode coverage.** The hosted demo at [console.kubestellar.io](https://console.kubestellar.io) runs the demo declaration through the Netlify twin, so the declarative surface is demonstrable without a live GitOps toolchain. Per-project demo data modules for the Flux and ArgoCD cards live in the card suites themselves (`web/src/components/cards/flux_status/demoData.ts` and the ArgoCD suites).

## 8. What the console measures

Launching a guided mission and switching into the grouped-rollout view emit anonymous usage events (`ksc_gitops_mission_launched` with its failure family and controller kind; `ksc_gitops_grouped_view_opened`). These back the GitOps rows in [ADOPTION-METRICS.md](../ADOPTION-METRICS.md) — the measurement surface the RFC's Phase 4 exit criterion ("maintainers have metrics showing real usage") needs. See that document for what is collected and how.

---

## Where to go next

- **Per-tool setup**: [flux.md](flux.md), [argocd.md](argocd.md)
- **Card internals and tests**: [components/FluxStatus.md](../components/FluxStatus.md), [components/ArgoCDApplications.md](../components/ArgoCDApplications.md), [components/ArgoCDApplicationSets.md](../components/ArgoCDApplicationSets.md)
- **The declarative contract**: [GITOPS-TRACK2-CONSOLECONFIG-CONTRACT.md](../plans/GITOPS-TRACK2-CONSOLECONFIG-CONTRACT.md)
- **The RFC itself**: [GITOPS-INTEGRATION-RFC.md](../plans/GITOPS-INTEGRATION-RFC.md)

## Community and Support

- **CNCF Slack**: `#kubestellar`
- **GitHub Issues**: [github.com/kubestellar/console/issues](https://github.com/kubestellar/console/issues)
- **Hosted demo**: [console.kubestellar.io](https://console.kubestellar.io)
