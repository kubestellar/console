# KubeStellar Console v0.4.0: the AI-native observability milestone

> *Draft for kubestellar.io and the CNCF blog — see the v0.4.0 release at
> [github.com/kubestellar/console/releases/tag/v0.4.0](https://github.com/kubestellar/console/releases/tag/v0.4.0).*
>
> **Where the release line is now (postscript, December 12, 2026):** this post
> announces v0.4.0 and is kept as written. Since then, **v0.4.1** shipped on
> December 6, 2026 as the latest stable release (its release notes list one
> change: a Community section in the README), and nightly pre-releases are now
> cut from the **v0.4.2** line. For a new install, use the latest stable tag:
> the Helm chart and `brew install kubestellar/tap/kc-agent` below are unchanged,
> and the quick-start script and container image are also published for v0.4.1.
> See all releases at
> [github.com/kubestellar/console/releases](https://github.com/kubestellar/console/releases).

---

KubeStellar Console v0.4.0 is out. This minor release numbers the v0.4
milestone: the AI/ML workload visibility and operations layer for Kubernetes
that shipped incrementally inside the v0.3.x line now carries its own version.

The headline is a set of three new workload-visibility suites — llm-d
inference serving, Drasi reactive pipelines, and kagent/kagenti agent
lifecycle management — plus the quality and hardening work that surrounds
them: nightly verification of the llm-d deployment guides (the
workload-variant-autoscaler guide end-to-end, the other seven at
scaffold level), nine
languages in the UI, and accessibility and auth-hardening improvements.

---

## What is KubeStellar Console?

KubeStellar Console is an open-source, browser-based dashboard for
multi-cluster Kubernetes, with guided install missions for 250+ CNCF projects
and an optional local agent (`kc-agent`) that connects the self-hosted console
to your kubeconfig contexts and AI providers. You can evaluate it with zero
install at [console.kubestellar.io](https://console.kubestellar.io), or
self-host it from a Helm chart, a quick-start script, or a container image.

The v0.4 milestone gives that dashboard a specific job: being the place you
look to understand AI and ML workloads running on Kubernetes.

---

## llm-d inference serving

KubeStellar Console now ships first-class monitoring for
[llm-d](https://llm-d.ai) inference serving. The card suite under
`web/src/components/cards/llmd/` covers:

- **EPP routing and endpoint health** — routing decisions and model endpoint
  health (`EPPRouting.tsx`, `EPPHealthCard.tsx`)
- **Autoscaler status** — inference autoscaling state alongside the workload
- **KV-cache monitoring** — cache behavior for serving workloads
  (`KVCacheMonitor.tsx`)
- **Hardware leaderboards** — benchmark data for the GPUs the workloads run on
  (`HardwareLeaderboard.tsx`, `BenchmarkHero.tsx`)

The point is a single view across disaggregated serving topologies, so an
operator can answer "is inference healthy, and why" without opening one
dashboard per component.

## Drasi reactive pipelines

The second suite covers
[Drasi](https://drasi.io) change data capture: continuous queries, sources,
and reactions, across Drasi deployment modes (drasi-lib, drasi-server, and
drasi-platform). The card suite under `web/src/components/cards/drasi/`
includes a reactive-graph canvas that draws the pipeline topology, pipeline
configuration modals, and 60+ unit tests around the graph utilities. Drasi
adoption is already tracked in the adopters list with an install mission
verified end-to-end by a Drasi maintainer.

## kagent / kagenti integration

The third suite manages the agent lifecycle itself. `KagentAgentListCard` and
`KagentStatusCard` surface kagent agents and their state through
MCP-compatible interfaces, so the console that watches your workloads can also
watch the agents operating on them.

---

## Quality work around the milestone

The v0.4 milestone carried a quality program alongside the features, and the
release notes enumerate it:

- **Nightly E2E for the llm-d guides** — `.github/workflows/nightly-llmd-guides.yml`
  runs the eight-guide matrix (`scripts/llmd-guides/`: basic-inference,
  multi-model, gateway, epp-config, autoscaler, model-mesh, custom-metrics,
  workload-variant-autoscaler) nightly on OpenShift runners, with per-guide
  status reporting. Of the eight, `workload-variant-autoscaler` is exercised
  end-to-end (InferenceService deploy, reconciliation, scaling verification);
  the other seven run scaffold-level checks (cluster-access validation) while
  their full implementations remain open, as the scripts' own headers and
  `scripts/llmd-guides/README.md` status table record.
- **Nine languages** — the UI ships `de`, `en`, `es`, `fr`, `hi`, `it`, `ja`,
  `pt`, and `zh` locale bundles, lazy-loaded, with an i18n compliance E2E spec
  holding the line.
- **Accessibility** — keyboard activation for card rows, drill-downs, cluster
  clickables, and dropdown menus landed in this cycle; ARIA coverage and
  remaining `window.confirm()` replacements are in progress.
- **Auth hardening** — JWT signature validation before request exemption, GA4
  telemetry on auth failure paths, and the agentFetch migration for kc-agent
  calls.

---

## Getting v0.4.0

As published in the release notes:

```bash
# Helm
helm repo add kubestellar-console https://kubestellar.github.io/console && \
  helm install kc kubestellar-console/kubestellar-console

# Quick start
curl -sSL https://raw.githubusercontent.com/kubestellar/console/v0.4.0/start.sh | bash

# Container image
docker pull ghcr.io/kubestellar/console:v0.4.0

# kc-agent (agent binary)
brew install kubestellar/tap/kc-agent
```

The console itself has no Homebrew formula by design; `brew install` covers
`kc-agent`, the local agent binary. The reasoning is documented in
[docs/HOMEBREW.md](https://github.com/kubestellar/console/blob/main/docs/HOMEBREW.md).

Or skip all of it and evaluate at
[console.kubestellar.io](https://console.kubestellar.io) — demo data is built
in for the hosted instance, no cluster required.

---

## What the release is not

The v0.4 milestone is not finished by this tag. The roadmap is explicit that
the milestone completes when its measurement and community gates do: the
adoption-metrics document still has `_TBD_` fields that need owner analytics
access, the adopters program still needs production-tier adopters, and
contributor-onboarding items remain open. The GitOps integration milestone
(Flux + Argo CD observability parity) is scoped for later in the roadmap, with
its RFC in `docs/plans/GITOPS-INTEGRATION-RFC.md`.

> **Postscript (December 18, 2026):** the GitOps integration milestone's
> implementation tracks have since landed — Flux Source coverage and the
> GitOps dashboard preset (#25340), the declarative `ConsoleConfiguration`
> surface (#25370/#25989/#25990), and the Mission Control workflows: Flux
> deep links, guided missions on degraded rows, and ApplicationSet
> grouped-rollout views (#25988/#25992/#25998). The operator walkthrough is
> `docs/integrations/gitops-workflows.md`. What remains is the RFC's Phase 4
> GA hardening (#26059): end-user docs, adoption reporting and release
> messaging — this note is its first piece.

Stating the gap plainly is part of the announcement: the version number marks
the feature work, and the community and measurement work continues.

---

## Get involved

- **Evaluate**: [console.kubestellar.io](https://console.kubestellar.io), zero
  install, demo data built in.
- **Self-host**: follow the install section above or
  [docs/deploy.md](https://github.com/kubestellar/console/blob/main/docs/deploy.md).
- **Add your organization** to [ADOPTERS.md](https://github.com/kubestellar/console/blob/main/ADOPTERS.md) —
  the tiers (production, development, evaluation) describe how far your
  deployment has gone, with evidence criteria for each.
- **Contribute a card** for your CNCF project in
  [console-marketplace](https://github.com/kubestellar/console-marketplace).
- **Join the community**: CNCF Slack `#kubestellar-dev`, or the
  [community channels](https://github.com/kubestellar/console/blob/main/docs/COMMUNITY.md)
  listed in docs/COMMUNITY.md.

---

*KubeStellar Console is open source under Apache 2.0 and part of the
[KubeStellar](https://kubestellar.io) project.*
