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

The Maintainer Committee reviews project contributors for advancement on the [KubeStellar Contributor Ladder](https://kubestellar.io/docs/contributing/contributor-ladder) monthly, and runs a dormancy check over the existing maintainers and reviewers in the same cycle. Each cycle's outcome is recorded in this section so the review is auditable and candidates can see where they stand.

The ladder criteria are maintained in [kubestellar/docs](https://github.com/kubestellar/docs/blob/main/docs/content/contributing/contributor_ladder.md) (`docs/content/contributing/contributor_ladder.md`) and rendered at the page linked above; the [governance file](https://github.com/kubestellar/kubestellar/blob/main/GOVERNANCE-CONSOLE.md#contributor-ladder) defines how this subproject applies them (Reviewer, Organization Member, and the other project-specific roles).

### Review record format

Each cycle adds one dated subsection following this template:

```markdown
### <Month Year> review

Reviewed <date>, against public GitHub data.

Candidates considered:
- <login> — <contribution summary and evidence>

Dormancy check (maintainers and reviewers):
- <each maintainer or reviewer with no participation in this repository for
  6 months or more, with the date of their last commit, PR, review, or
  comment, and whether they have responded to an outreach ping>
- <or "No dormant maintainers or reviewers this cycle" when every entry is
  within 6 months>

Outcome:
- <advancements made, or "No advancement this cycle" with the reason>
- <pre-commitments for a future cycle, with the date they land, each with
  an execution-record line naming who is to act, the channel, and the
  state (sent with date, or not yet sent) - a pre-commitment whose
  execution state is unrecorded is indistinguishable from one nobody
  started, which is how the 2026-12-04 org-membership nomination went
  four days with no in-repo artifact (issue #25317)>
- <dormancy dispositions: the emeritus or removal path each flagged entry
  takes; removal under the governance file's 1-year inactivity rule stays
  as written there and is never triggered by this check>
```

The dormancy check is the downward half of the review: the [governance file](https://github.com/kubestellar/kubestellar/blob/main/GOVERNANCE-CONSOLE.md#removing-a-maintainer) defines removal (inactivity "a year or more"), and this check is the process that notices dormancy at 6 months so the committee can act before the rule has to. A flagged maintainer is not removed by the flag; the flag starts the conversation (outreach, then emeritus or a stated return date), and only the governance file's own removal rule ends a tenure.

### December 2026 review

Reviewed 2026-12-04, against public GitHub data.

Candidates considered:
- **@Karibhou** — 82 merged PRs since first PR #24362 (2026-10-15), spanning sidebar fixes, component splits, and test coverage, plus issue triage (the #24983 nightly-regression diagnosis).

Outcome:
- No advancement this cycle: the Reviewer role requires Organization Membership first, and the sustained-participation criterion (3 months) lands 2027-01-15.
- Pre-commitment: if participation holds through 2027-01-15, advance to Reviewer (OWNERS reviewers entry plus triage permissions) at the January 2027 review. Org membership nomination to start immediately via the dev mailing list.

Nomination record (added 2026-12-08, issue #25317): as of 2026-12-08, no in-repo or observable artifact records the org-membership nomination having been sent - the dev mailing list is not observable from this repository, and four days after the review no tracking line existed anywhere in it. The nomination state is therefore **unrecorded**: the maintainer who owns the pre-commitment records here (one line: sent date, sender, and the response deadline) once it is sent, or notes here that it was sent before this record landed. Until a line appears, the January 2027 review must treat the nomination as not started, and the advancement path it unblocks (Reviewer at 2027-01-15) as waiting on it. **Deadline (added 2026-12-19, issue #26133):** the record line must appear by the January 2027 review (pre-registered above), or the pre-commitment is treated as lapsed per its own terms.

### December 2026 addendum: emeritus move

Added 2026-12-08, applying the issue #25304 ruling (option A: reconcile to reality with emeritus) to the December cycle's dormancy check, which the 2026-12-04 review above did not yet include.

Dormancy check (maintainers and reviewers), against public GitHub data as of 2026-12-05:
- **@MikeSpreitzer** — last console activity 2026-06-18 (last review comment 2026-05-29), ~5.5 months; active in llm-d work.
- **@eeshaanSA** — last console activity 2026-04-23 (review on PR #4038), ~7.5 months; active in pipe-cd.
- **@nupurshivani** — last console activity 2026-04-07 (PR #4583), ~8 months; no recent public activity.
- @clubanderson — active; no flag.

Outcome:
- All three flagged entries moved to [emeritus](#emeritus-maintainers) per the ruling, with the OWNERS, SECURITY_CONTACTS, and on-call-fallback entries removed in the same change. None had re-confirmed as a security contact at the time of the move, so each is re-added there on re-confirmation rather than by default.
- This is the first exercise of the maintainer lifecycle's offboarding half — the outcome the CNCF incubation criteria ask projects to demonstrate — recorded here so the next review can see the lifecycle has run end to end.

### January 2027 review (pre-registered)

Pre-registered 2026-12-19 (issue #26133), so the monthly cadence cannot be silently skipped: the December review happened only because issue #25246/#25260 prompted it, and a cadence that runs only when prompted is a cadence that skips. This section seeds the candidates list with the cohort measured as of 2026-12-19; the review itself (the Maintainer Committee's act) re-measures at review time.

Candidates considered (measured 2026-12-19, against public GitHub data; re-measure at review time):
- **@Chaithanya123123** — 23 merged PRs since first merge #25667 (2026-12-10), spanning GPU reservation fixes, alert-rule resolution, compliance dashboard auto-refresh, and llm-d card health counting; sustained-participation criterion (3 months) lands mid-March 2027.
- **@jay23606** — 3 merged PRs, first closed 2026-12-13.
- **@Abhinash-Singh** — 2 merged PRs, first closed 2026-12-18.
- **@Sarbansah07** — 2 merged PRs, first closed 2026-12-18.
- **@hasan2733** — 2 merged PRs, first closed 2026-12-17.
- **@Saifjafri212213** — 2 merged PRs, first closed 2026-12-08.
- **@Dgprogramas** — 1 merged PR, first closed 2026-12-17.
- **@tony-nyagah** — 1 merged PR, first closed 2026-12-18.

December pre-commitment carried forward:
- [ ] Participation through 2027-01-15: @Karibhou's last activity in the kubestellar org was 2026-12-10 (kubestellar-mcp CI work; last console activity 2026-12-04) as of 2026-12-19 — re-measure at review time.
- [ ] Org-membership nomination recorded: still unrecorded (see the nomination record above). **Deadline:** the nomination record line must appear by this January 2027 review, or the pre-commitment is treated as lapsed per its own terms and the advancement question returns to a fresh review.

Dormancy check (maintainers and reviewers): to run at review time against public GitHub data as of the review date.

## Emeritus maintainers

An emeritus maintainer is a former maintainer moved out of the active roster by the Maintainer Committee — typically through the dormancy check above — with their history preserved and the door left open. Emeritus status is not a demotion in standing: it is the roster admitting reality while keeping the relationship, and it is the role the [governance file](https://github.com/kubestellar/kubestellar/blob/main/GOVERNANCE-CONSOLE.md#removing-a-maintainer)'s removal rule never needed to reach.

Reactivation: an emeritus maintainer returns by re-confirming to the Maintainer Committee (a message to the dev mailing list or a comment on this record), which restores their OWNERS entry — approvers and reviewers — and, if they re-confirm as a security contact, their SECURITY_CONTACTS line. No re-qualification vote is required; re-confirmation is itself the statement of intent to participate.

| Maintainer | Emeritus since | Last console activity | Note |
|------------|----------------|-----------------------|------|
| Mike Spreitzer ([@MikeSpreitzer](https://github.com/MikeSpreitzer)) | 2026-12-08 | 2026-06-18 | Issue #25304 ruling; active in llm-d |
| Eeshaan Sawant ([@eeshaanSA](https://github.com/eeshaanSA)) | 2026-12-08 | 2026-04-23 | Issue #25304 ruling; active in pipe-cd |
| Nupur Shivani ([@nupurshivani](https://github.com/nupurshivani)) | 2026-12-08 | 2026-04-07 | Issue #25304 ruling |

## Governance

See [GOVERNANCE.md](../GOVERNANCE.md) for the project's decision-making process, maintainer roles, and voting procedures.
