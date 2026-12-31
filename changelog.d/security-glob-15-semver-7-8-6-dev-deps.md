- Raised the root `glob` override in `web/package.json` from `^14.0.6` to
  `^15.0.14` (locking 15.0.20), clearing four Dependabot alerts on the
  dev-scoped `node_modules/glob` (GHSA-w4g8-mp59-hhc3, GHSA-ph72-6qx5-m2gq,
  GHSA-c2rc-mfgr-7g6v and the 14.0.8/14.0.9 fixes that only 15.x carries,
  alerts #105-#108). The 14.x override had been pinned by #25189 for
  CVE-2026-137196; every advisory published since is fixed only on 15.x, and
  the two live consumers (`rimraf` `^15.0.9`, `test-exclude` `^13.0.6`)
  already accept it. All instances are `dev: true`, so nothing reaches the
  shipped bundle.
- Added a `semver` `^7.8.6` override, clearing GHSA-rfgr-cjwv-66j6
  (Dependabot alerts #109-#110) on the dev-scoped `semver` 6.3.1 (nested
  under `@babel/core` and `@babel/helper-compilation-targets`) and 7.8.5
  instances. Dev-scope tooling only; the build/test tools that consume it
  never evaluate untrusted ranges.
