# Change Classification

This document defines risk tiers for changes to the KubeStellar Console to guide autonomous agent operations and ensure governance boundaries. It is the long-form companion to the Change Tiers table in [`CONTRIBUTING.md`](../CONTRIBUTING.md#change-tiers); the tier labels themselves are applied by [`.github/workflows/tier-classifier.yml`](../.github/workflows/tier-classifier.yml) from the path rules in [`.github/tier-classifier-rules.yml`](../.github/tier-classifier-rules.yml).

## Standing decision: no auto-merge, any tier

Auto-merge of `tier/0-automatic` PRs was proposed and **declined** by the maintainer on #25228 (2026-12-08): *"Not implementing tier/0 auto-merge. Merging a tier/0 change without a human review is a security posture the project is not taking."* Every tier — including tier 0 — follows the same review path: a human review (lgtm/approved) is required before merge, even with CI green. `tier/0-automatic` means "safe to fast-track review", never "safe to merge unreviewed".

## Risk Tiers

### Tier 0: Safe (Fast-Track Review)

Changes that are safe to fast-track through review — they still require one human review before merge:

- Documentation updates (README, CHANGELOG, comments)
- Lockfile-only updates (`go.sum`, `package-lock.json` maintained by tooling)
- Test additions (no production code changes)
- Localization/translation files
- Generated artifacts and snapshots

Note: `go.mod` is deliberately **not** tier 0 — it can carry `replace` directives that redirect a dependency to an attacker-controlled fork, so it is classified `tier/1-lightweight` by the path rules.

### Tier 1: Low Risk (Standard Review)

Changes requiring one human review:

- Bug fixes with tests
- New card components (following established patterns)
- UI styling improvements
- Non-critical API endpoints
- Demo data updates
- `go.mod` dependency bumps

### Tier 2: Medium Risk (Standard Review)

Changes requiring one human review, expected to need more careful review time:

- New dashboard features
- API contract changes
- Authentication/authorization modifications
- Database schema changes
- Multi-cluster operations
- WebSocket protocol changes

### Tier 3: High Risk (Restricted Paths)

Changes that touch security-sensitive paths and are flagged for security-aware review (single human review, from a reviewer aware of the path's sensitivity; the `tier/3-restricted` label marks the **path class**, not an approval count):

- Core authentication mechanisms (e.g. `pkg/auth/**`)
- CI/automation workflows (`.github/workflows/**` — can exfiltrate secrets)
- Security-critical paths (`pkg/api/middleware/**`, `docs/security/**`)
- CODEOWNERS and release/signing configuration
- Breaking API changes
- Data migration procedures
- Production deployment configuration

Every tier requires exactly one human review (lgtm/approved) before merge; no tier multiplies the approval count. When in doubt, escalate to the next tier.

## Autonomous Agent Boundaries

Agents operating on this repository MUST:

- Open PRs for every change — never push directly to `main`
- Never merge any tier without a human review (lgtm/approved); there is no auto-merge tier (decision #25228)
- Request human review for every change, using the `tier/*` label to indicate expected review depth
- Include risk tier classification in PR descriptions
- Run the relevant test suites before proposing changes
- Never bypass security policies or commit secrets

## Change Detection

Risk tier is determined by the classifier workflow, in this order:

1. **File path patterns** from [`.github/tier-classifier-rules.yml`](../.github/tier-classifier-rules.yml): tier 3 if ANY file matches a tier-3 pattern; tier 0 only if EVERY file matches a tier-0 pattern; tier 1 if every file matches tier-0 or tier-1 patterns; otherwise tier 2.
2. The applied `tier/*` PR label is informational — reviewers use it to prioritize their queue.

There are no separate per-risk PR labels; the `tier/*` label set (`tier/0-automatic`, `tier/1-lightweight`, `tier/2-standard`, `tier/3-restricted`) is the only classification label family.

## Escalation

When in doubt, escalate to the next tier. Human judgment supersedes automated classification.
