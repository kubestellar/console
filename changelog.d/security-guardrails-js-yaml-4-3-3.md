- Bumped `js-yaml` in `.github/guardrails-scripts` from 4.3.2 to 4.3.3, clearing
  GHSA-2xrw-5p2q-h55j / CVE-2026-162278 (Dependabot alert #104). The vulnerable
  path is the merge-guardrails workflow's `yaml.load()` of
  `.github/scanner-config.yml`, which a PR author controls on their own branch;
  the advisory's alias fan-out in sequence mapping keys amplifies a small
  document into an uncatchable V8 heap OOM, killing the merge-gate job.
