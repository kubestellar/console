Added the "Run public-API adoption-metrics collector" step to the
adoption-metrics-ga4 workflow: the public-API arm of docs/ADOPTION-METRICS.md
(repo counts, contributors, issue/PR velocity, Homebrew installs, marketplace/KB
counts) now refreshes weekly Monday 08:17 UTC alongside the GA4 arm instead of
drifting by hand between drive-by runs, and ahead of the GA4 step so the
doc's Last updated line keeps its two-arm attribution (issue #25749). The
dry-run of that step also exposed and fixed a latent key-shape bug in
collectHomebrewInstalls (bare formula keys where writeHomebrewSection looks up
tap-qualified names, so the first scheduled run would have thrown); the suite
gains a fetch-stubbed round-trip test pinning the collector-to-renderer key
contract.
