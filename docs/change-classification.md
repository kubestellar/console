# Change Classification

This document defines risk tiers for changes to the KubeStellar Console to guide autonomous agent operations and ensure governance boundaries. It describes the same tier system as [CONTRIBUTING.md's Change Tiers section](../CONTRIBUTING.md#change-tiers); the classifier rules and logic live in [`.github/tier-classifier-rules.yml`](../.github/tier-classifier-rules.yml) and [`.github/workflows/tier-classifier.yml`](../.github/workflows/tier-classifier.yml).

**Decision record:** auto-merge for tier 0 was proposed and declined on [#25228](https://github.com/kubestellar/console/pull/25228) (2026-12-08): *merging a tier/0 change without a human review is a security posture the project is not taking.* Every tier, tier 0 included, requires a human review (lgtm/approved) before merge. The `tier/0-automatic` label means "safe to fast-track review", never "merges without review".

## Risk Tiers

Every PR gets exactly one `tier/*` label from the classifier. The label is informational: it tells reviewers how much scrutiny the change needs, and every tier follows the same review path (one human review, lgtm/approved, before merge).

### Tier 0: Safe (Fast-Track Review)

Changes that are safe to fast-track through review (never merged without one):

- Documentation updates (README, CHANGELOG, comments)
- Lockfiles and generated artifacts (`package-lock.json`, `go.sum`, i18n files, snapshots)
- Test additions (no production code changes)
- Localization/translation files
- Code formatting (automated linting)

Note: dependency manifest updates (`go.mod`) are deliberately **not** tier 0: `replace` directives can redirect a dependency to an attacker-controlled fork, so they always need at least one maintainer review even when tooling-generated.

### Tier 1: Low Risk

Changes requiring standard review:

- Bug fixes with tests
- New card components (following established patterns)
- UI styling improvements
- Non-critical API endpoints
- Demo data updates

### Tier 2: Medium Risk

The default tier for changes that match no narrower class:

- New dashboard features
- API contract changes
- Authentication/authorization modifications
- Database schema changes
- Multi-cluster operations
- WebSocket protocol changes

### Tier 3: Restricted

Changes touching security-sensitive paths (a path marker, not an extra approval count: one human review is still the bar, but these paths deserve a reviewer with the relevant context):

- Core authentication mechanisms
- Agent/LLM integration surface expansion
- Security-critical paths (`CODEOWNERS`, `.github/workflows/**`, `pkg/auth/**`, `pkg/api/middleware/**`, `docs/security/**`, Helm RBAC templates, GoReleaser config)
- Breaking API changes
- Data migration procedures
- Production deployment configuration

## Autonomous Agent Boundaries

Agents operating on this repository MUST:

- Never merge any change without a human review: there is no tier that qualifies for auto-merge (#25228)
- Fast-track tier 0 changes for review (small diff, complete description), not for merging
- Request human review for every tier
- Include risk tier classification in PR descriptions
- Never bypass security policies or commit secrets

## Change Detection

Risk tier is determined by:

1. **File path patterns** (`.github/tier-classifier-rules.yml`; e.g., `**/*.md` → tier 0, `pkg/auth/**` → tier 3)
2. **Whole-PR classification** (tier 3 if *any* file matches a tier-3 path; tier 0/1 only if *every* file matches; otherwise tier 2)
3. **The `tier/*` PR label** the classifier applies

## Escalation

When in doubt, escalate to the next tier. Human judgment supersedes automated classification.
