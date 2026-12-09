# Adopter depth-tier follow-up: rendered messages (campaign #25476)

The 12 per-thread messages of the Option A campaign (decided and rendered
under #25476; the outcome is now tracked by its successor #25542), rendered
from [adopter-tier-followup-template.md](adopter-tier-followup-template.md) with the
template-mandated first-sentence adjustment per thread. This file exists so the
messages are reviewable in-repo and a maintainer can post each one as a comment
on the named thread: agents cannot write to repositories outside the project's
own organization (verified 2026-12-08: every write path refuses them), so the
maintainer path is the executable one.

Each message was re-verified against its thread on 2026-12-08 before rendering
into this file: state, close reason, last activity, and the one-comment-per-thread
rule (no prior campaign comment exists on any of the 12 threads). All 12 mission
URLs, the v0.4.0 release tag (2026-12-05), and the ADOPTERS.md tier anchor
returned 200 on the same pass.

Per-thread verification table:

| Thread | State at render | Notes |
| --- | --- | --- |
| [opencost/opencost#3649](https://github.com/opencost/opencost/issues/3649) | OPEN | Endorsement thread (March 2026) |
| [kitops-ml/kitops#1115](https://github.com/kitops-ml/kitops/issues/1115) | OPEN | Endorsement thread |
| [cadence-workflow/cadence#7830](https://github.com/cadence-workflow/cadence/issues/7830) | OPEN | Engagement tracking thread |
| [easegress-io/easegress#1510](https://github.com/easegress-io/easegress/issues/1510) | OPEN | Engagement tracking thread |
| [microcks/microcks#1997](https://github.com/microcks/microcks/issues/1997) | CLOSED (completed) | Recipe contribution at microcks/community#125 |
| [kcp-dev/kcp#3923](https://github.com/kcp-dev/kcp/issues/3923) | OPEN | Maintainer engagement thread |
| [kube-vip/kube-vip#1472](https://github.com/kube-vip/kube-vip/issues/1472) | CLOSED (completed) | Upstream collaboration thread |
| [submariner-io/submariner#3907](https://github.com/submariner-io/submariner/issues/3907) | CLOSED (completed) | Endorsement thread; loop closed Dec 2026 |
| [kmesh-net/kmesh#1609](https://github.com/kmesh-net/kmesh/issues/1609) | CLOSED (completed) | Engagement tracking thread |
| [drasi-project/drasi-platform#400](https://github.com/drasi-project/drasi-platform/issues/400) | CLOSED (completed) | Maintainer-verified mission thread |
| [knative/serving#16475](https://github.com/knative/serving/issues/16475) | CLOSED (completed) | Maintainer-corrected mission thread |
| [notaryproject/ratify#2503](https://github.com/notaryproject/ratify/issues/2503) | OPEN | Adopter PR on file (console#3689) |

Posting rules from the template: one comment per thread; no re-pings; declines
are recorded and moved on. When a thread answers, turn each yes into an
ADOPTERS.md tier-table row linking the answering comment as evidence.

---

## OpenCost — opencost/opencost#3649

Post as a comment on https://github.com/opencost/opencost/issues/3649:

```text
Hi all — quick follow-up from the KubeStellar Console side.

The endorsement you shared here in March is one of the reasons the mission made it into the release — thank you.

The install mission for OpenCost that this thread tracked is now part of a numbered release: KubeStellar Console v0.4.0 shipped on 2026-12-05 (https://github.com/kubestellar/console/releases/tag/v0.4.0), and the mission remains available at https://console.kubestellar.io/missions/install-opencost.

We are doing an adoption-depth pass and would value your answer to one question: did the mission translate into a running deployment for you or your users, and if so at what depth?

- Production — serving real workloads, someone is on call
- Development — deployed on shared or team infrastructure people use for real development work
- Evaluation — installed and being assessed for a defined use case

If the answer is yes at any depth and you can say so publicly, we would love a row in our ADOPTERS.md depth-tier tables (https://github.com/kubestellar/console/blob/main/ADOPTERS.md#adopter-tiers). The tier criteria and the evidence each tier needs (a public post, an issue comment like this one, or a maintainer-confirmed statement) are defined in the same file, and adding a row is an ordinary pull request against that file. If a public write-up is easier than a PR, a maintainer-confirmed statement in this thread also counts as evidence for the production tier.

Either way, thanks for the engagement on the mission itself — it is what made the integration real.

*Posted as part of the adopter depth-tier follow-up campaign tracked in https://github.com/kubestellar/console/issues/25542 (maintainer-approved). One comment per thread; declines are recorded and not re-pinged.*
```

## KitOps — kitops-ml/kitops#1115

Post as a comment on https://github.com/kitops-ml/kitops/issues/1115:

```text
Hi all — quick follow-up from the KubeStellar Console side.

The endorsement and README suggestion from this thread both made it into the release.

The install mission for KitOps that this thread tracked is now part of a numbered release: KubeStellar Console v0.4.0 shipped on 2026-12-05 (https://github.com/kubestellar/console/releases/tag/v0.4.0), and the mission remains available at https://console.kubestellar.io/missions/install-kitops.

We are doing an adoption-depth pass and would value your answer to one question: did the mission translate into a running deployment for you or your users, and if so at what depth?

- Production — serving real workloads, someone is on call
- Development — deployed on shared or team infrastructure people use for real development work
- Evaluation — installed and being assessed for a defined use case

If the answer is yes at any depth and you can say so publicly, we would love a row in our ADOPTERS.md depth-tier tables (https://github.com/kubestellar/console/blob/main/ADOPTERS.md#adopter-tiers). The tier criteria and the evidence each tier needs (a public post, an issue comment like this one, or a maintainer-confirmed statement) are defined in the same file, and adding a row is an ordinary pull request against that file. If a public write-up is easier than a PR, a maintainer-confirmed statement in this thread also counts as evidence for the production tier.

Either way, thanks for the engagement on the mission itself — it is what made the integration real.

*Posted as part of the adopter depth-tier follow-up campaign tracked in https://github.com/kubestellar/console/issues/25542 (maintainer-approved). One comment per thread; declines are recorded and not re-pinged.*
```

## Cadence Workflow — cadence-workflow/cadence#7830

Post as a comment on https://github.com/cadence-workflow/cadence/issues/7830:

```text
Hi all — quick follow-up from the KubeStellar Console side.

You mentioned back in April you would try it locally — following up in case that happened.

The install mission for Cadence Workflow that this thread tracked is now part of a numbered release: KubeStellar Console v0.4.0 shipped on 2026-12-05 (https://github.com/kubestellar/console/releases/tag/v0.4.0), and the mission remains available at https://console.kubestellar.io/missions/install-cadence-workflow.

We are doing an adoption-depth pass and would value your answer to one question: did the mission translate into a running deployment for you or your users, and if so at what depth?

- Production — serving real workloads, someone is on call
- Development — deployed on shared or team infrastructure people use for real development work
- Evaluation — installed and being assessed for a defined use case

If the answer is yes at any depth and you can say so publicly, we would love a row in our ADOPTERS.md depth-tier tables (https://github.com/kubestellar/console/blob/main/ADOPTERS.md#adopter-tiers). The tier criteria and the evidence each tier needs (a public post, an issue comment like this one, or a maintainer-confirmed statement) are defined in the same file, and adding a row is an ordinary pull request against that file. If a public write-up is easier than a PR, a maintainer-confirmed statement in this thread also counts as evidence for the production tier.

Either way, thanks for the engagement on the mission itself — it is what made the integration real.

*Posted as part of the adopter depth-tier follow-up campaign tracked in https://github.com/kubestellar/console/issues/25542 (maintainer-approved). One comment per thread; declines are recorded and not re-pinged.*
```

## Easegress — easegress-io/easegress#1510

Post as a comment on https://github.com/easegress-io/easegress/issues/1510:

```text
Hi all — quick follow-up from the KubeStellar Console side.

The review and approval in this thread is what carried the mission into the release.

The install mission for Easegress that this thread tracked is now part of a numbered release: KubeStellar Console v0.4.0 shipped on 2026-12-05 (https://github.com/kubestellar/console/releases/tag/v0.4.0), and the mission remains available at https://console.kubestellar.io/missions/install-easegress.

We are doing an adoption-depth pass and would value your answer to one question: did the mission translate into a running deployment for you or your users, and if so at what depth?

- Production — serving real workloads, someone is on call
- Development — deployed on shared or team infrastructure people use for real development work
- Evaluation — installed and being assessed for a defined use case

If the answer is yes at any depth and you can say so publicly, we would love a row in our ADOPTERS.md depth-tier tables (https://github.com/kubestellar/console/blob/main/ADOPTERS.md#adopter-tiers). The tier criteria and the evidence each tier needs (a public post, an issue comment like this one, or a maintainer-confirmed statement) are defined in the same file, and adding a row is an ordinary pull request against that file. If a public write-up is easier than a PR, a maintainer-confirmed statement in this thread also counts as evidence for the production tier.

Either way, thanks for the engagement on the mission itself — it is what made the integration real.

*Posted as part of the adopter depth-tier follow-up campaign tracked in https://github.com/kubestellar/console/issues/25542 (maintainer-approved). One comment per thread; declines are recorded and not re-pinged.*
```

## Microcks — microcks/microcks#1997

Post as a comment on https://github.com/microcks/microcks/issues/1997:

```text
Hi all — quick follow-up from the KubeStellar Console side.

The install recipe contributed via microcks/community#125 is part of the shipped mission.

The install mission for Microcks that this thread tracked is now part of a numbered release: KubeStellar Console v0.4.0 shipped on 2026-12-05 (https://github.com/kubestellar/console/releases/tag/v0.4.0), and the mission remains available at https://console.kubestellar.io/missions/install-microcks.

We are doing an adoption-depth pass and would value your answer to one question: did the mission translate into a running deployment for you or your users, and if so at what depth?

- Production — serving real workloads, someone is on call
- Development — deployed on shared or team infrastructure people use for real development work
- Evaluation — installed and being assessed for a defined use case

If the answer is yes at any depth and you can say so publicly, we would love a row in our ADOPTERS.md depth-tier tables (https://github.com/kubestellar/console/blob/main/ADOPTERS.md#adopter-tiers). The tier criteria and the evidence each tier needs (a public post, an issue comment like this one, or a maintainer-confirmed statement) are defined in the same file, and adding a row is an ordinary pull request against that file. If a public write-up is easier than a PR, a maintainer-confirmed statement in this thread also counts as evidence for the production tier.

Either way, thanks for the engagement on the mission itself — it is what made the integration real.

*Posted as part of the adopter depth-tier follow-up campaign tracked in https://github.com/kubestellar/console/issues/25542 (maintainer-approved). One comment per thread; declines are recorded and not re-pinged.*
```

## kcp — kcp-dev/kcp#3923

Post as a comment on https://github.com/kcp-dev/kcp/issues/3923:

```text
Hi all — quick follow-up from the KubeStellar Console side.

The maintainer feedback in this thread (the operator-based approach) is what the shipped mission uses.

The install mission for kcp that this thread tracked is now part of a numbered release: KubeStellar Console v0.4.0 shipped on 2026-12-05 (https://github.com/kubestellar/console/releases/tag/v0.4.0), and the mission remains available at https://console.kubestellar.io/missions/install-kcp.

We are doing an adoption-depth pass and would value your answer to one question: did the mission translate into a running deployment for you or your users, and if so at what depth?

- Production — serving real workloads, someone is on call
- Development — deployed on shared or team infrastructure people use for real development work
- Evaluation — installed and being assessed for a defined use case

If the answer is yes at any depth and you can say so publicly, we would love a row in our ADOPTERS.md depth-tier tables (https://github.com/kubestellar/console/blob/main/ADOPTERS.md#adopter-tiers). The tier criteria and the evidence each tier needs (a public post, an issue comment like this one, or a maintainer-confirmed statement) are defined in the same file, and adding a row is an ordinary pull request against that file. If a public write-up is easier than a PR, a maintainer-confirmed statement in this thread also counts as evidence for the production tier.

Either way, thanks for the engagement on the mission itself — it is what made the integration real.

*Posted as part of the adopter depth-tier follow-up campaign tracked in https://github.com/kubestellar/console/issues/25542 (maintainer-approved). One comment per thread; declines are recorded and not re-pinged.*
```

## kube-vip — kube-vip/kube-vip#1472

Post as a comment on https://github.com/kube-vip/kube-vip/issues/1472:

```text
Hi all — quick follow-up from the KubeStellar Console side.

The upstream collaboration tracked here is part of what shipped.

The install mission for kube-vip that this thread tracked is now part of a numbered release: KubeStellar Console v0.4.0 shipped on 2026-12-05 (https://github.com/kubestellar/console/releases/tag/v0.4.0), and the mission remains available at https://console.kubestellar.io/missions/install-kube-vip.

We are doing an adoption-depth pass and would value your answer to one question: did the mission translate into a running deployment for you or your users, and if so at what depth?

- Production — serving real workloads, someone is on call
- Development — deployed on shared or team infrastructure people use for real development work
- Evaluation — installed and being assessed for a defined use case

If the answer is yes at any depth and you can say so publicly, we would love a row in our ADOPTERS.md depth-tier tables (https://github.com/kubestellar/console/blob/main/ADOPTERS.md#adopter-tiers). The tier criteria and the evidence each tier needs (a public post, an issue comment like this one, or a maintainer-confirmed statement) are defined in the same file, and adding a row is an ordinary pull request against that file. If a public write-up is easier than a PR, a maintainer-confirmed statement in this thread also counts as evidence for the production tier.

Either way, thanks for the engagement on the mission itself — it is what made the integration real.

*Posted as part of the adopter depth-tier follow-up campaign tracked in https://github.com/kubestellar/console/issues/25542 (maintainer-approved). One comment per thread; declines are recorded and not re-pinged.*
```

## Submariner — submariner-io/submariner#3907

Post as a comment on https://github.com/submariner-io/submariner/issues/3907:

```text
Hi all — quick follow-up from the KubeStellar Console side.

You closed the loop on this thread in December — thank you; the mission itself is now in the v0.4.0 release.

The install mission for Submariner that this thread tracked is now part of a numbered release: KubeStellar Console v0.4.0 shipped on 2026-12-05 (https://github.com/kubestellar/console/releases/tag/v0.4.0), and the mission remains available at https://console.kubestellar.io/missions/install-submariner.

We are doing an adoption-depth pass and would value your answer to one question: did the mission translate into a running deployment for you or your users, and if so at what depth?

- Production — serving real workloads, someone is on call
- Development — deployed on shared or team infrastructure people use for real development work
- Evaluation — installed and being assessed for a defined use case

If the answer is yes at any depth and you can say so publicly, we would love a row in our ADOPTERS.md depth-tier tables (https://github.com/kubestellar/console/blob/main/ADOPTERS.md#adopter-tiers). The tier criteria and the evidence each tier needs (a public post, an issue comment like this one, or a maintainer-confirmed statement) are defined in the same file, and adding a row is an ordinary pull request against that file. If a public write-up is easier than a PR, a maintainer-confirmed statement in this thread also counts as evidence for the production tier.

Either way, thanks for the engagement on the mission itself — it is what made the integration real.

*Posted as part of the adopter depth-tier follow-up campaign tracked in https://github.com/kubestellar/console/issues/25542 (maintainer-approved). One comment per thread; declines are recorded and not re-pinged.*
```

## Kmesh — kmesh-net/kmesh#1609

Post as a comment on https://github.com/kmesh-net/kmesh/issues/1609:

```text
Hi all — quick follow-up from the KubeStellar Console side.

The engagement tracked here carried the mission into the release.

The install mission for Kmesh that this thread tracked is now part of a numbered release: KubeStellar Console v0.4.0 shipped on 2026-12-05 (https://github.com/kubestellar/console/releases/tag/v0.4.0), and the mission remains available at https://console.kubestellar.io/missions/install-kmesh.

We are doing an adoption-depth pass and would value your answer to one question: did the mission translate into a running deployment for you or your users, and if so at what depth?

- Production — serving real workloads, someone is on call
- Development — deployed on shared or team infrastructure people use for real development work
- Evaluation — installed and being assessed for a defined use case

If the answer is yes at any depth and you can say so publicly, we would love a row in our ADOPTERS.md depth-tier tables (https://github.com/kubestellar/console/blob/main/ADOPTERS.md#adopter-tiers). The tier criteria and the evidence each tier needs (a public post, an issue comment like this one, or a maintainer-confirmed statement) are defined in the same file, and adding a row is an ordinary pull request against that file. If a public write-up is easier than a PR, a maintainer-confirmed statement in this thread also counts as evidence for the production tier.

Either way, thanks for the engagement on the mission itself — it is what made the integration real.

*Posted as part of the adopter depth-tier follow-up campaign tracked in https://github.com/kubestellar/console/issues/25542 (maintainer-approved). One comment per thread; declines are recorded and not re-pinged.*
```

## Drasi — drasi-project/drasi-platform#400

Post as a comment on https://github.com/drasi-project/drasi-platform/issues/400:

```text
Hi all — quick follow-up from the KubeStellar Console side.

The end-to-end verification and fixes from this thread are part of what shipped.

The install mission for Drasi that this thread tracked is now part of a numbered release: KubeStellar Console v0.4.0 shipped on 2026-12-05 (https://github.com/kubestellar/console/releases/tag/v0.4.0), and the mission remains available at https://console.kubestellar.io/missions/install-drasi.

We are doing an adoption-depth pass and would value your answer to one question: did the mission translate into a running deployment for you or your users, and if so at what depth?

- Production — serving real workloads, someone is on call
- Development — deployed on shared or team infrastructure people use for real development work
- Evaluation — installed and being assessed for a defined use case

If the answer is yes at any depth and you can say so publicly, we would love a row in our ADOPTERS.md depth-tier tables (https://github.com/kubestellar/console/blob/main/ADOPTERS.md#adopter-tiers). The tier criteria and the evidence each tier needs (a public post, an issue comment like this one, or a maintainer-confirmed statement) are defined in the same file, and adding a row is an ordinary pull request against that file. If a public write-up is easier than a PR, a maintainer-confirmed statement in this thread also counts as evidence for the production tier.

Either way, thanks for the engagement on the mission itself — it is what made the integration real.

*Posted as part of the adopter depth-tier follow-up campaign tracked in https://github.com/kubestellar/console/issues/25542 (maintainer-approved). One comment per thread; declines are recorded and not re-pinged.*
```

## Knative — knative/serving#16475

Post as a comment on https://github.com/knative/serving/issues/16475:

```text
Hi all — quick follow-up from the KubeStellar Console side.

The maintainer correction from this thread (the minimum Kubernetes version for the 1.21 release) is in the shipped mission.

The install mission for Knative that this thread tracked is now part of a numbered release: KubeStellar Console v0.4.0 shipped on 2026-12-05 (https://github.com/kubestellar/console/releases/tag/v0.4.0), and the mission remains available at https://console.kubestellar.io/missions/install-knative.

We are doing an adoption-depth pass and would value your answer to one question: did the mission translate into a running deployment for you or your users, and if so at what depth?

- Production — serving real workloads, someone is on call
- Development — deployed on shared or team infrastructure people use for real development work
- Evaluation — installed and being assessed for a defined use case

If the answer is yes at any depth and you can say so publicly, we would love a row in our ADOPTERS.md depth-tier tables (https://github.com/kubestellar/console/blob/main/ADOPTERS.md#adopter-tiers). The tier criteria and the evidence each tier needs (a public post, an issue comment like this one, or a maintainer-confirmed statement) are defined in the same file, and adding a row is an ordinary pull request against that file. If a public write-up is easier than a PR, a maintainer-confirmed statement in this thread also counts as evidence for the production tier.

Either way, thanks for the engagement on the mission itself — it is what made the integration real.

*Posted as part of the adopter depth-tier follow-up campaign tracked in https://github.com/kubestellar/console/issues/25542 (maintainer-approved). One comment per thread; declines are recorded and not re-pinged.*
```

## Ratify (Notary Project) — notaryproject/ratify#2503

Post as a comment on https://github.com/notaryproject/ratify/issues/2503:

```text
Hi all — quick follow-up from the KubeStellar Console side.

The guided Ratify install mission from this thread is part of the release, and your adopter PR is on file.

The install mission for Ratify (Notary Project) that this thread tracked is now part of a numbered release: KubeStellar Console v0.4.0 shipped on 2026-12-05 (https://github.com/kubestellar/console/releases/tag/v0.4.0), and the mission remains available at https://console.kubestellar.io/missions/install-ratify.

We are doing an adoption-depth pass and would value your answer to one question: did the mission translate into a running deployment for you or your users, and if so at what depth?

- Production — serving real workloads, someone is on call
- Development — deployed on shared or team infrastructure people use for real development work
- Evaluation — installed and being assessed for a defined use case

If the answer is yes at any depth and you can say so publicly, we would love a row in our ADOPTERS.md depth-tier tables (https://github.com/kubestellar/console/blob/main/ADOPTERS.md#adopter-tiers). The tier criteria and the evidence each tier needs (a public post, an issue comment like this one, or a maintainer-confirmed statement) are defined in the same file, and adding a row is an ordinary pull request against that file. If a public write-up is easier than a PR, a maintainer-confirmed statement in this thread also counts as evidence for the production tier.

Either way, thanks for the engagement on the mission itself — it is what made the integration real.

*Posted as part of the adopter depth-tier follow-up campaign tracked in https://github.com/kubestellar/console/issues/25542 (maintainer-approved). One comment per thread; declines are recorded and not re-pinged.*
```
