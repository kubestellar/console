# GitHub Discussions seed template

This template supports the decision tracked in
[#25417](https://github.com/kubestellar/console/issues/25417): the repository
advertises GitHub Discussions in the README Community section and the
`docs/COMMUNITY.md` channels table, but the tab has never carried a
discussion (verified via the GraphQL API, `discussions.totalCount = 0`, with
the six default categories unchanged). A reader who follows either link lands
on an empty page.

Two seed posts close the gap. They are posted by a maintainer, or by an agent
with explicit maintainer instruction, once the keep-or-drop decision on
#25417 lands in favor of keeping Discussions. Posting to a public community
channel is outside what this repository's automation does on its own.

## Seed 1: pinned welcome post (General category)

Create a discussion in the **General** category with this title and body,
then pin it:

**Title:** `Welcome — ask anything about the KubeStellar Console`

```text
Welcome! This is the discussion space for the KubeStellar Console, the
web UI for multi-cluster Kubernetes management.

Good things to ask here:

- **Usage questions** — anything about installing, configuring, or running
  the console, self-hosted or on the hosted demo
- **Ideas** — features you wish the console had, dashboards you want to see,
  rough sketches welcome
- **Integration questions** — connecting the console to your clusters,
  AI providers, or the tools it monitors

A few pointers to start from:

- The hosted demo, no setup needed: https://console.kubestellar.io
- Documentation: https://kubestellar.io/docs/console
- To report a bug or request a tracked change, open a GitHub issue instead:
  https://github.com/kubestellar/console/issues
- To contribute code or docs: CONTRIBUTING.md in this repository

For anything urgent or time-sensitive, the #kubestellar-dev channel on CNCF
Slack usually gets eyes faster than this tab:
https://cloud-native.slack.com/channels/kubestellar-dev

What to expect here: maintainers and community members check Discussions
alongside issues and Slack; a first reply typically lands within a few days,
not hours. If your question turns out to be a bug or a concrete feature
request, we will ask you to open an issue so it gets tracked properly.
```

## Seed 2: scope-clarifier post (Q&A category)

**Title:** `What should I ask here vs. in a GitHub issue?`

```text
Quick guide so your question lands in the right place:

- **Ask here** when it is open-ended: "how do other people run the console
  at the edge?", "what would a monitoring card for X need?", "is anyone
  else seeing this pattern?" Anything where the answer benefits from
  discussion rather than a fix.
- **Open an issue** when it is actionable: a bug with reproduction steps,
  a documentation error with the file name, a feature request you can state
  in a sentence or two. Issues get labels, assignees, and CI; discussions
  do not.
- **Slack (#kubestellar-dev)** when it is urgent or interactive: something
  is broken in production right now, or you want a real-time back-and-forth.

If you post here and it turns out to be actionable, no harm done — we will
point you at the issue template and you can carry the context over.
```

## Posting notes

- Post Seed 1 first, pin it, then post Seed 2. The completion criterion on
  #25417 is that a visitor following the README's Discussions link sees at
  least one answered, pinned thread rather than an empty page; a reply from
  a maintainer on the welcome post marks it answered.
- The welcome post's links are the repo's canonical entry points: the hosted
  demo (`console.kubestellar.io`, README line 19), the docs landing page
  (`kubestellar.io/docs/console`, CONTRIBUTING "Getting Help"), the issue
  tracker, and the CNCF Slack channel (`#kubestellar-dev`, post-migration
  URL used across the repo's community docs).
- The response-cadence sentence is deliberately honest rather than a
  promise: this repository has no SLA for Discussions, and the PR-triage
  SLA proposal (`docs/plans/PR-TRIAGE-SLA.md`) that would add a Discussions
  cadence is still an unadopted RFC. If that RFC lands, its "Triage
  Reports" category and cadence replace this wording.
- If the maintainer decision on #25417 is to drop Discussions instead, this
  template is not used; the README and COMMUNITY.md rows are removed by the
  decision's own follow-up and this file can be deleted in the same PR.
