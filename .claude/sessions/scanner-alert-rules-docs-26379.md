# Session notes: scanner/alert-rules-docs-26379

Branch for issue #26379 (Alert Rules card reference page). PR #26392.

- Issue verified against `main` @ `cad806d` (issue text was verified against `1f536df5`; re-checked every anchor before writing, since main moved on the #26377/#26378 merges).
- Anchors re-verified with exact line numbers: `DashboardComponents.tsx:92` (CARD_COMPONENTS direct resolution), `cardRegistry.compliance.ts:128` (alert_rules: AlertRulesCard), `cardMigrationSets.ts:123`, manifest index 8 of 361, `cardTypeKeys.ts:17` (entry 5 of 216), `hooks/useAlerts.ts:54` (the fallback useAlertRules), `contexts/useAlertRules.ts:26` (the real one), `AlertRuleEditor.tsx:52` (CONDITION_TYPES, 6 entries), `alertRulesEngine.ts:562` (evaluators, 11 entries), `types/alerts.ts:81` (AlertRule), `:168` (PRESET_ALERT_RULES, 11 presets), `:336` (formatCondition, 13 cases).
- The locale claim was checked by JSON-parsing every locale file: en has 16 alertRules keys, all 8 non-en locales have 15 and lack `noMatchingRules`.
- The demo-stub third shape: `demoData.ts:451` registers `useAlertRules` with `DEMO_ALERT_RULES` (line 168) whose rows carry `state`/`group` fields the real type lacks - that is where the config's dead `state`/`alertsCount` columns come from.
- `cardRegistry.security.ts:73` maps alert_rules but nothing imports it at runtime; vite.config.ts:167's `cards-security` chunk pattern is its only remaining consumer. Verified via grep.
- Gates run locally (both read-only doc gates, not builds): `check-docs-index-drift.sh` and `check-changelog-fragment.mjs` both pass.
- README slot: between ArgoCDApplicationSets and BenchmarkHero, as the issue prescribed (the table is alphabetical by basename within the components/ block).
