# Community

KubeStellar Console is a sub-project of [KubeStellar](https://kubestellar.io) and participates in the broader KubeStellar community.

## Communication Channels

| Channel | Link | Purpose |
|---------|------|---------|
| **Slack** | [#kubestellar-dev](https://cloud-native.slack.com/channels/kubestellar-dev) on CNCF Slack | Development discussion, questions, help |
| **Mailing List** | [kubestellar-dev@googlegroups.com](https://groups.google.com/g/kubestellar-dev) | Announcements, governance votes, design proposals |
| **Private Mailing List** | [kubestellar-dev-private@googlegroups.com](https://groups.google.com/u/1/g/kubestellar-dev-private) | Security and Code of Conduct matters (maintainers only) |
| **Security** | [kubestellar-security-announce@googlegroups.com](mailto:kubestellar-security-announce@googlegroups.com) | Vulnerability reports (see [SECURITY.md](../SECURITY.md)) |
| **GitHub Issues** | [kubestellar/console/issues](https://github.com/kubestellar/console/issues) | Bug reports, feature requests |
| **GitHub Discussions** | [kubestellar/console/discussions](https://github.com/kubestellar/console/discussions) | Open-ended discussion, Q&A |

## Community Meetings

KubeStellar holds regular community meetings open to all participants:

- **KubeStellar Community Call** — Bi-weekly, covers all KubeStellar sub-projects including Console
  - Calendar: See [kubestellar.io/community](https://kubestellar.io/community) for schedule and join link
  - Agenda: Shared in advance on the mailing list; anyone can add items
  - Notes: Published after each meeting

### Proposing Agenda Items

To add a topic to an upcoming community call:

1. Post on [#kubestellar-dev Slack](https://cloud-native.slack.com/channels/kubestellar-dev), or
2. Email [kubestellar-dev@googlegroups.com](mailto:kubestellar-dev@googlegroups.com), or
3. Comment on the meeting agenda document (linked in the calendar invite)

## Contributing

See [CONTRIBUTING.md](../CONTRIBUTING.md) for how to submit issues, pull requests, and become a maintainer.

## Contributor Ladder Reviews

The Maintainer Committee reviews project contributors for advancement on the [KubeStellar Contributor Ladder](https://kubestellar.io/docs/contributing/contributor-ladder) monthly. Each cycle's outcome is recorded in this section so the review is auditable and candidates can see where they stand.

The ladder criteria are maintained in [kubestellar/docs](https://github.com/kubestellar/docs/blob/main/docs/content/contributing/contributor_ladder.md) (`docs/content/contributing/contributor_ladder.md`) and rendered at the page linked above; the [governance file](https://github.com/kubestellar/kubestellar/blob/main/GOVERNANCE-CONSOLE.md#contributor-ladder) defines how this subproject applies them (Reviewer, Organization Member, and the other project-specific roles).

### Review record format

Each cycle adds one dated subsection following this template:

```markdown
### <Month Year> review

Reviewed <date>, against public GitHub data.

Candidates considered:
- <login> — <contribution summary and evidence>

Outcome:
- <advancements made, or "No advancement this cycle" with the reason>
- <pre-commitments for a future cycle, with the date they land>
```

### December 2026 review

Reviewed 2026-12-04, against public GitHub data.

Candidates considered:
- **@Karibhou** — 82 merged PRs since first PR #24362 (2026-10-15), spanning sidebar fixes, component splits, and test coverage, plus issue triage (the #24983 nightly-regression diagnosis).

Outcome:
- No advancement this cycle: the Reviewer role requires Organization Membership first, and the sustained-participation criterion (3 months) lands 2027-01-15.
- Pre-commitment: if participation holds through 2027-01-15, advance to Reviewer (OWNERS reviewers entry plus triage permissions) at the January 2027 review. Org membership nomination to start immediately via the dev mailing list.

## Governance

See [GOVERNANCE.md](../GOVERNANCE.md) for the project's decision-making process, maintainer roles, and voting procedures.
