# Policies

Human-readable policy definitions for the KubeStellar Console repository.

These YAML files express governance rules as code — merge requirements, AI
agent boundaries, and branch protection rules that are otherwise only
described in prose.

**Disposition (honest status):** no workflow in this repository currently
consumes these files. The machine-enforced merge guardrails live in
[`.github/scanner-config.yml`](../scanner-config.yml) and are applied by
[`.github/workflows/scanner-merge-guardrails.yml`](../workflows/scanner-merge-guardrails.yml);
the `policies/` YAMLs mirror those rules for human and agent readers. The
check names in `merge-policy.yaml` match the real required checks from
`scanner-config.yml`. If the files ever disagree with what actually runs,
`scanner-config.yml` wins and the drift is a bug to fix here.

**Standing decision (#25228):** there is no auto-merge for any tier or
author — every PR requires a human review (lgtm/approved) before merge.
Neither `merge-policy.yaml` nor `ai-boundaries.yaml` grants auto-merge
eligibility.

See `merge-policy.yaml` for PR acceptance rules and `ai-boundaries.yaml`
for AI agent guardrails. See [`SCANNER-GUARDRAILS.md`](../SCANNER-GUARDRAILS.md)
for the scanner merge-loop incident history that produced the live
guardrails.
