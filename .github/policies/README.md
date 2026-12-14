# Policies

Governance policy definitions for the KubeStellar Console repository.

These YAML files express governance rules as code so they are readable in one
place by CI authors, AI agents, and merge-queue automation.

**Status: descriptive, not enforced.** No workflow in this repository consumes
these files. The machine-enforced merge guardrails live in
[`.github/scanner-config.yml`](../scanner-config.yml), read by
[`.github/workflows/scanner-merge-guardrails.yml`](../workflows/scanner-merge-guardrails.yml);
branch protection and required checks are configured in the repository
settings. Treat these YAMLs as the recorded intent behind those mechanisms:
where they disagree with the enforced config, the enforced config wins and
this file needs the fix.

See `merge-policy.yaml` for PR acceptance rules and `ai-boundaries.yaml` for
AI agent guardrails. Nothing in either file authorizes merging without a human
review (lgtm/approved): tier/0 auto-merge was declined on #25228.
