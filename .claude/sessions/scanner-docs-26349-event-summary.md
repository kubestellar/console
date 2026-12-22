# Session: scanner docs-26349-event-summary

- Issue kubestellar/console#26349 (Event Summary card docs, Alerts suite card 5,
  the event family's last undocumented card).
- Verified every anchor against main @ 429111e before writing: registry safeLazy
  import (line 38), mapping (132), chunk preloader (250), default height (302),
  liveDataCards membership (218), manifest index 96 of 361, cardTypeKeys line 30
  (UNIFIED_CARD_TYPE_KEYS entry 45 of 216), migration-set comment (170), ghost
  hook three-site grep (config line 15, migration comment, demoData 472 with
  DEMO_EVENT_SUMMARY at 313), component constants (100/5/5 at lines 11-13),
  useCachedEvents call (60), summary useMemo (92-120), cluster-filter two-layer
  intersection (84-89), useChartFilters via cardHooks barrel, zero-total branch
  (261), prefetch key mismatch (prefetchDashboard.ts 66), alerts dashboard
  placement (alerts.ts 17, autoRefreshInterval 15000), Events dashboard
  exclusion (availableCardTypes line 80), template placement (templates.ts 556),
  cards.json titles/descriptions (280/462), eventSummary i18n block (en 12 keys,
  all 8 non-en locales 11 keys with `others` missing and zero translations),
  ALERTS_STAT_BLOCKS five blocks, EventSummary.test.tsx 6 tests / 209 lines.
- Done-when checklist met: page with Purpose/Data Sources/Props/UI States/Logic
  sections, README row between EventsTimeline and FluxStatus, changelog fragment
  in the same commit, ghost hook + dead stats-grid + LIVE_DATA_CARDS HPA
  contrast + prefetch mismatch + i18n untranslated-state all stated.
- PR opened via hive-open-pr; check-docs-index-drift.sh and
  check-changelog-fragment.mjs cover the gate (CI is the verdict).
