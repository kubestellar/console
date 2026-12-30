- Added `docs/components/ResourceImbalanceDetector.md`,
  `docs/components/RestartCorrelationMatrix.md`,
  `docs/components/CascadeImpactMap.md` and
  `docs/components/DeploymentRolloutTracker.md`, the reference pages for
  the four remaining undocumented Insights-suite cards: the fleet-skew bar
  chart with its average markline and overload/underload coloring, the
  horizontal-vs-vertical restart pattern split, the causal warning-event
  chain view, and the per-cluster rollout progress tracker. Each page
  documents the shared-engine data path, its detector's rule, UI states,
  registration anchors and the tests that pin the detector. The
  component-doc coverage floors rise 62 -> 65 (INVENTORY join) and
  72 -> 75 (widened join), and the ROADMAP's coverage line is re-measured
  in the same change.
