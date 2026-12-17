# ArgoCDApplicationSets

## Purpose
The ApplicationSet rollup card for the ArgoCD suite: every ApplicationSet across managed clusters with its condition status, sync policy, generators, and generated-app count, plus a per-set grouped-rollout view (GitOps RFC Track 3, #25986) that joins each set to the Applications it generated so an operator reads one rollout as one operational story - per-group sync health, degraded-member counts, and a guided-mission launcher on degraded groups. The card config lives under type `argocd_applicationsets` (registered in `web/src/components/cards/cardRegistry.gitops.ts` via the shared `deploy-bundle` chunk; title "ArgoCD ApplicationSets" from `web/src/components/cards/cardTitles.ts`).

## Data Sources
- **Primary hook**: `useArgoApplicationSets` (`web/src/hooks/useArgoCD.ts`) - polls `/api/gitops/argocd/applicationsets` (registered in `pkg/api/routes_gitops.go` as `gitopsHandlers.ListArgoApplicationSets`) through the `useCache` contract (`category: 'gitops'`, `persist: true`), with the threshold demo fallback the file's other ArgoCD hooks use.
- **Grouped-rollout members**: `useArgoCDApplications` (same file) - the grouped view joins the set rows with the Application rows whose `appSet` field names their owning set. The backend derives that relation from the `argocd.argoproj.io/appset-name` label the ApplicationSet controller stamps on every generated Application (`pkg/k8s/argocd.go`, exposed as `appSet` on `pkg/apis/v1alpha1.ArgoApplication`); hand-created Applications carry no label and report no set. Demo fallback data carries the relation too (each mock app names a set the mock appsets generator produces).
- **Drill-down**: `drillToArgoApp` (`web/src/hooks/useDrillDown.actions.ts`) opens the `argoapp` drill-down; from the grouped view the call carries `appSet` (the group name) and `appSetStatus` (the set's own condition status) so the grouped-rollout context survives the drill - the drill-down header renders an owning-set chip and the AI/diagnose contexts carry the set forward.
- **Missions**: `startMission` (`useMissions`) - degraded groups (degraded members, or a set whose own condition is Error) offer a "Guided mission" launcher that starts a read-only `troubleshoot` mission naming the set, its member counts, and the degraded members' statuses.
- **Provider priority**: backend REST for both lists → demo fallback per hook.

## Props / Configuration
| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `config.cluster` | `string` | `undefined` | Optional scoping: show only sets (and, in the grouped view, member apps) on this cluster. |

## UI States
- **Loading**: the shared `Skeleton` layout while `useCardLoadingState` reports `showSkeleton`.
- **Empty**: the `argoCDApplicationSets.noApplicationSets` / `deployWithArgoCD` strings ("No ApplicationSets found" / "Deploy ApplicationSets with ArgoCD to manage fleet-wide deployments").
- **Demo**: the purple integration banner when `isDemoData && !hasData`.
- **No filter matches**: an inline "No matching ApplicationSets" line inside the list area.
- **No groups**: an inline "No grouped rollouts" line inside the grouped view's area.

## Logic & Patterns
- **Two view modes**: a "Sets / Groups" tab toggle (`role="tablist"`) switches between the flat per-cluster set list and the grouped-rollout view; the flat list keeps the full `useCardData` machinery (search, cluster filter, sorting, pagination under `storageKey: 'argocd-applicationsets'`), the grouped view renders `ArgoCDApplicationSetsGroups` (`web/src/components/cards/ArgoCDApplicationSets.GroupsPanel.tsx`, a card child panel in the `Parent.Part.tsx` shape) with worst-first ordering (groups with degraded members or Error-condition sets first, then alphabetical).
- **Group derivation** (`deriveAppSetRolloutGroups`, same file): one group per set name, merging set rows across clusters; member Applications attach through their `appSet` relation; per-group counts are `synced` / `outOfSync` / `degraded` (health not Healthy/Progressing); a set reporting no members still groups with a set-status fallback; an Application naming a set the set list did not return (RBAC scoping) still groups so the relation is never silently dropped.
- **Group rows**: expandable (`aria-expanded`, Enter/Space) listing member Applications; each member row drills through `drillToArgoApp` carrying the set context; the guided-mission launcher appears only on degraded groups and stops propagation so it never toggles the group.
- **Stats**: the healthy / progressing / error tiles count set conditions (unchanged in both views, computed from the config-scoped rows).

## Notes (Optional)
- **Tests to read for behavior**: `web/src/components/cards/ArgoCDApplicationSets.test.tsx` (component: both view modes, group derivation wiring, drill carrying set context, mission launcher), `web/src/components/cards/ArgoCDApplicationSets.GroupsPanel.test.tsx` (derivation and group rendering), and the backend label test `TestParseArgoApplicationsFromList_AppSetLabel` (`pkg/k8s/argocd_parsers_test.go`).
- **i18n**: the grouped view's strings live under `argoCDApplicationSets` in `web/src/locales/en/cards.json`; the drill-down's owning-set chip title is `drilldown.argoApp.appSetContextTitle` in `common.json`.
- **Companion docs**: `docs/components/ArgoCDApplications.md` (the Applications card and the drill-down this card's grouped view drills into); `docs/integrations/argocd.md` (partner-facing guide).
