# SecurityIssues

## Purpose

Use **Security Issues** to read pod security misconfigurations across the fleet: one row per finding, colored by severity, naming the pod, its issue type (privileged container, running as root, host PID...), the cluster and namespace, and drilling to the pod on click. Open the Security dashboard (or Threat Intelligence, STIG, Sigstore, Cluster Admin) and read the red and orange header badges first (high and medium counts from the unfiltered list), then scan the rows for the issue types that matter to your policy. It is the first-INVENTORY-section agent-served security specimen: the only undocumented first-section card whose data path is a client-side scanner that shells `kubectl get pods` through the local agent, parses pod security contexts, and derives findings from seven misconfiguration rules - plus the card that carries its own in-file demo fixture when no data source answers.

The English card title is "Security Issues" (`cardTitles.ts` line 119 in `web/src/components/cards/`; description "Security vulnerabilities and misconfigurations detected." at `cardDescriptions.ts` line 95; `cardIcons.ts` line 92 pairs the Shield icon with `text-red-400`; catalog entry "Security findings and vulnerabilities" with the `table` visualization at `cardCatalog.ts` line 216). The type is also in the GA4-derived `RECOMMENDED_CARD_TYPES` set (`cardCatalog.ts` line 470) - new users meet it in the "Recommended for you" section, among the strongest reasons for it to have a reference page.

## Data Sources

- **Security issues**: `useCachedSecurityIssues(cluster, namespace)` (`web/src/hooks/useCachedData/coreResourceHooks.ts` line 171 - cache key `securityIssues:<cluster|all>:<namespace|all>`, category `pods`, demo fallback `getDemoSecurityIssues()` from the hook's own demoData import). The hook supplies `issues`, `isLoading`, `isRefreshing`, `isDemoFallback`, `error`, `isFailed`, `consecutiveFailures` and `lastRefresh`.
- **The scanner** (`web/src/hooks/useCachedData/securityScanner.ts`, `fetchSecurityIssuesViaKubectl`): one `kubectl get pods -o json` per cluster context through `kubectlProxy.exec` with `KUBECTL_EXTENDED_TIMEOUT_MS`, `[-A]` or `[-n <namespace>]`; `isAgentUnavailable()` (line 27) short-circuits to an empty result when the agent is down. Seven rules derive findings from the pod security contexts: privileged container (high, line 83), running as root (high, line 91), missing security context (low, line 97), capabilities-added-without-drop (medium, line 101), host network (medium, line 110), host PID (high, line 115), host IPC (medium, line 120).
- **Progressive fetching**: without a `cluster` argument the hook uses a `progressiveFetcher` that streams partial results per cluster - `settledWithConcurrency` drives the accumulation, and each settled task re-sorts and reports the accumulated list (`handleSettled`, lines 128-135).
- **Fallback chain** (the fetcher body, lines 185-226): kubectl-proxy scan first (skipped when the agent is unavailable); then backend REST `fetchBackendAPI('security-issues')` when a real token exists and the backend is reachable (the endpoint is backend-only per #9996); progressive mode falls back to backend SSE (`fetchViaBackendSSE`); all sources failing throws "No data source available" so the cached hook reports failure rather than a green empty state (the #4965 lesson).
- **Demo fork**: `useCardDemoState({ requires: 'agent', hasCachedData: lastRefresh !== null })` (component line 100) decides demo mode; in demo mode the card renders `getDemoSecurityIssues()` - a seven-row in-file fixture at component lines 20-63 - and bypasses the cached hook's loading/error state entirely (the two-branch rendering contract below).
- **Card framework**: `useCardData` for search/sort/pagination, `useCardLoadingState` for the skeleton/empty report, `useDrillDownActions().drillToPod` for row drill-down.
- **Provider priority**: local agent kubectl scan -> backend REST -> backend SSE -> (demo fork at the component layer, not the hook layer).

## Props / Configuration

The component takes an optional `config` prop (`cluster?`, `namespace?` - both scope the scan). Its effective controls:

| Setting | Default | Behavior |
| :--- | :--- | :--- |
| Sort | `severity` asc | Severity / Name / Cluster (`SORT_OPTIONS`, line 68); the severity comparator uses `VULN_SEVERITY_ORDER` (`critical: 0, high: 1, medium: 2, low: 3, info: 4` from `web/src/types/alerts.ts` line 24), with unknown severities sorted last (`?? 5`). |
| Search | (none) | `useCardData` search over `searchFields: ['name', 'namespace', 'cluster', 'issue', 'severity', 'details']` (line 133). |
| Items per page | 5 | `defaultLimit: 5` (line 147). |
| Cluster filter | all | `CardClusterFilter` over `useCardData`'s `clusterField: 'cluster'` filter (storage key `security-issues`). |

| Dashboard file | Card ID | Size (width x height) | Position (x, y) |
| :--- | :--- | :--- | :--- |
| `security.ts` line 74 | `security-1` | 6 x 3 | 6, 0 |
| `threat-intel.ts` line 11 | `ti-security-issues` | 4 x 3 | Automatic |
| `stig.ts` line 12 | `stig-security-issues` | 4 x 3 | Automatic |
| `sigstore.ts` line 12 | `sigstore-security-issues` | 4 x 3 | Automatic |
| `cluster-admin.ts` line 45 | `ca-security-1` | 4 x 3 | 0, 25 |

The Security dashboard also lists `security_issues` in `availableCardTypes` (`security.ts` line 86), three templates place it (`templates.ts` lines 168, 235, 321 - plus line 390 for a fourth), and `dashboardUtils.ts` line 52 carries a default size override `8 x 4`.

## UI States

- **Loading**: a hand-built skeleton (header row plus three row blocks, each with an icon tile, label bars and text bars - component lines 185-215; this card predates the shared `CardSkeleton`).
- **Failure**: a red AlertTriangle with "Failed to load security scan" and the error string, when `isFailed && !isLoading && rawIssues.length === 0` (lines 217-231).
- **Empty fleet**: a green Shield with "No security issues" / "All pods pass security checks" (lines 233-249) - reached when `showEmptyState` OR the unfiltered list is empty.
- **Filtered to nothing**: "No matching issues" centered in the list (line 295) when the search/filters empty the list but data exists - the check deliberately reads the UNFILTERED list so a filter that hides every issue cannot masquerade as a passing scan (the inline comment at lines 232-234).
- **Demo**: `isDemoMode || isDemoFallback` rides `useCardLoadingState` as `isDemoData`; demo mode also forces `isLoading`/`isFailed`/`consecutiveFailures` to their clean values (lines 102-107).
- **Row anatomy**: severity-colored row (`SEVERITY_COLORS` from `web/src/lib/accessibility` via `getSeverityColor`), issue-type icon with tooltip (`getIssueIcon`: Shield for privileged, User for root, Network for host network, Server for host PID, AlertTriangle otherwise), `ClusterBadge` + namespace, the issue-type chip and capitalized severity chip, optional details line, and `CardAIActions` (Diagnose/Repair/Ask) targeting the pod. Compact spacing per #6460: `space-y-2` between rows, `p-2` per row, suppressed `mt` on the meta row (the comment at lines 298-300). The row is a focusable `role="button"` with Enter/Space activation and drills to the pod (`drillToPod` carrying the issue and severity, lines 154-161).
- **Footer**: `LimitedAccessWarning` bound to `!!error` (line 378) for degraded-RBAC surfaces; `Pagination` when needed.

## Logic & Patterns

1. **The demo-mode fork** (lines 100-107): `useCardDemoState` decides demo mode from the agent's availability and whether the cached hook ever fetched; in demo mode the component swaps the entire data feed to the in-file seven-row fixture and rewrites the state flags, bypassing the cached hook's loading/error state entirely. A newcomer reads this as duplication; it is a two-branch rendering contract - the demo fixture lives in the component file, not in the hook's demoData - and both branches must be kept in sync with the scanner's issue vocabulary.
2. **The severity ordering** uses `VULN_SEVERITY_ORDER` from `web/src/types/alerts.ts` - the shared vulnerability vocabulary - at three sites: the `useCardData` sort comparator, the progressive scanner's accumulation sort, and the final sort (scanner lines 128-138). Unknown severities sort last (`?? 5` in the comparator, `|| 5` in the scanner), so a backend-introduced severity never leapfrogs critical findings.
3. **The scanner is client-side, not backend**: the data path's primary source runs `kubectl get pods` through the local agent and derives findings in the browser; the backend REST/SSE endpoints are fallbacks (and backend-only per #9996). This is why the card requires the agent (`useCardDemoState({ requires: 'agent' })`) and why the empty result has two distinct meanings - clean scan (green) vs no data source (red failure).
4. **The ghost hook.** The card HAS a declarative config - `web/src/config/cards/security-issues.ts` (`dataSource.hook: 'useSecurityIssues'` at line 26) - but that hook has no implementation anywhere in the tree; the component uses `useCachedSecurityIssues` instead. The registry renders the bespoke component (`cardRegistry.compliance.ts` line 198 maps `security_issues: SecurityIssues`), so the config's list columns, loading state and `isLive: true` are unread metadata: a doc change to them changes nothing the user sees. The same divergence class the EventSummary, EventsTimeline, ClusterMetrics, AppStatus and GitOpsDrift pages document.
5. **The unrecorded `isLive` flag.** `security_issues` is in NEITHER the compliance domain's `demoDataCards` (4 members) NOR its `liveDataCards` set (4 members, `cardRegistry.compliance.ts` lines 231-243), so the config's `isLive: true` never becomes the badge a card renders - the same divergence the AppStatus page records. Do not "fix" the flag while documenting it; the sibling pages set this precedent.
6. **The error boundary wrapper**: the exported component wraps `SecurityIssuesInternal` in `DynamicCardErrorBoundary cardId="SecurityIssues"` (lines 385-391), so a render crash in one card instance cannot take down the dashboard grid.

## Notes (Optional)

- **Registration anchors** (`cardRegistry.compliance.ts`): `safeLazy` import at line 71; `CARD_COMPONENTS` at line 198; chunk preloader at line 269 (`security_issues: () => import('./SecurityIssues')`); `defaultWidths: security_issues: 4` at line 314. Manifest `security_issues` at zero-based sorted index 313 of 367 in `card-registry-manifest.json`.
- **Config divergences worth knowing**: the config's `defaultWidth: 6` differs from the registry's `4` and from `dashboardUtils.ts`'s `8 x 4` override; the config's severity column describes a shape the rendered rows build themselves.
- **i18n**: the `securityIssues.*` block carries 18 keys in `en` and 17 in the non-English locales (`web/src/locales/*/cards.json`) - near-complete coverage with one key short everywhere but English.
- **Tests to read**: `web/src/components/cards/__tests__/SecurityIssues.test.tsx` (10 its: crash-free render, loading-state report, skeleton, empty state, demo/non-demo render, fetch failure, background refresh with cached data, pass-only-when-clean, demo fallback report) and `web/src/components/security/__tests__/SecurityIssuesTab.test.tsx` (139 lines) for the tab variant.
- **Companion docs**: [GitOpsDrift.md](GitOpsDrift.md) for the section's modal-carrying specimen; [AppStatus.md](AppStatus.md) for the grouping specimen. `docs/components/TEMPLATE.md` defines the section structure this page follows.
