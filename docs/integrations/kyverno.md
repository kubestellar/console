# KubeStellar Console + Kyverno: Kubernetes-Native Policy Observability

> *Partner integration guide - see issue #25751*

KubeStellar Console ships a deep [Kyverno](https://kyverno.io) integration: a dedicated **Kyverno Policies** card on two compliance dashboards, a per-cluster drill-down modal, guided AI missions that install Kyverno and seed sample audit policies, and the policy data that feeds the compliance scorecards and fleet heatmap. This guide documents what the console shows, what it needs to connect, where the code lives, and how the integration differs from the console's OPA policy surface.

---

## What You Get

The integration surfaces on two dashboards:

| Surface | Location | Card |
|---------|----------|------|
| **Compliance** dashboard (`/compliance`) | `kyverno-policies-1` | **Kyverno Policies** (`kyverno_policies`) |
| **Compliance Frameworks** dashboard (`/compliance-frameworks`) | `cf-kyverno-policies` | **Kyverno Policies** (`kyverno_policies`) |

The card shows, in one view across every cluster in your kubeconfig:

- **Fleet totals** - total policies, enforcing count, and violation count across all connected clusters (`StatGrid`, three stat tiles in `web/src/components/cards/KyvernoPolicies.tsx`)
- **Per-cluster badges** - one badge per installed cluster (`cluster: 3p/2v`), color-coded by violations; clicking opens the cluster's detail modal
- **Searchable policy list** - local search over name, category, description, status, kind, and cluster; category and kind shown per row
- **Status colors** - `enforcing` green, `audit` yellow, unknown blue, derived from each policy's `spec.validationFailureAction`
- **Drill-down** - clicking a policy row navigates to the pod view with the policy's cluster, namespace, kind, status, category, and violation count (`useDrillDownActions().drillToPolicy`)
- **Kyverno detail modal** - a two-tab modal per cluster (below)

The same `useKyverno` data feeds the **Fleet Compliance Heatmap**, **Cross-Cluster Policy Comparison**, **Recommended Policies**, **Compliance Score**, and **Policy Violations** cards on the compliance dashboards, so Kyverno policy state contributes to those rollups in the same browser tab.

---

## Prerequisites

- Kyverno installed on at least one cluster in your kubeconfig (the cards detect it automatically; clusters without Kyverno simply do not appear)
- KubeStellar Console running locally (`./start.sh`) or the hosted console at [console.kubestellar.io](https://console.kubestellar.io)
- `kc-agent` running and connected to your kubeconfig: the scanner fetches live data through the local agent's `kubectl` proxy. In-cluster deployments without `kc-agent` report unavailability rather than silently showing zeros; the hosted instance renders the same cards on built-in demo data.

No Kyverno-specific credentials are needed: the hook reads with the same kubeconfig the rest of the console uses.

Not running Kyverno yet? The card's **Install with an AI Mission** button starts a guided install mission (below).

---

## How Detection Works

The hook (`web/src/hooks/useKyverno.ts`) runs a two-phase check per cluster, with clusters scanned in parallel through the console's bounded-concurrency pool (default 4 in-flight fetches, `settledWithConcurrency`):

1. **CRD existence check** - `kubectl get crd clusterpolicies.kyverno.io -o name` with a short timeout. A non-zero exit marks the cluster "not installed" and moves on; no error surfaces.
2. **Data fetch** - for installed clusters only: `clusterpolicies`, namespaced `policies -A`, `policyreports -A`, and `clusterpolicyreports`, each as JSON.

Results stream into the card progressively (a progress ring shows `clustersChecked / totalClusters` during the first scan), are cached to `localStorage` for instant re-render on revisit, and auto-refresh in the background on the console's default refresh interval (120s). Policy status maps from `spec.validationFailureAction` (`Enforce` → `enforcing`, anything else → `audit`); categories and descriptions come from the `policies.kyverno.io/category` and `policies.kyverno.io/description` annotations. Violation counts are computed from the `fail` summaries of PolicyReports and ClusterPolicyReports, and back-populated onto the matching policy rows.

If every cluster fetch fails, the card surfaces a fetch-error banner with a Retry button rather than silently showing zeros.

---

## The Detail Modal

Clicking a per-cluster badge opens **Kyverno: `<cluster>`** (`web/src/components/cards/kyverno/KyvernoDetailModal.tsx`), with two tabs:

- **Policies** - the cluster's policy list, searchable (debounced), with status, category, violations, and background flags; rows drill to the policy view like the card
- **Reports** - per-namespace PolicyReports sorted by failures descending, each rendered as a stacked pass / fail / warn / error / skip bar

The modal also offers the **Deploy sample audit policies with AI** action (below) scoped to the open cluster.

---

## AI Missions

Two guided missions start from the card and modal (via `useMissions().startMission` in `KyvernoPolicies.tsx`):

- **Install Kyverno** - offered when the scan completes and no cluster has Kyverno. The mission prompt installs via Helm (`v1.17.1`, audit mode, one admission-controller replica) and verifies the installation. The same recipe exists as a standalone guided mission in the [console-kb](https://github.com/kubestellar/console-kb) repository (`fixes/cncf-install/install-kyverno.json`), and the card links to it through the console's card-to-mission map (`web/src/lib/cards/cardInstallMap.ts`).
- **Deploy Sample Kyverno Policies** - offered in the degraded state (Kyverno installed, zero policies found). Deploys four audit-mode ClusterPolicies (`require-labels`, `disallow-privileged-containers`, `restrict-image-registries`, `require-resource-limits`) with `background: true`, then verifies ClusterPolicies and PolicyReports exist.

Both missions deliberately default to audit mode (`validationFailureAction: Audit`) so a first-run evaluation cannot break existing workloads.

---

## Card States

| State | Trigger | What Renders |
|-------|---------|--------------|
| Scanning | first load or refresh, nothing installed yet | progress ring + `Scanning clusters...` |
| Fetch error | every cluster fetch failed | red banner with Retry |
| Not installed | scan complete, no cluster has Kyverno | cyan banner with the **Install with an AI Mission** button |
| Degraded | installed but zero policies | purple banner with **Deploy sample audit policies with AI** |
| Demo data | no clusters connected (hosted console) | sample policies, labeled |
| Normal | installed with policies | stats, cluster badges, search, policy list |

The card footer links to the [Kyverno documentation](https://kyverno.io/docs/introduction/) and [policy library](https://kyverno.io/policies/).

---

## Kyverno Versus OPA

The compliance dashboards carry two policy engines side by side: **OPA Policies** (`opa_policies`) and **Kyverno Policies** (`kyverno_policies`). They are separate cards over separate data sources (the OPA card is Gatekeeper-based: it detects the `gatekeeper-system` namespace and reads Gatekeeper `constraints` and ConstraintTemplates - see `web/src/components/cards/OPAPolicies.utils.ts`; the Kyverno card reads the Kyverno CRDs above), and the fleet heatmap combines Kyverno with Trivy and Kubescape scans. If you run both engines, both cards appear on the same dashboard with their own badges and drill-downs.

---

## Architecture Notes for Kyverno Contributors

- **Card component** - `web/src/components/cards/KyvernoPolicies.tsx` (390 lines), wrapped in `DynamicCardErrorBoundary`
- **Detail modal** - `web/src/components/cards/kyverno/KyvernoDetailModal.tsx` (343 lines), built on the `BaseModal` compound components
- **Data hook** - `web/src/hooks/useKyverno.ts` (525 lines): two-phase detection, bounded concurrency, localStorage cache, auto-refresh, demo fallback
- **Declarative config** - `web/src/config/cards/kyverno-policies.ts` (registry key `kyverno_policies`, `ShieldCheck` icon, security category)
- **Dashboard placement** - `web/src/config/dashboards/compliance.ts` and `compliance-frameworks.ts`
- **Component registry** - `web/src/components/cards/cardRegistry.security.ts` and `cardRegistry.compliance.ts` (eager and lazy entries)
- **Cross-card consumers** - `FleetComplianceHeatmap.tsx`, `CrossClusterPolicyComparison.tsx`, `RecommendedPolicies.tsx`, `compliance/ComplianceScoreCard.tsx`, `compliance/PolicyViolationsCard.tsx` all call `useKyverno`
- **Install map** - `web/src/lib/cards/cardInstallMap.ts` and `web/src/lib/missions/apiGroupMapping.ts` (`kyverno.io` → `install-kyverno`)
- **i18n** - the card's chrome strings live under `kyvernoPolicies` in `web/src/locales/en/cards.json`; the card body renders the remaining strings in English
- **Tests** - `web/src/components/cards/__tests__/KyvernoPolicies.test.tsx` (507 lines) and four hook suites: `web/src/hooks/__tests__/useKyverno.test.ts`, `useKyverno.statuses.test.ts`, `useKyverno.reports.test.ts`, `useKyverno.cache-polling.test.ts`

**To extend the integration**: the hook's per-cluster fetch (`fetchSingleCluster`) is the single place to add a new Kyverno resource kind; the card and modal render whatever the status objects carry.

---

## Community and Support

- **Kyverno**: [kyverno.io](https://kyverno.io), [policy library](https://kyverno.io/policies/), CNCF Slack `#kyverno`
- **KubeStellar Console**: [github.com/kubestellar/console](https://github.com/kubestellar/console), CNCF Slack `#kubestellar`
- **Hosted demo**: [console.kubestellar.io](https://console.kubestellar.io)

---

*KubeStellar Console is open source under Apache 2.0. Kyverno is a CNCF Incubating project.*
