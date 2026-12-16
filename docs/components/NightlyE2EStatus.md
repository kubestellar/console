# NightlyE2EStatus

## Purpose
Pass/fail history of the upstream llm-d nightly end-to-end tests, one row per guide, grouped by platform (OCP, GKE, CKS). Operators use it to see which deployment guides pass upstream, and to tell a broken test from a GPU shortage. The one-line product description is the `nightly_e2e_status` row in `web/src/components/cards/cardDescriptions.ts`.

## Data Sources
- **Primary hook**: `useNightlyE2EData` (`web/src/hooks/useNightlyE2EData.ts`), cache key `nightly-e2e-status`. It refreshes every 5 minutes, or every 2 minutes while a run is in progress.
- **Endpoints**: `GET /api/nightly-e2e/runs`, then `GET /api/public/nightly-e2e/runs` if the first fails. The backend (`pkg/api/handlers/github/nightly_e2e.go` and `nightly_e2e_handler.go`) reads GitHub Actions and caches the result for 5 minutes, or 2 while a run is in progress. On Netlify, `web/netlify/functions/nightly-e2e.mts` serves the data.
- **Local copy**: the last live result with at least one run is kept in `localStorage` (`nightly-e2e-cache`), so the card can draw at once after a reload.
- **Demo data**: `generateDemoNightlyData` (`web/src/lib/llmd/nightlyE2EDemoData.ts`). `demoWhenEmpty` is `true`, so a live response with no runs shows demo data.
- **Support hooks**: `useAIMode` decides whether the summary panel shows; `useCardLoadingState` reports the card state.

## Props / Configuration
| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| (None) | N/A | N/A | The component takes no props. |

## UI States
- **Loading**: a custom skeleton with four tiles, six rows, and a side panel.
- **Failed / demo**: handled by `CardWrapper` from the reported state.
- **Tiles**: Pass Rate (green from 90%, yellow from 70%, red below), Guides, Failing (guides whose latest run failed), and Last Run.
- **Guide rows**: a status icon, the guide's short and full name, up to seven run dots with the newest on the left, and the pass rate with a trend arrow. A link to the workflow appears on hover.
- **Run dots**: green passed, red failed, yellow GPU unavailable, blue running, gray cancelled. Any other result, such as skipped, is also yellow.
- **Run popup**: hovering or focusing a dot shows the result, the image tags, and a View Logs link. Failed runs also get AI Diagnose, which fetches the run logs and starts a troubleshooting mission. It needs an AI key; in demo mode the logs are replaced by a notice.
- **Side panel**: details for the hovered guide. With none hovered, it shows a written summary, or a hint when summaries are off in the AI mode settings.

## Logic & Patterns
- **Runs**: the seven most recent runs of each workflow. Queued runs are left out. A workflow that does not exist upstream returns no runs.
- **Pass rate per guide**: successful runs divided by completed runs, calculated by the backend. Cancelled runs and GPU failures count as not passed.
- **Pass Rate tile**: the same calculation over the runs of all guides together.
- **Trend**: the success rate of the newest three runs against the older ones. A difference of more than 10 points gives an up or down arrow. With fewer than four runs it is steady.
- **GPU unavailable**: a failed run in which a failed step's name contains both "gpu" and "availab".
- **Summary text**: built from fixed rules in `generateNightlySummary` (`NightlyE2EDetailPanel.utils.ts`). No AI model is called.
- **Registration**: card type `nightly_e2e_status` in `web/src/components/cards/cardRegistry.aiml.ts` (lazy-loaded, default width 12), with a config in `web/src/config/cards/nightly-e2e-status.ts`. Placed by the llm-d Benchmarks dashboard (`web/src/config/dashboards/llmd-benchmarks.ts`, route `/llm-d-benchmarks`) as `bench-nightly-1` (12 × 5).

## Notes (Optional)
- **The details panel closes when the mouse leaves the guide list**: moving the pointer from a row to the panel brings the summary back, so the panel's workflow link and run dots cannot be reached with a mouse. Use the dots and the link in the row instead.
- **Two pass rates**: the summary's "average pass rate" is the mean of the guides' rates, while the tile counts all runs together, so they can differ.
- **"At 0%" in the summary**: this means that no guide on the platform passed its latest run. The guides' own pass rates can still be high.
- **Durations and "last pass" times can be wrong**: both use the run's last update time, which GitHub can change months after the run finished. Such a run shows a duration of months and a recent "last pass". The Last Run tile uses the same time.
- **Old runs look current**: the card shows the newest seven runs whatever their age. A workflow that stopped running keeps its last result, so check the run date on GitHub.
- **Failure streaks include cancelled runs**: the streak counts every completed run that did not succeed, while the Fail box leaves out cancelled runs and GPU failures.
- **Tests**: `NightlyE2EStatus.test.tsx`, `NightlyE2EGuideRow.test.tsx`, and `NightlyE2EDetailPanel.test.tsx` in `web/src/components/cards/llmd/__tests__/`, and `web/src/hooks/__tests__/useNightlyE2EData.test.ts`.
