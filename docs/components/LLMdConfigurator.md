# llm-d Configurator

## Purpose

Use **Configurator** on the [AI/ML Workloads dashboard](../../web/src/config/dashboards/ai-ml.ts) to choose an llm-d preset, adjust its parameters, and copy a `ModelService` YAML manifest. The card generates the YAML in the browser without a backend request. It requires no selected stack and does not apply changes to a cluster.

For example, select **Prefill/Decode Disaggregation** and move `prefillReplicas` from 3 to 4. Under **Generated Config**, `spec.config.prefillReplicas` changes to 4 while `decodeReplicas` stays at 2. Copy the YAML before switching presets, since selecting a preset clears your edits.

## Data Sources

[`getConfiguratorPresets()`](../../web/src/lib/llmd/mockData.ts) supplies four built-in presets for scheduling, prefill/decode disaggregation, expert parallelism, and autoscaling. Each `ConfiguratorPreset` includes parameter defaults and expected changes in time to first token (TTFT), throughput, and cost. These estimates are fixed for each preset. Editing parameters updates the YAML but leaves the estimates unchanged.

## Props / Configuration

[`LLMdConfigurator`](../../web/src/components/cards/llmd/LLMdConfigurator.tsx) takes no props. The [AI/ML registry](../../web/src/components/cards/cardRegistry.aiml.ts) maps `llmd_configurator` to this component. The dashboard places it in a 4 × 4 slot with ID `llmd-configurator-1`. See [cardTitles.ts](../../web/src/components/cards/cardTitles.ts) and [cardDescriptions.ts](../../web/src/components/cards/cardDescriptions.ts) for its catalog title and description.

| Local state | Initial value | Purpose |
| :--- | :--- | :--- |
| `selectedPresetId` | First preset ID (`intelligent-scheduling`) or an empty string | Selects the parameters and impact estimates to display. |
| `customParams` | `{}` | Stores overrides by parameter name for the current selection. |
| `copied` | `false` | Controls the temporary **Copied** label and check mark. |

## UI States

- **Preset selected.** A ring and check mark identify the active preset. Boolean values use toggles, numbers with both bounds use sliders, and strings are read-only.
- **No presets.** The card passes `presets.length > 0` to `useCardLoadingState` as `hasAnyData`. An empty list shows “No configurator presets available”.
- **Demo indicator.** [`useCardDemoState({ requires: 'none' })`](../../web/src/components/cards/CardDataContext.tsx) marks the preset data as demo data even when global demo mode is off. The card passes `showDemoBadge` to `useCardLoadingState` as `isDemoData` for the [card wrapper](../../web/src/components/cards/cardDisplayState.ts).

## Logic & Patterns

- `handleParamChange` updates one entry in `customParams`. For each parameter, `currentParams` uses the override when defined, preserving values such as `false` and `0`.
- `useMemo` builds the `llmd.io/v1alpha1` manifest with `kind: ModelService` and `metadata.name: my-llm-service`. The selected ID goes in `spec.preset` and the resolved values go in `spec.config`.
- **Copy** calls [`copyToClipboard(yamlConfig)`](../../web/src/lib/clipboard.ts) and immediately shows **Copied** for two seconds ([`UI_FEEDBACK_TIMEOUT_MS`](../../web/src/lib/constants/network.ts)). The button updates without waiting for the clipboard result.

## Tests

[LLMdConfigurator.test.tsx](../../web/src/components/cards/llmd/__tests__/LLMdConfigurator.test.tsx) checks that the card renders with mocked demo and loading state. To check parameter changes manually, use the replica example above, then select the same preset again and verify that `prefillReplicas` returns to 3.
