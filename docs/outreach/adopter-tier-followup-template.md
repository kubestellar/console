# Adopter depth-tier follow-up template

This template supports the campaign tracked in
[#25542](https://github.com/kubestellar/console/issues/25542): asking each
listed install-mission adopter whether their engagement turned into a
deployment, and at what depth. It is warm follow-up on threads that already
exist, listed in the thread table below; it is not cold outreach, and no
organization outside [ADOPTERS.md](../../ADOPTERS.md) should be contacted with
it.

## Who sends it

A maintainer, or an agent with explicit maintainer instruction to post on the
named threads. Comments on external repositories are outside what this
repository's automation does on its own.

## The message

Post as a comment on the adopter's existing engagement thread (issue or pull
request listed below). Adjust the first sentence to fit the thread's current
state; keep the ask and the evidence pointers intact.

```text
Hi all — quick follow-up from the KubeStellar Console side.

The install mission for <PROJECT> that this thread tracked is now part of a
numbered release: KubeStellar Console v0.4.0 shipped on 2026-12-05
(https://github.com/kubestellar/console/releases/tag/v0.4.0), and the mission
remains available at https://console.kubestellar.io/missions/install-<SLUG>.

We are doing an adoption-depth pass and would value your answer to one
question: did the mission translate into a running deployment for you or your
users, and if so at what depth?

- Production — serving real workloads, someone is on call
- Development — deployed on shared or team infrastructure people use for real
  development work
- Evaluation — installed and being assessed for a defined use case

If the answer is yes at any depth and you can say so publicly, we would love a
row in our ADOPTERS.md depth-tier tables
(https://github.com/kubestellar/console/blob/main/ADOPTERS.md#adopter-tiers).
The tier criteria and the evidence each tier needs (a public post, an issue
comment like this one, or a maintainer-confirmed statement) are defined in the
same file, and adding a row is an ordinary pull request against that file. If
a public write-up is easier than a PR, a maintainer-confirmed statement in
this thread also counts as evidence for the production tier.

Either way, thanks for the engagement on the mission itself — it is what made
the integration real.
```

## Thread table

One row per listed adopter with a public engagement thread. Projects whose
ADOPTERS.md row links only to the project repository rather than a specific
thread still get the message, posted where the row points or in the project's
preferred community channel; the table's Notes column records which case each
row is.

| Adopter | Engagement thread | Notes |
| --- | --- | --- |
| Notary Project (Ratify) | https://github.com/notaryproject/ratify | Row links the repository, not a thread; post where the project prefers |
| OpenCost | https://github.com/opencost/opencost/issues/3649 | Endorsement thread |
| KitOps | https://github.com/kitops-ml/kitops/issues/1115 | Endorsement thread |
| Cadence | https://github.com/cadence-workflow/cadence/issues/7830 | Engagement tracking thread |
| Easegress | https://github.com/easegress-io/easegress/issues/1510 | Engagement tracking thread |
| Microcks | https://github.com/microcks/microcks/issues/1997 | Engagement tracking thread; recipe contribution at https://github.com/microcks/community/pull/125 |
| kcp | https://github.com/kcp-dev/kcp/issues/3923 | Maintainer engagement thread |
| kube-vip | https://github.com/kube-vip/kube-vip/issues/1472 | Upstream collaboration thread |
| Submariner | https://github.com/submariner-io/submariner/issues/3907 | Endorsement thread |
| Kmesh | https://github.com/kmesh-net/kmesh/issues/1609 | Engagement tracking thread |
| Drasi | https://github.com/drasi-project/drasi-platform/issues/400 | Maintainer-verified mission thread |
| Knative | https://github.com/knative/serving/issues/16475 | Maintainer-corrected mission thread (added to ADOPTERS.md after the table was built; the campaign covers every listed adopter, so this row keeps the coverage complete) |

KubeStellar itself (the first row of the adopters list) and Open Cluster
Management (whose row links the hosted install mission rather than an upstream
thread) are excluded: the first is the project's own organization, and the
second has no external thread to follow up on.

## Rules for using the template

- Only contact organizations already listed in ADOPTERS.md.
- One comment per thread; do not re-ping a thread that has already answered.
- Do not paraphrase the tier criteria; link them, so ADOPTERS.md stays the
  single source of truth for what each tier requires.
- If a project declines, record that in the campaign issue and move on; a
  declined row is a closed loop, not a retry queue.
