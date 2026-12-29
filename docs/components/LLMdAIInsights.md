# LLMdAIInsights

## Purpose

Use **llm-d AI Insights** to read a rule-based assessment of the selected llm-d stack's health and capacity, and to ask follow-up questions in a small chat box at the bottom of the card. The card generates its insights from the stack object the stack selector provides, so it needs a selected stack (or demo mode) to show anything, and it never makes a network request of its own: no LLM backend, no metrics fetch. The one-line catalog description lives in `cardDescriptions.ts` (`llmd_ai_insights` row).

The card appears on the [llm-d Monitoring dashboard](../../web/src/config/dashboards/llmd-monitoring.ts) (card ID `mon-ai-insights-1`, 6 × 5, titled "AI Insights") and the [AI/ML Workloads dashboard](../../web/src/config/dashboards/ai-ml.ts) (card ID `llmd-ai-insights-1`, 6 × 4, also titled "AI Insights").

## Data Sources

- **Primary context**: `useOptionalStack` (from [StackContext](../../web/src/contexts/StackContext.tsx)) - the selected `LLMdStack` and its `isRefreshing` flag. No stack selected and no demo mode means the card shows its empty state.
- **Insights**: [`generateStackInsights(stack, t)`](../../web/src/components/cards/llmd/LLMdAIInsights.utils.ts) - a rule engine over the stack's own fields (status, gateway component, autoscaler, replica readiness, prefill/decode ratio). Each returned `AIInsight` carries a `type` (`optimization` / `anomaly` / `capacity` / `performance`), a `severity` (`info` / `warning` / `critical`), a recommendation, and an optional metrics record; the type is defined in [mockData.ts](../../web/src/lib/llmd/mockData.ts) (`AIInsight`, line 364). This is not a model call: every title, description, and recommendation is a literal string chosen by a threshold rule.
- **Demo mode**: `useCardDemoState({ requires: 'stack' })` (from [CardDataContext](../../web/src/components/cards/CardDataContext.tsx)); with no stack selected, `shouldUseDemoData` is true and insights come from `generateAIInsights()` in [mockData.ts](../../web/src/lib/llmd/mockData.ts) (line 375), a fixed four-insight demo set. The card reports `showDemoBadge` to the wrapper via `useReportCardDataState` so the shared demo badge renders.
- **Chat**: `buildChatResponse(userMessage, stack, shouldUseDemoData)` (same utils file) - a keyword matcher over the user's message, not a model call. Demo mode returns one of four canned responses (matched on "scale", "cache", "performance", else a default); a live stack composes a response from its own fields (autoscaler, prefill/decode counts, status). The visible delay before the reply is a fixed `PROGRESS_SIMULATION_MS = 800` timer ([network.ts](../../web/src/lib/constants/network.ts), line 278).
- **Provider priority**: selected stack (live rules) → demo data (no stack selected).

## Props / Configuration

| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| (None) | N/A | N/A | The component takes no props. All state comes from context: the selected stack, demo mode, and expanded mode. |

Local state: `expandedId` (which insight card is accordion-open; one at a time), `chatInput`, `chatHistory` (capped display, see below), and `isGenerating` (the simulated chat delay).

## UI States

- **Empty, no stack selected**: a centered `Settings2` icon with the `llmdAIInsights.selectStackToSee` string ("Select a stack to see insights"); the branch keys off the demo-state `reason === 'stack-not-selected'`.
- **Empty with a stack, no rules fired**: same layout with `llmdAIInsights.noInsightsAvailable` ("No insights available"). A healthy stack with nothing else to say instead fires the "Stack Operating Normally" insight, so this state means the rules genuinely produced nothing.
- **Insight list**: one `InsightCard` per insight ([LLMdAIInsights.InsightCard.tsx](../../web/src/components/cards/llmd/LLMdAIInsights.InsightCard.tsx)), severity-colored (`SEVERITY_COLORS`: info blue, warning yellow, critical red) with a type icon (`optimization: Lightbulb`, `anomaly: AlertTriangle`, `capacity: Gauge`, `performance: TrendingUp`). Clicking one expands it in place (keyboard-activable via `clickableCardKeyboardProps`, `aria-expanded`); the expanded body shows the recommendation, a `StatGrid` of the insight's metrics, and the timestamp.
- **Expanded card mode**: `useCardExpanded` (from [CardWrapper](../../web/src/components/cards/CardWrapper.tsx)) switches the list to a 2-column grid.
- **Header**: `Brain` icon and `llmdAIInsights.aiInsights` label; insight counts (total, plus warning and critical counts with an `AlertTriangle` when above zero); a purple `StatusBadge` naming the selected stack when live; the shared demo badge when `showDemoBadge`.
- **Chat box**: `llmdAIInsights.askAboutStack` label ("Ask about your stack"), history capped to the last 4 messages, a `Loader2` spinner with `llmdAIInsights.thinking` while the simulated delay runs, and the `llmdAIInsights.scalePlaceholder` placeholder ("e.g., How should I scale my prefill servers?"). A successful reply toasts `llmdAIInsights.chatSubmitted`; a failure toasts the `llmdAIInsights.chatError` message (an English inline `defaultValue`, since the key is absent from the English cards.json) and pushes the error text into the history as the reply.

## Logic & Patterns

- **Rule engine** (`generateStackInsights`): the rules fire in order - stack status (`degraded` → warning anomaly, `unhealthy` → critical anomaly), missing gateway (warning capacity), no autoscaler (info optimization) or autoscaler headroom under 20% (warning capacity), replicas not ready (warning below 50% ready, critical at 50% and under), prefill/decode ratio above 3 or below 0.5 (info optimization, else an info performance "balanced" insight), and a disaggregation opportunity for unified stacks with 4+ replicas. A healthy stack that fired nothing gets the "Stack Operating Normally" performance insight. Rule strings go through the `t` translate function when provided (the card passes its own), with English literals as the fallback.
- **Chat simulation** (`buildChatResponse`): three keyword families in live mode - "scale"/"replica", "disaggregat"/"prefill"/"decode", "health"/"status" - each composing its reply from the selected stack's fields, with a default prompt listing what it can answer. With no stack selected at all, the reply says so.
- **Chat lifecycle**: submit is ignored while `isGenerating` or with blank input; the timer is cleared on unmount via a `chatTimerRef` cleanup effect; the toast fires only on success, and the catch branch covers the (currently unreachable) rejection path.
- **Counts**: `insightCounts` derives total / warning / critical from the current insight array on every render; no history is kept.
- **Registration**: card type `llmd_ai_insights` in [cardRegistry.aiml.ts](../../web/src/components/cards/cardRegistry.aiml.ts) (line 120, `safeLazy` import from the `./llmd/monitor` bundle at line 226, `defaultWidths: 6` at line 276); title "llm-d AI Insights" in [cardTitles.ts](../../web/src/components/cards/cardTitles.ts) (line 225); manifest `cardTypes` index **199 of 364** in [card-registry-manifest.json](../../web/src/components/cards/card-registry-manifest.json).

## Notes

- **This is not an LLM backend**: insights are rules over the stack object and chat replies are canned strings composed from it. The catalog description says "AI-generated insights", but the implementation is deterministic; nothing here calls a model service, and a reader looking for one will not find it.
- **Demo badge rule**: the card passes `showDemoBadge` (not `shouldUseDemoData`) to `useReportCardDataState`, so a selected demo stack during global demo mode shows the badge, while a selected live stack in demo mode does not - the same convention [KVCacheMonitor](KVCacheMonitor.md) records for the suite.
- **i18n**: the English `llmdAIInsights` block in [en/cards.json](../../web/src/locales/en/cards.json) has 24 keys; `de`, `es`, and `zh` each carry 22, byte-identical to English, with `thinking` and `chatSubmitted` missing everywhere; `chatError` exists only as the inline `defaultValue` in the component. Recorded per the suite-wide i18n gap, not fixed here.
- **Tests**: [LLMdAIInsights.test.tsx](../../web/src/components/cards/llmd/__tests__/LLMdAIInsights.test.tsx) - renders without crashing, and a chat submit fires the success toast after the (mocked 1 ms) delay.
