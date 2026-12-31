# Security Self-Assessment: KubeStellar Console

This document follows the [CNCF TAG-Security self-assessment template](https://github.com/cncf/tag-security/blob/main/assessments/guide/self-assessment.md).

> **Scope:** This assessment covers **[kubestellar/console](https://github.com/kubestellar/console)** only — the multi-cluster Kubernetes dashboard and its local agent (`kc-agent`). It does **not** cover [KubeStellar Core](https://github.com/kubestellar/kubestellar), the multi-cluster orchestration control plane. Console is a standalone project that connects to any Kubernetes cluster via standard kubeconfig; it does not depend on KubeStellar Core to function.

> **Assessment scope refresh (2026-12):** this document was reviewed by TAG-Security in April 2026, before the v0.4 "AI-Native Observability" surface landed. The December 2026 refresh adds the v0.4 actors and trust boundaries (Drasi connections, the kagenti A2A client, llm-d EPP cards) and the Google Analytics 4 data flow to the Data Storage Summary, so the assessment covers the feature set a third-party audit would examine today. The TAG-Security review predates this scope; its structural findings still apply.

> **GitOps Phase 4 security review (2026-12-31, closing the RFC's security-review deliverable):** the GitOps integration milestone's RFC names "Security review" as a Phase 4 (GA hardening) deliverable. This review adds the GitOps surfaces to the assessment: the `ConsoleConfiguration` reconciler's controller-triggered ingestion path (the Actors, Actions, Deployment Architecture, and Security Functions tables below), the Flux/Argo CD control planes as read-only data sources, and the precedence and read-only contracts the declarative-config surface enforces. It closes what the Phase 4 tracker left untracked (the tracker #26059 closed on its four delivered boxes; this review is the fifth deliverable's record).

## Table of Contents

- [Metadata](#metadata)
- [Overview](#overview)
- [Self-Assessment Use](#self-assessment-use)
- [Security Functions and Features](#security-functions-and-features)
- [Project Compliance](#project-compliance)
- [Secure Development Practices](#secure-development-practices)
- [Security Issue Resolution](#security-issue-resolution)
- [Appendix](#appendix)
  - [Deployment Architecture](#deployment-architecture)
  - [Data Storage Summary](#data-storage-summary)

## Metadata

| | |
|---|---|
| **Software** | [KubeStellar Console](https://github.com/kubestellar/console) |
| **Security Provider** | No — Console is a user-facing dashboard, not a security tool |
| **Languages** | Go (backend), TypeScript/React (frontend) |
| **SBOM** | Not generated today: no release SBOM artifact ships with the stable or nightly channels and the release pipeline has no SBOM step. The OpenSSF Best Practices badge (Silver, 100%) documents the current supply-chain posture; an SBOM remains future work and is tracked as a supply-chain hardening item, not an imminent release feature |

## Overview

### Background

KubeStellar Console is an AI-powered multi-cluster Kubernetes dashboard that provides:

- **Cluster management** — Visual overview of resources across multiple Kubernetes clusters
- **Guided install missions** — Step-by-step deployment of CNCF projects with pre-flight checks, validation, and rollback
- **AI-assisted operations** — Natural language queries about cluster state via MCP (Model Context Protocol) bridge
- **Real-time monitoring** — WebSocket-powered live event streaming from connected clusters

### Actors

| Actor | Description |
|-------|-------------|
| **Console User** | Authenticated (GitHub OAuth) or unauthenticated (demo mode) user accessing the web dashboard |
| **kc-agent** | Local agent running on user's machine that bridges browser to local kubeconfig and MCP servers |
| **AI Provider** | External service (Claude, OpenAI, or Gemini) that processes natural language queries via MCP |
| **Kubernetes API** | Target clusters accessed via kubeconfig contexts |
| **Netlify Functions** | Serverless backend for the hosted console.kubestellar.io deployment |
| **Drasi Server (user-configured)** | External Drasi change-feed server the user connects to through the Drasi card suite's connections modal (a user-entered `(name, mode, url)` tuple); Console reads query, source, and reaction state from it and never writes |
| **kagent/kagenti Controller (user-configured)** | External agent controller the kagenti card suite connects to (`status`, `list_agents`, `discover`, `invoke` operations through the A2A client); reached only when the user configures the endpoint |
| **Google Analytics 4** | Third-party analytics property for the hosted console.kubestellar.io deployment; receives the `ksc_*` UI events and coarse session metrics described in the Data Storage Summary |
| **`ConsoleConfiguration` author** | Whoever holds create/update on the `ConsoleConfiguration` CR in the cluster that hosts the console deployment (the Helm chart's RBAC grants the read verbs plus status update to the console's ServiceAccount, never authoring verbs). A declaration changes the stock defaults every fresh browser of that console instance sees; the declaration is defaults-only, never an override of a per-user setting (the reconciliation contract's rule 1, [`GITOPS-TRACK2-CONSOLECONFIG-CONTRACT.md`](../plans/GITOPS-TRACK2-CONSOLECONFIG-CONTRACT.md)) |
| **Flux / Argo CD control planes** | The GitOps operators running in the connected clusters, read as data sources: the console's GitOps cards List and aggregate their CRDs (`Application`, `ApplicationSet`, `Kustomization`, `HelmRelease`) and watch their controller status fields; the console never writes to them. The guided-mission launcher on a degraded rollout is a read-only `troubleshoot` mission, not a GitOps write |

### Actions

| Action | Actor | Description |
|--------|-------|-------------|
| View cluster resources | Console User | Browse pods, deployments, services, events across connected clusters |
| Execute mission | Console User | Run guided install/uninstall missions on target clusters |
| AI chat query | Console User → AI Provider | Ask natural language questions about cluster state |
| Connect clusters | kc-agent | Discover and tunnel local kubeconfig contexts to hosted Console |
| Authenticate | Console User | Sign in via GitHub OAuth 2.0 |
| Connect a Drasi server | Console User → Drasi Server | Enter an external Drasi endpoint in the connections modal and read its change-feed state (read-only; the connection tuple persists to localStorage) |
| Invoke a kagenti agent | Console User → kagent/kagenti Controller | Discover, list, and invoke agents on a user-configured controller through the A2A client |
| Browse llm-d routing state | Console User | View EPP routing, model endpoint health, and autoscaler cards sourced from the connected cluster's llm-d resources |
| Declare console defaults | `ConsoleConfiguration` author → Console backend | Author a `ConsoleConfiguration` CR in the hosting cluster; the console's in-process reconciler watches it and applies the declaration as the stock defaults served to fresh browsers (defaults-only; a per-user setting is never overwritten, per the contract's rule 1) |
| Read GitOps state | Console User → Flux / Argo CD control planes | View drift, sync, and health cards sourced from the connected clusters' Flux and Argo CD CRDs (read-only List/Watch through the console's Kubernetes clients; the console holds no write verbs against those CRDs) |
| Launch a guided GitOps mission | Console User | Launch a read-only `troubleshoot` mission from a degraded rollout row (names the resource, controller kind, and failure family for the AI assistant; no GitOps write is performed) |

### Goals

- Provide authenticated access to Kubernetes cluster information over HTTPS (TLS 1.2+ enforced by Netlify for the hosted deployment; user-configured TLS for self-hosted). All API endpoints except `/health` and demo-mode routes require a valid JWT session token.
- Never store or transmit Kubernetes credentials to the server. In the hosted deployment (`console.kubestellar.io`), `kc-agent` runs on the user's local machine, reads `~/.kube/config` locally, executes `kubectl` commands locally, and returns only JSON-serialized resource data (pods, deployments, events, etc.) to the Console backend via an authenticated WebSocket tunnel. The kubeconfig file contents — including certificates, tokens, and private keys — never leave the user's machine. See [Deployment Architecture](#deployment-architecture) for a diagram of both hosted and self-hosted data flows.
- Enforce principle of least privilege by inheriting the user's existing Kubernetes RBAC. Console does not create its own ServiceAccount, ClusterRole, or any Kubernetes RBAC objects. The `kc-agent` executes `kubectl` using whatever kubeconfig contexts the user has configured. If a user's kubeconfig grants only `get` access to pods in namespace `default`, Console can only display those pods — it cannot escalate privileges. The Console backend itself has no Kubernetes credentials; it is exactly as privileged as the user's kubeconfig, no more.
- Protect user sessions with JWT tokens validated on every API request
- Prevent cross-site scripting (XSS) and other web application attacks

### Non-Goals

- Console does **not** manage Kubernetes RBAC policies — it inherits existing permissions
- Console does **not** provide network security or service mesh capabilities
- Console does **not** persistently store raw Kubernetes resource data on the server — pods, deployments, and services are fetched on-demand via the Kubernetes API. See [Data Storage Summary](#data-storage-summary) for details on what is persisted.
- Console is **not** a secrets management tool

## Self-Assessment Use

This self-assessment is created by the KubeStellar Console maintainers to perform an internal analysis of the project's security. It is intended to assist TAG-Security in their joint assessment and to identify areas for improvement.

## Security Functions and Features

### Critical

| Component | Description |
|-----------|-------------|
| **GitHub OAuth 2.0** | Primary authentication mechanism; no passwords stored. OAuth scope is limited to `user:email` ([`auth.go:179`](https://github.com/kubestellar/console/blob/main/pkg/api/handlers/auth.go#L179)). Server-side state tokens with 10-minute expiry prevent CSRF during the OAuth redirect flow. |
| **JWT Session Tokens** | Session tokens signed with HMAC-SHA256 (HS256). Algorithm enforcement: the JWT parser accepts **only** HS256 via `jwt.WithValidMethods([]string{"HS256"})` ([`auth.go:36`](https://github.com/kubestellar/console/blob/main/pkg/api/middleware/auth.go#L36)), preventing algorithm confusion attacks. The `none` algorithm and all non-HMAC methods are rejected at parse time. Defense-in-depth: the keyfunc additionally verifies the token's signing method is `*jwt.SigningMethodHMAC` before returning the secret. **Secret management:** In production, the JWT secret must be provided via the `JWT_SECRET` environment variable — the server refuses to start without it ([`server.go:170`](https://github.com/kubestellar/console/blob/main/pkg/api/server.go#L170)). In development mode, a 32-byte (256-bit) cryptographically random secret is generated per server startup via `crypto/rand.Read()`. **Token lifetime:** 7 days (168 hours) with automatic silent refresh when 50% of the lifetime has elapsed. **Storage:** JWT is stored in an HttpOnly cookie (`kc_auth`) with `SameSite=Lax` for CSRF protection. The `Secure` flag is set when the deployment URL uses HTTPS (always true for the hosted deployment; conditional for local development on `http://localhost`). The JWT is not included in URL query parameters or redirect URLs. **Revocation:** Two-tier revocation system using JTI (JWT ID) claims — an in-memory cache for fast lookups backed by persistent SQLite storage that survives server restarts. Tokens are revoked on explicit logout and on refresh (old token revoked before new token issued). |
| **kubeconfig isolation** | Kubernetes credentials never leave the user's machine. See [Deployment Architecture](#deployment-architecture) for details. |
| **HTTPS transport** | All production traffic encrypted via TLS. Hosted deployment uses Netlify's automatic TLS (1.2+). Self-hosted deployments use user-configured TLS termination (ingress controller or reverse proxy). |
| **WebSocket authentication** | Hub WebSocket connections use first-message authentication: the client must send a `{"type":"auth","token":"..."}` JSON message within 5 seconds of connection. The token is validated via the same `ParseJWT` function used by HTTP routes (HS256-only, revocation-checked). Connections idle for more than 90 seconds are terminated. Server-side ping/pong keepalive runs every 30 seconds. |

### Security Relevant

| Component | Description |
|-----------|-------------|
| **Content Security Policy** | HTTP headers restrict script sources and frame embedding |
| **CORS configuration** | API restricts cross-origin requests to known Console origins |
| **Input sanitization** | User inputs (search queries, mission parameters) sanitized before rendering |
| **Dependency scanning** | Dependabot, npm audit, and CodeQL identify vulnerable dependencies |
| **Post-build safety checks** | Automated post-build verification scans production bundles for Vite define corruption, missing critical chunks, MSW leakage, and bundle size regressions |
| **`ConsoleConfiguration` ingestion (read-only reconciler)** | The declarative-config surface enforces the RFC's security section structurally. **Write separation:** the console's in-process controller uses the dynamic client for List/Watch on `ConsoleConfiguration` objects and `UpdateStatus` on its own object's status subresource only; there is no Create/Update/Patch/Delete of the declaration or of any workload object ([`pkg/consoleconfig/controller.go`](https://github.com/kubestellar/console/blob/main/pkg/consoleconfig/controller.go)); the reconciler itself is pure, touching no cluster and no per-user store ([`pkg/consoleconfig/reconcile.go`](https://github.com/kubestellar/console/blob/main/pkg/consoleconfig/reconcile.go), contract rule 1). **Read API:** `GET /api/console-configuration` serves the resolved snapshot; the handler never writes ([`pkg/api/handlers/consoleconfig/consoleconfig.go`](https://github.com/kubestellar/console/blob/main/pkg/api/handlers/consoleconfig/consoleconfig.go)). **Precedence:** browser-local-over-declaration, enforced client-side in the frontend merge, so a declaration only ever changes what a fresh browser sees. **Secrets excluded:** `spec.settings` is a closed schema (`x-kubernetes-preserve-unknown-fields: false`) listing only non-sensitive fields; secret-shaped fields are rejected with a visible status condition, and a failed resolution leaves the previous snapshot standing (all-or-nothing). **Fail-open default:** a cluster without the CRD keeps compiled-in defaults; controller failures are logged, never fatal. |
| **GitOps card reads (read-only CRD aggregation)** | The Flux and Argo CD surfaces List and aggregate the operators' CRDs through the console's existing Kubernetes clients within a bounded query timeout (15s); the console holds no write verbs against them. The guided-mission launcher from a degraded rollout is a read-only `troubleshoot` mission (controller-neutral status aggregation, per the RFC's own security review item); no reconcile/sync/rollback action is exposed. |

## Project Compliance

KubeStellar Console does not currently hold formal compliance certifications. The project follows:

- **CNCF Code of Conduct** — Adopted and enforced
- **Apache License 2.0** — CNCF-compatible open-source license
- **DCO (Developer Certificate of Origin)** — Required for all contributions
- **OpenSSF Scorecard** — Automated weekly scoring

## Secure Development Practices

### Development Pipeline

| Practice | Implementation |
|----------|---------------|
| **Static Analysis (Go)** | CodeQL with extended security queries, gosec, nilaway |
| **Static Analysis (TypeScript)** | CodeQL with extended queries, ESLint, TypeScript strict mode null checks |
| **Dependency Management** | Dependabot (Go, npm, GitHub Actions), weekly automated updates |
| **Container Scanning** | Planned — container image vulnerability scanning not yet integrated into CI/CD |
| **Secret Detection** | GitHub repository-level secret scanning enabled; CI/CD integration planned |
| **Code Review** | All changes require PR review; direct commits to main prohibited |
| **Signed Commits** | DCO sign-off required on all commits |
| **Branch Protection** | Main branch protected; CI must pass before merge |
| **Post-Merge Verification** | Automated Playwright E2E tests run against the deployed production site after each merge, targeted by issue labels and changed file paths |


### Analytics Privacy Stance

The hosted deployment collects anonymous usage telemetry through Google Analytics 4, gated by a user-facing opt-out (`ksc_analytics_opted_out` / `ksc_analytics_opted_in` events record the choice itself; opting out clears the `_ga` and `_ksc` cookies and the client/session identifiers from localStorage). Transport is a first-party proxy, not a direct browser call to google-analytics.com: the browser posts base64-encoded payloads to `/t/g/collect` (a Netlify function that rewrites a decoy measurement ID - visible in the source, pointed at a non-existent property - to the real one held in a Netlify environment variable, forwards the user IP for GA4's geolocation, and rate-limits at 500 requests per hour per client). What GA4 receives is limited to UI events and coarse session metrics (the `ksc_*` event set, page views, session duration, geography, traffic source); what it never receives is cluster resource data, kubeconfig material, credentials, or free-text AI chat content. Self-hosted deployments do not report to the Console project's GA4 property (the real measurement ID is a hosted-deployment secret). The event inventory and its GA4 query bases are documented in `docs/ADOPTION-METRICS.md`, whose GA4 section records the consent-gate caveat: funnel stage 1 counts engaged users only.

### Communication Channels

| Channel | Address |
|---------|---------|
| **Internal (maintainers)** | [kubestellar-dev-private@googlegroups.com](mailto:kubestellar-dev-private@googlegroups.com) |
| **Incoming (users)** | GitHub Issues, [#kubestellar-dev Slack](https://cloud-native.slack.com/channels/kubestellar-dev) |
| **Security Announcements** | [kubestellar-security-announce@googlegroups.com](mailto:kubestellar-security-announce@googlegroups.com) |

## Security Issue Resolution

### Responsible Disclosure Process

Vulnerability reports should be submitted via [GitHub Security Advisories](https://github.com/kubestellar/console/security/advisories) (preferred) or sent to [kubestellar-security-announce@googlegroups.com](mailto:kubestellar-security-announce@googlegroups.com). See [SECURITY.md](https://github.com/kubestellar/console/blob/main/SECURITY.md) for full details.

### Response Timeline

| Step | Timeline |
|------|----------|
| **Acknowledgment** | Within 3 working days |
| **Initial Assessment** | Within 5 working days |
| **Patch Development** | Critical: 72 hours; High: 7 days |
| **Public Disclosure** | After patch is available, coordinated with reporter |

### Incident Response

The security response team (listed in [SECURITY_CONTACTS](https://github.com/kubestellar/console/blob/main/SECURITY_CONTACTS)) triages all reports. Critical vulnerabilities trigger an immediate patch release; non-critical issues are addressed in the next scheduled release.

## Appendix

### Deployment Architecture

The following diagram shows the full system architecture including all integration points:

```mermaid
graph TB
    User["User"]
    GitHub["OAuth"]
    Backend["Backend :8080"]
    Browser["Browser"]
    MCP["MCP Bridge"]
    K8s["K8s Clusters"]
    Agent["kc-agent :8585"]
    CLI["AI Agent"]
    OpsStdio["ks-ops MCP"]
    DeployStdio["ks-deploy MCP"]
    AI["AI API"]
    Drasi["Drasi Server (user-configured)"]
    Kagenti["kagenti Controller (user-configured)"]
    GA4["Google Analytics 4"]

    User -- invokes --> CLI
    Browser -- OAuth --> Backend
    Browser -- auth --> GitHub
    GitHub -- token --> Backend
    Backend -- JWT --> Browser
    Backend -- REST/WS --> Browser
    Browser -- WS --> Agent
    Backend -- MCP --> MCP
    MCP -- K8s --> K8s
    Agent -- kubectl --> K8s
    OpsStdio -- K8s --> K8s
    DeployStdio -- K8s --> K8s
    CLI -- stdio --> OpsStdio
    CLI -- stdio --> DeployStdio
    CLI -- MCP --> Agent
    Backend -- chat --> AI
    CLI -- prompt --> AI
    Browser -- reads state --> Drasi
    Browser -- A2A calls --> Kagenti
    Browser -- "ksc_* events via first-party proxy" --> GA4
    ConsoleConfigAuthor["ConsoleConfiguration author (hosting-cluster RBAC)"]
    HostCluster["Hosting cluster (console CRDs)"]
    FluxArgo["Flux / Argo CD control planes (connected clusters)"]

    ConsoleConfigAuthor -- authors CR --> HostCluster
    Backend -- "List/Watch (read verbs) + UpdateStatus" --> HostCluster
    Backend -- "reads CRDs (List only)" --> FluxArgo
```

KubeStellar Console supports two deployment modes with different security boundaries:

```
Hosted Mode (console.kubestellar.io)
════════════════════════════════════

  User's Local Machine                          Netlify CDN
 ┌─────────────────────────────┐              ┌───────────────────────┐
 │  kc-agent (127.0.0.1:8585)  │   WebSocket  │  Console Frontend     │
 │  ┌─────────────────────────┐│   (wss://)   │  (React SPA)          │
 │  │ Reads ~/.kube/config    ││◄────────────►│                       │
 │  │ Executes kubectl        ││  JSON only:  │  Netlify Functions     │
 │  │ locally                 ││  pods, svcs, │  (serverless backend)  │
 │  └───────────┬─────────────┘│  events,     └───────────────────────┘
 │              │               │  deployments          ▲
 │              ▼               │                       │ HTTPS
 │  ┌─────────────────────────┐│                       │
 │  │ Kubernetes Clusters     ││              ┌────────┴──────────────┐
 │  │ (via kubeconfig RBAC)   ││              │  User's Browser        │
 │  └─────────────────────────┘│              │  (dashboard UI)       │
 └─────────────────────────────┘              └───────────────────────┘

 ▲ kubeconfig credentials NEVER                 Only JSON resource data
   cross this boundary                          crosses the network


Self-Hosted Mode (localhost:8080)
════════════════════════════════

 ┌───────────────────────────────────────────────────┐
 │  Single Machine / Pod                             │
 │  ┌──────────────────────┐  ┌────────────────────┐ │
 │  │ Go Backend (:8080)   │  │ kc-agent           │ │
 │  │ REST API + WebSocket │◄►│ kubectl + MCP      │ │
 │  │ OAuth + JWT Auth     │  │ reads kubeconfig   │ │
 │  └──────────────────────┘  └─────────┬──────────┘ │
 │                                      │              │
 │                            ┌─────────▼───────────┐  │
 │                            │ Kubernetes API      │  │
 │                            │ (user's RBAC)       │  │
 │                            └─────────────────────┘  │
 └───────────────────────────────────────────────────┘
   kubeconfig stays on this machine in both modes
```

**Key security properties:**

- **kc-agent binds to `127.0.0.1` only** ([`server.go:466`](https://github.com/kubestellar/console/blob/main/pkg/agent/server.go#L466)) — it is not accessible from the network.
- **In hosted mode**, the WebSocket tunnel between kc-agent and the Console backend carries only JSON-serialized Kubernetes resource data (pod specs, deployment status, event lists, etc.). Kubeconfig file contents — including certificates, bearer tokens, and private keys — are never transmitted.
- **In self-hosted mode**, the Go backend and kc-agent run on the same machine. The backend reads kubeconfig via the standard `client-go` library (`clientcmd.LoadFromFile`). No credentials leave the host.
- **kc-agent does expose localhost-only endpoints** (`/kubeconfig/import`, `/kubeconfig/preview`) that accept kubeconfig YAML for importing new cluster contexts. These are bound to `127.0.0.1:8585` and are not reachable from the hosted Console or any external network.
- **The `ConsoleConfiguration` reconciler reads the hosting cluster, never writes workload objects**: the in-process controller's dynamic-client use is List/Watch on `ConsoleConfiguration` objects plus `UpdateStatus` on its own object's status subresource ([`pkg/consoleconfig/controller.go`](https://github.com/kubestellar/console/blob/main/pkg/consoleconfig/controller.go)); there is no Create/Update/Patch/Delete of the declaration or of any workload object. The trust boundary this creates is hosting-cluster RBAC: whoever can create or update a `ConsoleConfiguration` in the console's namespace changes the stock defaults every fresh browser of that instance sees. What that author **cannot** do is equally structural: a declaration only ever seeds defaults (a per-user setting is never overwritten, per the reconciliation contract's rule 1, enforced by the pure reconciler touching no per-user store), the settings schema is closed and secret-free (secret-shaped fields are rejected with a visible status condition), a failed resolution leaves the previous snapshot standing, and a cluster without the CRD keeps the compiled-in defaults (controller failures are logged, never fatal). The write-path separation the GitOps RFC's exit criterion names is the read API's own contract: `GET /api/console-configuration` serves the resolved snapshot and never writes ([`pkg/api/handlers/consoleconfig/consoleconfig.go`](https://github.com/kubestellar/console/blob/main/pkg/api/handlers/consoleconfig/consoleconfig.go)); the frontend merge enforces browser-local-over-declaration precedence client-side.
- **The GitOps card surface reads Flux and Argo CD CRDs through the console's existing Kubernetes clients**: List and aggregate within a bounded 15s query timeout, no write verbs, no reconcile/sync/rollback action exposed. The guided-mission launcher on a degraded rollout is a read-only `troubleshoot` mission.

### Data Storage Summary

The following table details all data persisted by KubeStellar Console, server-side, client-side, and - for the hosted deployment - the one third-party analytics flow (Google Analytics 4, the final row):

| Storage | Type | What is Stored | Location | Retention |
|---------|------|----------------|----------|-----------|
| **Backend SQLite** | Relational DB | User accounts, dashboard layouts, card configurations, GPU utilization snapshots, revoked JWT tokens, user analytics events, feature requests | Server: `/data/console.db` | Indefinite |
| **Metrics History** | JSON file | Rolling cluster metrics (CPU/memory %, node counts, pod issues, GPU allocation per node) | kc-agent host: `~/.kc/metrics_history.json` | 7 days |
| **Frontend SQLite (OPFS)** | Browser DB | Cached Kubernetes resource data (pods, deployments, services) for performance | Browser OPFS: `/kc-cache.sqlite3` | Until browser cache cleared |
| **Frontend IndexedDB** | Browser DB | Same as OPFS (fallback when OPFS unavailable) | Browser IndexedDB: `kc_cache` | Until browser cache cleared |
| **localStorage** | Browser KV | User preferences, theme, AI settings, UI state | Browser localStorage | Until browser data cleared |
| **In-memory SSE cache** | Process memory | Short-lived Kubernetes API responses | Server memory | 15-second TTL; lost on restart |
| **Google Analytics 4 (hosted deployment only)** | Third-party analytics, via the first-party `/t/g/collect` Netlify proxy (decoy measurement ID rewritten server-side to the real one; user IP forwarded for geolocation; 500 req/h rate limit) | Page views, unique visitors (client ID), session duration, geography and traffic-source shares, and the `ksc_*` UI events emitted by `web/src/lib/analytics-events/` (card expanded, drill-down opened, agent connect, mission and knowledge-base actions, marketplace install/review, settings and feedback interactions). No cluster resource data, no kubeconfig material, no credentials, and no free-text query content are sent: the events carry event names, timestamps, and coarse UI context only | Google Analytics property for console.kubestellar.io | Until the user opts out (the opt-out clears the `_ga`/`_ksc` cookies and the client/session identifiers from localStorage) or per the GA4 property's data-retention setting |

**Key points:**

- Raw Kubernetes resource data (pods, deployments, services) is **not** stored server-side — it is fetched on-demand and cached only in browser storage and a 15-second in-memory server cache.
- Kubernetes **credentials** never leave the user's machine — the kc-agent proxies requests locally.
- The backend SQLite database stores user preferences and dashboard configuration, plus GPU utilization snapshots for historical trend analysis.
- The kc-agent's metrics history file (`~/.kc/metrics_history.json`) stores 7 days of aggregated cluster health metrics on the user's local machine for AI-assisted trend analysis.

### Known Issues and Areas for Improvement

1. **AI provider data flow** — Queries sent to external AI providers (Claude, OpenAI, Gemini) may include cluster resource names and metadata (namespace names, pod names, event messages). Users should be aware that AI chat queries are processed by third-party services subject to those providers' data handling policies.
2. **Demo mode** — Unauthenticated demo mode uses synthetic data only; no cluster access is possible without authentication.
3. **v0.4 external card connections** — The Drasi connections modal and the kagenti A2A client connect to user-configured external endpoints. Those endpoints receive only the requests the user initiates through the cards (read-only Drasi state queries; agent discover/list/invoke), and the connection tuples (name, mode, URL) persist to the browser's localStorage, never to the server. A user-entered URL is user trust, not project infrastructure: the endpoints' own security posture is outside this assessment's scope, the same way AI provider endpoints are (see item 1).
4. **kc-agent trust model** — The kc-agent runs with the user's local permissions. A compromised kc-agent could access any cluster the user has kubeconfig access to. This is mitigated by the agent binding to `127.0.0.1` only (not accessible from the network) and running as a user-space process (not a privileged daemon).
5. **Hosting-cluster RBAC scope for `ConsoleConfiguration`** The declarative-config surface's trust boundary is whoever holds create/update on the CR in the hosting cluster. The console's own ServiceAccount is read-plus-status only (the Helm chart's RBAC), so the console never authors a declaration; but an operator who grants broader RBAC than the chart ships, or who lets an untrusted party create objects in the console's namespace, has handed that party the ability to change the stock defaults for every fresh browser of the instance. The blast radius is bounded by the contract (defaults-only, closed secret-free settings schema, all-or-nothing resolution), but namespace RBAC hygiene in the hosting cluster is an operator responsibility this assessment names rather than enforces.

### Related Security Documentation

- [SECURITY.md](https://github.com/kubestellar/console/blob/main/SECURITY.md) — Vulnerability reporting process
- [SECURITY_CONTACTS](https://github.com/kubestellar/console/blob/main/SECURITY_CONTACTS) — Security response team
- [HARDCODED_URLS.md](https://github.com/kubestellar/console/blob/main/docs/security/HARDCODED_URLS.md) — Explanation of intentional hardcoded URLs
