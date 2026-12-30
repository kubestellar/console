- Added `docs/components/ClusterDeltaDetector.md`, the reference page for
  the `cluster_delta_detector` card of the Insights suite: purpose and
  placement, the shared-engine data path
  (`useMultiClusterInsights` → `detectClusterDeltas`), the numeric vs
  non-numeric delta split (grouped ECharts bar chart for replica counts,
  significance-graded list for image and status), the significance rules
  (high at >= 50% replica difference, medium at >= 20%), the #6873
  all-clusters legend, registration anchors, and the tests that pin the
  detector. The component-doc coverage floors rise 61 → 62 (INVENTORY
  join) and 71 → 72 (widened join), and the ROADMAP's coverage line is
  re-measured in the same change.
