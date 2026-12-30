# Adoption Metrics

This document tracks adoption metrics for KubeStellar Console to provide quantitative evidence of project traction and community growth, supporting CNCF incubation due diligence.

## Overview

CNCF incubation requires demonstrable evidence of adoption, production usage, and community health. This document defines the metrics framework, collection methodology, and current data for KubeStellar Console. Metrics are organized into six categories: web analytics, installation, active usage, community engagement, marketplace activity, and ecosystem integration.

> **Note:** Placeholder values are marked with `_TBD_`. Replace with actual data when available. Snapshot date should be recorded with each update.

**Last updated:** 2026-12-28 (automatable subset via `scripts/collect-adoption-metrics.mjs`; GA4 fields via `scripts/collect-adoption-metrics-ga4.mjs`)

> **Automatable vs owner-only split (#25217, #25288):** the fields reachable
> from public APIs with no maintainer credentials are collected and dated by
> `scripts/collect-adoption-metrics.mjs` (repo counts, contributors, 30-day
> issue/PR counts, marketplace preset and install-mission counts, adopter
> integration counts, Homebrew formula installs). The GA4-defined fields —
> web analytics, the card-interaction row of dashboard engagement, the UX
> funnel stages, and every `ksc_*` event-count row this document names a
> query basis for — are collectable by `scripts/collect-adoption-metrics-ga4.mjs`
> against the property the repo already holds credentials for, scoped to
> `console.kubestellar.io` traffic only — with one deliberate exception: the
> Adopter Nudge Engagement rows below are queried without the hostname
> filter, because the nudge is suppressed on the hosted deployment by design
> (`isNetlifyDeployment` gates its render) and its events can only ever
> carry self-hosted hostnames. Its scheduled trigger landed as
> `.github/workflows/adoption-metrics-ga4.yml` (#25488): weekly Monday
> 08:17 UTC, plus `workflow_dispatch` with a dry-run input, publishing the
> refreshed rows back to this document through a pull request (#25879: `main`
> requires the `build-gate` check on every direct push, so the workflow cannot
> commit to `main` itself; it pushes a dated `adoption-metrics/refresh-*`
> branch and opens the PR, which the required checks then gate). GA4-defined
> rows read `_TBD_`
> until the workflow's first run actually measures them — the collector
> writes only what a query actually measured, never a fabricated zero.
> (The collector's test suite also runs in CI — `pre-merge-gate.yml`'s
> repo-script suites step runs `scripts/__tests__/collect-adoption-metrics-ga4.test.mjs`
> on every PR — but a passing suite pins the collector's logic, not a
> collection run; only an executed workflow fills a `_TBD_` row.)
> Run it by hand with `GA4_SERVICE_ACCOUNT_KEY` + `GA4_PROPERTY_ID` set
> (`workflow_dispatch` on `adoption-metrics-ga4.yml`, or
> `node scripts/collect-adoption-metrics-ga4.mjs --dry-run` locally).** The
> remaining `_TBD_` fields need
> Slack, mailing-list, telemetry or registry-token access and stay with the
> owners: GHCR pull counts (token-gated), Helm OCI pulls and unique pulling
> IPs (not exposed by any public API), and every telemetry/community
> channel field. The `kubestellar/console` Docker Hub row keeps its
> placeholder for a different reason: that repository does not exist on
> Docker Hub (the published image is `ghcr.io/kubestellar/console`), so there
> is no public number to record. Median response/close/merge times, the
> external-contributor share, and the new-contributor count need per-item or
> per-author API walks and are collected by the script's own runs, not
> hand-entered.

---

## 1. Web Analytics (GA4)

The hosted console at [console.kubestellar.io](https://console.kubestellar.io) uses Google Analytics 4 for anonymous, privacy-respecting usage telemetry.

| Metric | Period | Value |
|--------|--------|-------|
| Page views | Last 30 days | 1,371 |
| Unique visitors | Last 30 days | 190 |
| Average session duration | Last 30 days | 6m 22s |
| Returning visitors (%) | Last 30 days | _TBD_ |
| Top pages by views | Last 30 days | / (252), /clusters (143), /deploy (75), /cluster-admin (71), /arcade (68) |

### Geographic Distribution

| Region | Visitors (%) |
|--------|-------------|
| North America | 0% |
| Europe | 0% |
| Asia-Pacific | 0% |
| Other | 100% |

### Traffic Sources

| Source | Sessions (%) |
|--------|-------------|
| Direct | 39% |
| Organic search | 24.7% |
| Referral (GitHub, CNCF) | 8.5% |
| Social | 27.8% |

---

## 2. Installation Metrics

### Helm Chart Downloads

KubeStellar Console is distributed via OCI-compatible Helm chart registry.

| Metric | Period | Value |
|--------|--------|-------|
| Total Helm chart pulls | All time | _TBD_ |
| Helm chart pulls | Last 30 days | _TBD_ |
| Unique pulling IPs | Last 30 days | _TBD_ |

### Container Image Pulls

| Image | Registry | Total Pulls | Last 30 Days |
|-------|----------|-------------|--------------|
| `kubestellar/console` | Docker Hub | _TBD_ | _TBD_ |
| `ghcr.io/kubestellar/console` | GitHub Container Registry | _TBD_ | _TBD_ |

### Homebrew Formula Installs

Installs of the [kubestellar/homebrew-tap](https://github.com/kubestellar/homebrew-tap) formulas, from Homebrew's public per-formula analytics (no credentials; snapshot dated on the Last updated line above):

| Formula | 30d installs | 90d installs | 365d installs |
|---------|--------------|--------------|---------------|
| `kubestellar/tap/kc-agent` | 49 | 276 | 464 |
| `kubestellar/tap/kubestellar-ops` | 6 | 12 | 50 |
| `kubestellar/tap/kubestellar-deploy` | 5 | 12 | 45 |

> Pre-rename formula names the 365d window still records install attempts against (`kubestellar/tap/kkc-agent` 11, `kubestellar/tap/kubectl-claude` 4, `kubestellar/tap/klaude-deploy` 2, `kubestellar/tap/klaude-ops` 1, `kubestellar/tap/klaude` 1): failed `brew install`s from users following stale docs, not live formulas. The renames landed 2026-01-28 ([homebrew-tap#2](https://github.com/kubestellar/homebrew-tap/pull/2)); the migration guide is [kubestellar-mcp's HOMEBREW.md](https://github.com/kubestellar/kubestellar-mcp/blob/main/docs/HOMEBREW.md).

### Installation Methods

| Method | Estimated Usage (%) |
|--------|-------------------|
| Helm chart | _TBD_ |
| Docker / Podman | _TBD_ |
| Homebrew (`kubestellar/tap/kc-agent`) | _TBD_ (raw counts above; no total-installs denominator exists) |
| Local development (`start-dev.sh`) | _TBD_ |
| Hosted (console.kubestellar.io) | _TBD_ |

---

## 3. Active Usage

These metrics reflect live usage of the console across self-hosted and hosted deployments.

### Cluster Connections

| Metric | Period | Value |
|--------|--------|-------|
| Total clusters connected | Last 30 days | _TBD_ |
| Unique kubeconfig contexts discovered | Last 30 days | _TBD_ |
| Average clusters per user | Last 30 days | _TBD_ |
| Multi-cluster users (≥ 2 clusters) | Last 30 days | _TBD_ |

### Dashboard Engagement

| Metric | Period | Value |
|--------|--------|-------|
| Dashboard loads | Last 30 days | 108 |
| Card interactions (expand, drill-down) | Last 30 days | 188 |
| Average cards per dashboard | Last 30 days | _TBD_ |
| AI chat sessions initiated | Last 30 days | 0 |

> **GA4 event mapping.** Fields in the next two tables that carry a GA4 event column are queryable directly from the GA4 property for console.kubestellar.io; the event emitters live in `web/src/lib/analytics-events/` (`agent.ts` for agent connect and AI chat sessions, `missions.ts` for missions and the knowledge base, `marketplace.ts` for marketplace installs and reviews, `engagement.ts` for the adopter nudge and post-connect actions). Of the Dashboard Engagement fields above, `scripts/collect-adoption-metrics-ga4.mjs` fills Card interactions from `ksc_card_expanded` + `ksc_drill_down_opened`, Dashboard loads from `ksc_dashboard_loaded` (one event per dashboard render, carrying `card_count`), Average cards per dashboard from the event-count-weighted mean of that same `card_count`, and AI chat sessions initiated from `ksc_chat_session_started` (one event per conversation, fired on its first user message). These rows keep `_TBD_` until a collection run actually measures them — the collector writes only what a query actually measured. The first scheduled run (2026-12-14) failed at module resolution (#25838, fixed in #25839); the 2026-12-15 run measured 33 GA4 fields plus the public-API arm's 4 and was blocked only at the publish push (GH006, #25879), whose PR-publish fix landed the same day (#25880). See the Cadence status note below the Update Cadence section and #25288 for the cadence history. The UX Funnel table above is the same mechanism applied to per-user event sequences.

> **Custom-dimension registration caveat (2026-12-15):** two rows in these tables cannot fill today, because their query-basis event parameters are not registered as custom dimensions in the GA4 property: `card_count` (the `ksc_dashboard_loaded` parameter behind "Average cards per dashboard") and `title` (the `ksc_fixer_imported` parameter behind "Top imported fixers"). The Data API rejects `customEvent:card_count` and `customEvent:title` as invalid dimensions (the 2026-12-15 run's log shows both rejections), while parameters that ARE registered rank fine in the same run (`mission_type` behind "Most popular missions") - the gap is property-side registration, not missing emission (`emitDashboardLoaded` sends `card_count`; `emitFixerImported` sends `title`). Until an owner registers the two parameters under the property's Admin → Custom definitions (an owner-only property-settings action; `error_category` shows the same registration working for `ga4-error-monitor.yml`), both rows stay `_TBD_` on every refresh no matter how many runs execute. The same class may apply to the two #26722 diagnosis rows ("Mission errors by error code", "Mission starts by provider"): their parameters (`error_code` on `ksc_mission_error`, `agent_provider` on `ksc_mission_started`) are sent by the emitters but their registration status is unverified, so if the first refresh that carries them logs the same Data-API dimension rejection, the registration step for them belongs beside the `card_count`/`title` pair in the same owner-only action (#25980's companion-registration visit).

### UX Funnel (landing → agent connect → first mission)

The conversion funnel for the product's core path: land on the console, connect a kc-agent,
run and complete a first mission. Each stage is a GA4 event already emitted by the frontend
(see `web/src/lib/analytics-events/`); conversion is measured per user over a rolling window,
not per event volume. The `ksc_*` events are custom events sent by the console's opt-in
analytics.

One caveat that shapes stage 1: analytics is consent-gated on first user interaction. The
gtag config sets `send_page_view: false` (`analytics-providers.ts`) and the engine emits the
first `page_view` from the `onFirstInteraction` callback (`analytics-engine.ts`), so a
`page_view` on `/` counts a user who landed AND interacted (mousedown, keydown, scroll,
touchstart or click), not a raw page load. All four stages therefore share the same
engaged-only baseline, which keeps the funnel internally consistent: every `ksc_*` event
also passes through the interaction gate. Raw (un-interacted) landing traffic is visible
only in the hosting layer (Netlify request logs), not in GA4, so any comparison between the
two will diverge by design.

A second caveat splits the table into two populations, not one denominator. Stages 1, 3
and 4 filter `hostname = console.kubestellar.io`, so they measure hosted traffic (plus any
self-hosted deployment that reports that hostname — none is known). Stage 2 (agent connect)
is structurally impossible on the hosted console: the hosted deployment suppresses local
agent connections entirely (`isNetlifyDeployment` in `demoMode.ts` →
`useLocalAgent.manager.ts` skips `checkAgent` via `isLocalAgentSuppressed()`, and
`network.ts` disables the agent URLs), so `ksc_agent_connected` can only ever arrive from
self-hosted traffic. Since issue #26315 the stage-2 query drops the hostname filter (the
same deliberate omission the Adopter Nudge Engagement rows make for their self-hosted-only
events), so the stage now measures `ksc_agent_connected` across all hostnames and its row
is the funnel's self-hosted half. A stage-2 zero after that widening is a real measurement
of "no self-hosted deployment connected an agent in the window", not an artifact of the
filter. The split remains: stages 1/3/4 are hosted-only, stage 2 is all-hostnames, and the
two halves must not be combined into a hosted-only conversion rate — each stage's
population is named in its row below.

| Funnel stage | Query basis (GA4 event + parameter) | Value |
|--------------|-------------------------------------|-------|
| 1. Landing: users reaching the console | `page_view` on `/` (distinct users; hosted hostname only; first emitted on interaction, see caveat above) | 178 |
| 2. Agent connect: users with ≥ 1 `ksc_agent_connected` | `ksc_agent_connected` (distinct users; all hostnames — self-hosted half, see caveat above; params `agent_version`, `cluster_count`) | 6 |
| 3. First mission started | `ksc_mission_started` (distinct users; hosted hostname only; params `mission_type`, `agent_provider`) | 4 |
| 4. First mission completed | `ksc_mission_completed` (distinct users; hosted hostname only; params `mission_type`, `duration_sec`) | 0 |

Derived conversion rates (fill alongside the table):

| Stage transition | Definition |
|------------------|------------|
| Landing → Agent connect | stage 2 users / stage 1 users |
| Agent connect → First mission | stage 3 users / stage 2 users |
| First mission → First completion | stage 4 users / stage 3 users |
| End-to-end | stage 4 users / stage 1 users |

> **Fill mechanics.** Each stage is one GA4 exploration (or Data API `runReport`) filtered to
> the event name, counting distinct users, over the same date range. The values are `_TBD_`
> until someone with GA4 access fills them; the structure follows the same pattern as the
> event-mapped tables below. `ksc_agent_disconnected` is intentionally not a funnel stage:
> it measures churn after connect, not conversion. Drop-off diagnosis per stage uses the
> event parameters (`cluster_count` on connect, `mission_type` on start, `duration_sec` on
> completion) rather than additional funnel rows.

### Adopter Nudge Engagement

The in-product adoption ask: after 3 days with kc-agent connected, self-hosted users see the Adopter Nudge prompting them to add their organization to ADOPTERS.md. It is the project's only in-product adoption ask, and it is self-hosted only by design (`isNetlifyDeployment` suppresses it on the hosted demo), so the GA4 property sees these events only from self-hosted traffic.

| Metric | Period | Value | GA4 event |
|--------|--------|-------|-----------|
| Adopter nudge shown | Last 30 days | 3 | `ksc_adopter_nudge_shown` |
| Adopter nudge actioned (add org) | Last 30 days | 0 | `ksc_adopter_nudge_actioned` (param `action: add_org`) |
| Nudge conversion rate (%) | Last 30 days | 0% | derived: actioned / shown |

### Mission Completions

| Metric | Period | Value | GA4 event |
|--------|--------|-------|-----------|
| Total missions started | Last 30 days | 4 | `ksc_mission_started` |
| Total missions completed | Last 30 days | 0 | `ksc_mission_completed` |
| Completion rate (%) | Last 30 days | 0% | derived: completed / started |
| Most popular missions (top 5) | Last 30 days | custom (2), deploy (1), troubleshoot (1) | `ksc_mission_started` by `mission_type` |
| Mission errors | Last 30 days | 2 | `ksc_mission_error` (by `error_code`) |
| Mission errors by error code (top 5) | Last 30 days | _TBD_ | `ksc_mission_error` by `error_code` |
| Mission starts by provider (top 5) | Last 30 days | _TBD_ | `ksc_mission_started` by `agent_provider` |

### GitOps Guided Missions

GitOps RFC Track 3's guided-mission launchers (#25992): every degraded Flux or Argo CD row offers a read-only troubleshoot mission. These rows measure whether operators use them — the milestone's Phase 4 exit criterion "maintainers have metrics showing real usage".

| Metric | Period | Value | GA4 event |
|--------|--------|-------|-----------|
| GitOps missions launched | Last 30 days | 0 | `ksc_gitops_mission_launched` |
| By failure family | Last 30 days | _TBD_ | `ksc_gitops_mission_launched` by `failure_family` |
| By controller kind | Last 30 days | _TBD_ | `ksc_gitops_mission_launched` by `controller_kind` |

### Knowledge Base Engagement

Fixers imported from [console-kb](https://github.com/kubestellar/console-kb) and the fixer browser. These events measure the KB adoption flywheel directly: how many users find and import proven fixes instead of re-prompting.

| Metric | Period | Value | GA4 event |
|--------|--------|-------|-----------|
| Fixers viewed | Last 30 days | 2 | `ksc_fixer_viewed` |
| Fixers imported | Last 30 days | 0 | `ksc_fixer_imported` |
| Fixer import errors | Last 30 days | 0 | `ksc_fixer_import_error` |
| Fixer links copied | Last 30 days | 0 | `ksc_fixer_link_copied` |
| Top imported fixers (top 5) | Last 30 days | _TBD_ | `ksc_fixer_imported` by `title` |
| Fixer searches run | Last 30 days | 0 | `ksc_fixer_search` |

---

## 4. Community Engagement

### GitHub Metrics

| Metric | Value |
|--------|-------|
| Stars | 156 |
| Forks | 138 |
| Watchers | 0 |
| Total contributors | 92 |
| New contributors (last 90 days) | 17 |

### Issue Velocity

| Metric | Period | Value |
|--------|--------|-------|
| Issues opened | Last 30 days | 185 |
| Issues closed | Last 30 days | 196 |
| Median time to first response | Last 30 days | _TBD_ |
| Median time to close | Last 30 days | 0.9h |

### Pull Request Activity

| Metric | Period | Value |
|--------|--------|-------|
| PRs opened | Last 30 days | 269 |
| PRs merged | Last 30 days | 256 |
| Median time to merge | Last 30 days | _TBD_ |
| External contributor PRs (%) | Last 30 days | 100% |

### Community Channels

| Channel | Members/Subscribers |
|---------|-------------------|
| CNCF Slack `#kubestellar-dev` | _TBD_ |
| Mailing list subscribers | _TBD_ |
| Community meeting attendees (avg) | _TBD_ |

---

## 5. Marketplace Activity

The KubeStellar Marketplace provides guided install missions for CNCF and open-source projects.

### Preset & Mission Catalog

| Metric | Value | GA4 event |
|--------|-------|-----------|
| Total marketplace presets | 72 | - (count from `registry.json`) |
| Total install missions | 276 | - (count from console-kb `fixes/index.json`) |
| CNCF project integrations | 12 | - (count from ADOPTERS.md) |
| Non-CNCF project integrations | 2 | - (count from ADOPTERS.md) |

### Marketplace Engagement

| Metric | Period | Value | GA4 event |
|--------|--------|-------|-----------|
| Marketplace installs | Last 30 days | 0 | `ksc_marketplace_install` |
| Marketplace install failures | Last 30 days | 14 | `ksc_marketplace_install_failed` |
| Marketplace items viewed | Last 30 days | n/a (no emitter: the marketplace grid has no item-detail view, so no "viewed" moment exists to count; `emitMarketplaceItemViewed` is exported but unwired) | `ksc_marketplace_item_viewed` |
| Marketplace reviews submitted | Last 30 days | n/a (no reachable emitter: `emitMarketplaceReviewSubmitted`'s only call sites live in the marketplace v2 community-review panel (#19988), which no route renders, so the event cannot fire; queries against it return nothing and must not be read as zero engagement) | `ksc_marketplace_review_submitted` |

### Adoption by Upstream Projects

Projects that have endorsed or integrated KubeStellar Console missions:

| Project | CNCF Maturity | Upstream Issue/PR | Status |
|---------|--------------|-------------------|--------|
| Open Cluster Management | Sandbox | — | Active |
| Notary Project / Ratify | Incubating | — | Active |
| OpenCost | Sandbox | [opencost/opencost#3649](https://github.com/opencost/opencost/issues/3649) | Endorsed |
| KitOps | Sandbox | [kitops-ml/kitops#1115](https://github.com/kitops-ml/kitops/issues/1115) | Endorsed |
| Submariner | Sandbox | [submariner-io/submariner#3907](https://github.com/submariner-io/submariner/issues/3907) | Endorsed |
| Microcks | Sandbox | [microcks/community#125](https://github.com/microcks/community/pull/125) | Contributed |
| kcp | Sandbox | [kcp-dev/kcp#3923](https://github.com/kcp-dev/kcp/issues/3923) | Engaged |
| Knative | Graduated | [knative/serving#16475](https://github.com/knative/serving/issues/16475) | Engaged |

> See [ADOPTERS.md](../ADOPTERS.md) for the full adopter list.

### Community Contributions

| Metric | Value | Source |
|--------|-------|--------|
| Community-contributed presets | _TBD_ | - (count from console-kb `fixes/index.json` `author` field, excluding generated authors) |
| Community-contributed missions | _TBD_ | - (same count, mission files) |
| External preset downloads | _TBD_ | - (no public source; owner-only) |

> The `author` field of `fixes/index.json` distinguishes generated seed content (e.g. `KubeStellar Bot`) from community-contributed fixes. The community/generation split is the KB flywheel's health metric: it shows whether real users are turning their solved problems into shared fixes, which is the adoption behavior the knowledge base exists to create.

---

## 6. Ecosystem Integration

### Supported Kubernetes Distributions

| Distribution | Tested | Status |
|-------------|--------|--------|
| Vanilla Kubernetes | Yes | _TBD_ |
| OpenShift | _TBD_ | _TBD_ |
| EKS | _TBD_ | _TBD_ |
| GKE | _TBD_ | _TBD_ |
| AKS | _TBD_ | _TBD_ |
| k3s / k3d | _TBD_ | _TBD_ |
| Kind | Yes | _TBD_ |

### AI/LLM Provider Integrations

| Provider | Status |
|----------|--------|
| Claude (Anthropic) | Supported |
| OpenAI | Supported |
| Gemini (Google) | Supported |

---

## Methodology

### Data Collection

| Category | Source | Collection Method |
|----------|--------|------------------|
| Web analytics | GA4 | Automatic (console.kubestellar.io) |
| Installation | Registry APIs | Docker Hub API, GHCR API, Helm OCI registry |
| Active usage | Application telemetry | Aggregate, anonymous counters (opt-in) |
| Community | GitHub API | Public repository metrics |
| Marketplace | Internal catalog | Preset/mission registry counts |

### Privacy Considerations

- **No PII is collected.** All usage telemetry is anonymous and aggregate.
- Web analytics use GA4 with IP anonymization enabled.
- Self-hosted deployments do not phone home — usage metrics from self-hosted instances are not collected unless the operator explicitly opts in.
- Community metrics are derived from public GitHub data only.
- All data collection complies with the [KubeStellar Privacy Policy](https://kubestellar.io/privacy) and CNCF guidelines.

### Update Cadence

This document should be updated:
- **Monthly** for web analytics and installation metrics
- **Quarterly** for community engagement and marketplace activity
- **Before each CNCF review milestone** with a comprehensive snapshot

> **Cadence status (2026-12-15):** both arms are now scheduled —
> `.github/workflows/adoption-metrics-ga4.yml` (#25488) runs the public-API
> collector first and the GA4 collector second, weekly Monday 08:17 UTC
> (the doc's "Last 30 days" rolling windows make a weekly refresh
> finer-grained than the monthly target above), publishing the measured
> rows from both arms back to this document in one PR (#25879: `main` is
> protected behind the required `build-gate` check, so the workflow opens a
> pull request per refresh instead of pushing `main` directly; rows read
> `_TBD_` until a run actually measures them). The public-API arm
> (`collect-adoption-metrics.mjs`) had no scheduled trigger until
> [#25749](https://github.com/kubestellar/console/issues/25749) landed its
> step: it ran exactly twice, both times by hand and both folded into
> unrelated PR sessions (2026-12-05, #25276; 2026-12-08, inside #25582's
> gate-fix PR, which is where the 2026-12-08 `Last updated` date came
> from). The step runs ahead of the GA4 step so the `Last updated` line's
> two-arm attribution survives (the public collector's `setLastUpdated`
> writes the single-arm form; the GA4 collector's rewrites it to the
> two-arm form).

### Automation

Where possible, metrics should be collected via automated scripts:
- GitHub metrics: GitHub REST/GraphQL API
- Container pulls: Docker Hub API (`/v2/repositories/{namespace}/{name}/`)
- Public-API fields (repo counts, contributors, issue/PR velocity, Homebrew formula installs, marketplace/KB raw counts): `scripts/collect-adoption-metrics.mjs` — **Scheduled:** `adoption-metrics-ga4.yml` runs it first, ahead of the GA4 collector, weekly Monday 08:17 UTC and on `workflow_dispatch` (dry-run input), so the `Last updated` line keeps its two-arm attribution (#25749; previously run by hand only — twice, folded into unrelated PR sessions)
- GA4: Google Analytics Data API (v1), querying the `ksc_*` events listed in the GA4 event columns above — implemented by `scripts/collect-adoption-metrics-ga4.mjs` (`GA4_SERVICE_ACCOUNT_KEY` + `GA4_PROPERTY_ID`, production hostname only). **Scheduled:** `adoption-metrics-ga4.yml` runs the collector weekly Monday 08:17 UTC and on `workflow_dispatch` (dry-run input), publishing the refreshed rows back to this document through the refresh PR (#25879; see the Cadence status note above and #25488)

### GA4 Event Inventory

Every `ksc_*` event referenced in this document is emitted by the console frontend, with two exceptions named in their own rows below (`ksc_marketplace_item_viewed`, whose emitter is unwired, and `ksc_marketplace_review_submitted`, whose emitter's only call sites live in the never-rendered marketplace v2 review panel); the emitters live in `web/src/lib/analytics-events/`. When pulling numbers from the GA4 property, filter by event name and (where noted) the parameter named in the table row:

| Event | Emitter file | Purpose |
|-------|--------------|---------|
| `ksc_mission_started` | `missions.ts` | AI mission started (`mission_type`, `agent_provider`) |
| `ksc_mission_completed` | `missions.ts` | AI mission finished (`mission_type`, `duration_sec`) |
| `ksc_mission_error` | `missions.ts` | Mission failed (`error_code`) |
| `ksc_mission_rated` | `missions.ts` | User rating submitted |
| `ksc_fixer_search` | `missions.ts` | KB fixer search started |
| `ksc_fixer_viewed` | `missions.ts` | KB fixer detail viewed (`title`, `cncf_project`) |
| `ksc_fixer_imported` | `missions.ts` | KB fixer imported into Console (`title`, `cncf_project`) |
| `ksc_fixer_import_error` | `missions.ts` | KB fixer import failed (`error_count`) |
| `ksc_fixer_link_copied` | `missions.ts` | KB fixer share link copied |
| `ksc_marketplace_install` | `marketplace.ts` | Marketplace item installed (`item_type`, `item_name`) |
| `ksc_marketplace_install_failed` | `marketplace.ts` | Marketplace install failed |
| `ksc_marketplace_item_viewed` | `marketplace.ts` | Marketplace item viewed (**no live emitter**): `emitMarketplaceItemViewed` has never been called from a component (the marketplace grid has no item-detail surface); queries against it return nothing and must not be read as zero engagement |
| `ksc_marketplace_review_submitted` | `marketplace.ts` | Marketplace review submitted (**no reachable emitter**): `emitMarketplaceReviewSubmitted`'s only call sites live in the marketplace v2 community-review panel (#19988), which no route renders, so the event cannot fire; queries against it return nothing and must not be read as zero engagement |
| `ksc_dashboard_loaded` | `dashboard.ts` | Console dashboard rendered (`dashboard_id`, `card_count`, `is_custom`); one per load, held until the analytics interaction gate opens so direct landings count |
| `ksc_chat_session_started` | `agent.ts` | AI chat conversation initiated (`surface`, `provider`); one per conversation. `provider` is the provider in use on the Stellar panel; the card chats have no provider selection and send the placeholder `card` |

The full emitter list (auth, cards, dashboards, settings, feedback, admin) is indexed by `web/src/lib/analytics-events/index.ts`; events not listed here have no adoption-metrics field yet and should be added to this document when one is defined.

---

## References

- [CNCF Incubation Criteria](https://github.com/cncf/toc/blob/main/process/graduation_criteria.md)
- [CNCF Due Diligence Guidelines](https://github.com/cncf/toc/blob/main/process/due-diligence-guidelines.md)
- [KubeStellar Console Adopters](../ADOPTERS.md)
- [KubeStellar Community](COMMUNITY.md)
