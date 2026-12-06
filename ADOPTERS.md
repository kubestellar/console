# Adopters

Listed below are organizations that have adopted, or benefitted from, KubeStellar Console in one way or another. We are delighted to welcome them to the KubeStellar community. If you are using KubeStellar Console in your organization, or benefitting from the KubeStellar Marketplace, Installer Missions, or Solution Missions, we would love to add you to the list below. You can open a pull request against this file directly.

## How to Add Yourself

1. Fork this repository
2. Add your organization to the table below using the schema: `| Organization | Description | Maturity Level | Further Information |`
3. Open a pull request with the title: `📖 docs: add <Organization> to ADOPTERS.md`

If your organization runs KubeStellar Console beyond evaluating it (development/staging or production), also add a row to the matching tier table under [Adopter Tiers](#adopter-tiers) with a link to the evidence described there.

> ⚠️ **Maintainer note**: When opening PRs that restructure this file, always preserve existing adopter entries. Do not replace the file with a blank template.

## Adopters List

| Organization | Description | Maturity Level | Further Information |
| --- | --- | --- | --- |
| KubeStellar | Multi-cluster Kubernetes management | — | Console UI for managing KubeStellar deployments across edge and cloud clusters · [kubestellar.io](https://kubestellar.io) |
| Open Cluster Management | Guided install mission for OCM via KubeStellar Console | Sandbox | [OCM Install Mission](https://console.kubestellar.io/missions/install-open-cluster-management) |
| Notary Project | Guided install mission for Ratify with automated pre-flight checks, Gatekeeper and Ratify deployment via helmfile, signed/unsigned image validation, troubleshooting, and rollback support | Incubating | [Notary Project/Ratify](https://github.com/notaryproject/ratify) |
| OpenCost | Guided install mission for OpenCost via KubeStellar Console, endorsed in [opencost/opencost#3649](https://github.com/opencost/opencost/issues/3649) | Sandbox | [OpenCost](https://opencost.io) · [Install Mission](https://console.kubestellar.io/missions/install-opencost) |
| KitOps | Guided install mission for KitOps via KubeStellar Console, endorsed in [kitops-ml/kitops#1115](https://github.com/kitops-ml/kitops/issues/1115) | Sandbox | [KitOps](https://kitops.ml) · [Install Mission](https://console.kubestellar.io/missions/install-kitops) |
| Cadence | Guided install mission for Cadence Workflow via KubeStellar Console, with engagement tracked in [cadence-workflow/cadence#7830](https://github.com/cadence-workflow/cadence/issues/7830) | N/A | [Cadence](https://cadenceworkflow.io) · [Install Mission](https://console.kubestellar.io/missions/install-cadence-workflow) |
| Easegress | Guided install mission for Easegress via KubeStellar Console, with engagement tracked in [easegress-io/easegress#1510](https://github.com/easegress-io/easegress/issues/1510) | Sandbox | [Easegress](https://github.com/easegress-io/easegress) · [Install Mission](https://console.kubestellar.io/missions/install-easegress) |
| Microcks | Guided install mission for Microcks via KubeStellar Console, with install recipe contributed to the Microcks community repo ([microcks/community#125](https://github.com/microcks/community/pull/125)) and engagement tracked in [microcks/microcks#1997](https://github.com/microcks/microcks/issues/1997) | Sandbox | [Microcks](https://microcks.io) · [Install Mission](https://console.kubestellar.io/missions/install-microcks) |
| kcp | Guided install mission for kcp via KubeStellar Console, with engagement from kcp maintainers in [kcp-dev/kcp#3923](https://github.com/kcp-dev/kcp/issues/3923) | Sandbox | [kcp](https://kcp.io) · [Install Mission](https://console.kubestellar.io/missions/install-kcp) |
| kube-vip | Guided install mission for kube-vip via KubeStellar Console, with upstream collaboration tracked in [kube-vip/kube-vip#1472](https://github.com/kube-vip/kube-vip/issues/1472) | Sandbox | [kube-vip](https://kube-vip.io) · [Install Mission](https://console.kubestellar.io/missions/install-kube-vip) |
| Submariner | Guided install mission for Submariner via KubeStellar Console using the current `subctl` workflow (deploy-broker, join, verify, cross-cluster connectivity), endorsed in [submariner-io/submariner#3907](https://github.com/submariner-io/submariner/issues/3907) | Sandbox | [Submariner](https://submariner.io) · [Install Mission](https://console.kubestellar.io/missions/install-submariner) |
| Kmesh | Guided install mission for Kmesh via KubeStellar Console, with engagement tracked in [kmesh-net/kmesh#1609](https://github.com/kmesh-net/kmesh/issues/1609) | Sandbox | [Kmesh](https://kmesh.net) · [Install Mission](https://console.kubestellar.io/missions/install-kmesh) |
| Drasi | Change data capture for cloud-native applications. Guided install mission verified end-to-end by a Drasi maintainer, with engagement and fixes tracked in [drasi-project/drasi-platform#400](https://github.com/drasi-project/drasi-platform/issues/400) | Sandbox | [drasi.io](https://drasi.io) · [Install Mission](https://console.kubestellar.io/missions/install-drasi) |
| Knative | Serverless compute for Kubernetes. Guided install mission corrected with feedback from a Knative maintainer (minimum Kubernetes version for the Knative 1.21 release, [knative/serving#16475](https://github.com/knative/serving/issues/16475)), with the fix landed in the mission recipe | Graduated | [knative.dev](https://knative.dev) · [Install Mission](https://console.kubestellar.io/missions/install-knative) |

**About the `Maturity Level` column:** this is the CNCF maturity (Sandbox, Incubating, Graduated) of the *upstream project* named in the row, or `N/A` when that project is not in CNCF. It describes the ecosystem reach of the integration, not how deeply the listed organization deploys KubeStellar Console. Adoption depth is tracked separately in the tier tables below.

## Adopter Tiers

The tiers below measure **adoption depth**: how far an organization has taken its KubeStellar Console deployment. They answer the question CNCF due diligence asks first: who runs this software, and how seriously. The install-mission table above cannot answer it: a completed install mission demonstrates the integration works, not that an organization depends on it.

An organization appears in at most one tier, the deepest one it qualifies for. Moving up a tier is a pull request that adds or moves the row and links evidence for the new tier's criteria.

### 🥇 Production Adopters

Organizations running KubeStellar Console in production environments.

**Criteria:** Console is deployed on infrastructure that serves real workloads (not only demos or CI), someone is on call for it, and the organization would notice an outage. Evidence: a public blog post, case study, conference talk, or a maintainer-confirmed statement from the organization naming the deployment and its scope.

| Organization | Console Deployment | Evidence |
| --- | --- | --- |
| *(none yet - be the first)* | | |

### 🥈 Development Adopters

Organizations using KubeStellar Console in development or staging environments.

**Criteria:** Console is deployed on shared or team infrastructure that people use for real development work on a recurring basis (not a one-off trial). Evidence: a public issue, pull request, blog post, or a maintainer-confirmed statement from the organization describing the deployment and its users.

| Organization | Console Deployment | Evidence |
| --- | --- | --- |
| *(none yet)* | | |

### 🥉 Evaluation Adopters

Organizations actively evaluating KubeStellar Console for future use.

**Criteria:** The organization has installed Console (self-hosted or hosted) and is assessing it for a defined use case. Evidence: an issue or discussion in this repository or a public statement naming the evaluation and its scope.

| Organization | Use Case Under Evaluation | Evidence |
| --- | --- | --- |
| *(none yet)* | | |

---

*Want to be listed? We'd love to hear about your use case! Open a PR or reach out to the community.*
