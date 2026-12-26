# ComplianceScore

## Purpose

Reports the fleet's overall compliance posture as a single score. The card fuses results from Kubescape and Kyverno into a donut gauge, a score band label and description, per-tool breakdown bars, cluster badges, a partial-coverage warning, an install mission call to action when no compliance tools are detected, and a keyboard-operable breakdown modal with Overview, Kubescape and Kyverno tabs.

Registration: card type `compliance_score` maps to the `ComplianceScore` component in `web/src/components/cards/cardRegistry.compliance.ts` (lazy entry via `safeLazy` off the shared compliance bundle, registry entry `compliance_score: ComplianceScore`, default width 4). `web/src/components/cards/ComplianceCards.tsx` re-exports it from `web/src/components/cards/compliance/ComplianceCardsContent.tsx`, which wraps `web/src/components/cards/compliance/ComplianceScoreCard.tsx`.

Files:
- `web/src/components/cards/compliance/ComplianceScoreCard.tsx`: the card implementation (gauge, breakdown bars, install prompt, loading/partial-coverage states and modal trigger).
- `web/src/components/cards/compliance/ComplianceScoreBreakdownModal.tsx`: the breakdown modal opened from the gauge.
- `web/src/config/cards/compliance-score.ts`: declarative card configuration (see Notes on its divergence from the rendered component).

Dashboard placements: Main (`web/src/config/dashboards/main.ts`, `default-8`, 12x3 at x=0, y=13) and the compliance dashboards (`compliance`, `compliance-frameworks`, `compliance-reports`, `hipaa`, `gxp`, `slsa`, `fedramp`, `nist`, `risk-appetite`, `risk-matrix`, `risk-register`) - twelve placements including the landing dashboard.

## Data Sources

- **Primary hooks**: `useKubescape` (`web/src/hooks/useKubescape.ts`) and `useKyverno` (`web/src/hooks/useKyverno.ts`). Both supply per-cluster status maps, installed flags, aggregated totals, loading/refreshing flags, errors, `unavailableReason`, and the `clustersChecked` / `totalClusters` progress counts.
- **Score derivation**: `buildComplianceScoreSummary` (`web/src/lib/complianceScore.ts`) combines the two status maps into `score`, `breakdown` and `usingFallback`. Kubescape contributes per-tool cluster averages; Kyverno contributes the policy-compliance rate. Both respect the selected clusters.
- **Cluster scoping**: `useGlobalFilters()` supplies `selectedClusters`; the summary and the modal's Kyverno policy totals are filtered to those clusters.
- **Missions**: `useMissions()` supplies `startMission`, used by the no-tools install call to action.
- **Loading state**: `useCardLoadingState` reports loading, refreshing, demo and failure state to `CardWrapper`. `isFailed` is true only when both hooks have errors; loading is reported only when no score data is available yet.
- **Demo fallback**: when no tools are installed and demo mode is enabled, the card renders an 85% demo score with CIS/NSA/PCI breakdown bars.

## Props / Configuration

The component accepts `CardConfig` props but the shipped `ComplianceScoreCard` ignores card-level `config` (`config: _config`). There are no card-specific options.

| Setting | Where it lives | Behavior |
| :--- | :--- | :--- |
| Cluster scope | `useGlobalFilters().selectedClusters` | Filters the score summary, cluster badges and modal policy totals. |
| Default size | `cardRegistry.compliance.ts` | 4 × 3 (matches the declarative config's `defaultWidth: 4`, `defaultHeight: 3`). |

## UI States

- **Unavailable**: when both hooks report `unavailableReason`, renders a `ShieldOff` icon with the shared unavailable message and requires-local-agent hint.
- **Checking clusters**: while `minChecked < maxTotal` and clusters are reporting, shows a spinner with `cards:complianceScore.checkingClusters` (`checked` / `total`).
- **Partial coverage**: when both hooks are not loading, not demo, not using fallback and `scoreClusters.length < totalChecking`, shows a yellow `AlertTriangle` banner with `cards:complianceScore.partialCoverage` (`reporting` / `total`).
- **No tools installed**: when neither Kubescape nor Kyverno is installed and demo mode is off, shows an info prompt with the `cards:complianceScore.installWithMission` button; clicking it calls `startMission({ type: 'deploy', title: 'Install Compliance Tools', ... })` with the compliance install prompt.
- **Loaded**: purple `StatusBadge` cluster chips for clusters with an installed tool (non-demo); an SVG donut gauge (`strokeDasharray="${score}, 100"`) with the percentage in the center; the `getScoreContext(score)` band label and description; per-tool breakdown bars with percentages; and the `ComplianceScoreBreakdownModal`. The gauge is keyboard operable (`role="button"`, `tabIndex={0}`, Enter/Space).
- **Error / refresh / demo**: demo badge, refresh indicator and failure badge come from `useCardLoadingState` through `CardWrapper`.

## Logic & Patterns

- **Score bands**: `getScoreContext` in `web/src/lib/constants/compliance.ts` maps the score to Excellent (>= 90), Good (>= 80), Needs Attention (>= 60), or a below-60 red state with a matching label, description and color. The gauge and per-tool bars independently color green at >= 80, yellow at >= 60 and red below 60.
- **Two-tool fusion**: `buildComplianceScoreSummary` receives `{ kubescapeStatuses, kyvernoStatuses, selectedClusters }` and returns `{ score, breakdown, usingFallback }`. Each breakdown entry is `{ name, value }` (rounded cluster average for Kubescape, compliance-rate percentage for Kyverno).
- **Breakdown modal**: `ComplianceScoreBreakdownModal` receives `{ score, breakdown, kubescapeData, kyvernoData }` where `kubescapeData` carries total/passed/failed controls and framework scores when available, and `kyvernoData` carries aggregated installed-cluster policy totals (`totalPolicies`, `totalViolations`, `enforcingCount`, `auditCount`). The modal's Overview tab reconciles per-tool counts without mixing Kubescape checks and Kyverno violations (#8974); Kubescape and Kyverno tabs show their own detail, including a fallback message when tool data is absent.
- **AI integration**: none directly; the only action is the install-with-mission CTA described above.

## Notes

- **Declarative config divergence**: `web/src/config/cards/compliance-score.ts` declares `dataSource.hook: 'useComplianceScore'` and a three-stat grid (Overall / Security / Reliability percentages), but the shipped component calls `useKubescape` and `useKyverno` and renders the donut gauge plus per-tool breakdown. This page documents the shipped component.
- **Translations**: card title `compliance_score` / `complianceScore` and description live under `web/src/locales/en/cards.json`; the card's UI strings live in the `complianceScore` block of `cards.json` (line 4302), and shared labels come from `CARD_DESCRIPTIONS`, `CARD_UI_STRINGS` and `common`.
- **Tests to read for behavior**: `web/src/components/cards/__tests__/ComplianceCards.test.tsx` has 13 tests across two describes: the card's (loading / "Checking clusters...", install prompt + `startMission`, gauge + per-tool bars + partial-coverage warning, fewer-clusters-reporting warning, modal open from gauge, demo fallback 85% with CIS/NSA/PCI bars) and the modal's (Overview tab reconciliation #8974, Kubescape tab, Kyverno tab, single-tool shape, closed render), plus a barrel-export smoke describe.
- **Demo vs. live**: demo data bypasses cluster badges and the partial-coverage warning, and the loading state reports `isLoading` only while `!scoreHasData`.
