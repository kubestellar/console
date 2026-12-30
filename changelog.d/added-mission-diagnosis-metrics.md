- The weekly adoption-metrics refresh gains the two mission-funnel
  diagnosis rows the v0.4 exit box's action half needs (issue #26722):
  "Mission errors by error code (top 5)" ranks `ksc_mission_error` by
  its `error_code` parameter and "Mission starts by provider (top 5)"
  ranks `ksc_mission_started` by `agent_provider`, both through the
  same ranked-collector arm the GitOps failure-family/controller-kind
  rows already use. The false-positive-completion error arm in
  `useMissions.messages.ts` now emits the stable code
  `false_positive_completion` (with the human-readable sentence in
  `error_detail`) instead of passing free text where a code belongs, so
  the ranked row is not polluted by one-off values. If either parameter
  is rejected by the GA4 Data API as unregistered, the row keeps its
  `_TBD_` placeholder and the run logs a warning instead of failing
  (the same class the `card_count`/`title` registration caveat
  documents, now extended to name the two new parameters).
