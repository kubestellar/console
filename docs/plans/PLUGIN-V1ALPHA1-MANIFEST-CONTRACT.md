# Plugin RFC Phase 0: `v1alpha1` manifest contract

> Status: Phase 0 deliverable (manifest contract and extension-surface inventory; no loader, sandbox, or runtime)
> RFC: [PLUGIN-ARCHITECTURE-RFC.md](./PLUGIN-ARCHITECTURE-RFC.md) Phase 0
> Tracker: #25404 (Phase 0 scope; Phases 1+ get their own trackers once this contract is reviewed)
> Registry contract: [`web/src/components/cards/card-registry-manifest.json`](../../web/src/components/cards/card-registry-manifest.json) (`schemaVersion: 1`, 356 card types)

---

## What exists today: the extension-surface inventory

Phase 0's inventory task is to state exactly what an out-of-tree author can ship
**today**, because the `v1alpha1` manifest has to describe the same world the
runtime already implements. Three surfaces exist, with different levels of
contract:

### 1. Marketplace presets (declarative, pinned, verified — no code)

The marketplace registry (`kubestellar/console-marketplace` `registry.json`,
fetched read-only by `useCachedMarketplaceItems` in
`web/src/hooks/useMarketplace/demoData.ts`) lists items of three `type`s:
`dashboard`, `card-preset`, `theme`. Every item carries:

| Field | Enforcement today |
| --- | --- |
| `downloadUrl` | Must match `TRUSTED_MARKETPLACE_DOWNLOAD_SOURCES` (`raw.githubusercontent.com` or `github.com`, pathname under `/kubestellar/`) — `assertTrustedMarketplaceDownloadUrl` in `useMarketplace/actions.ts` |
| `sha256` | Required; content is hashed with Web Crypto and compared before anything is persisted — `verifyIntegrity` in `useMarketplace/integrity.ts` |
| `version`, `author`, `tags`, `cardCount`, `screenshot`, `difficulty`, `skills`, `cncfProject` | Display metadata only; not validated |
| `id` | Resolved to an in-tree card type via the `MARKETPLACE_TO_CARD_TYPE` map (`useMarketplace/actions.ts`) for `card-preset` items |

A `card-preset` payload is `{ card_type, config, title }`: it **configures an
existing in-tree card**, never ships one. `card_type` must exist in the registry
(`getDefaultCardSize` reads `CARD_DEFAULT_WIDTHS`); an unknown type produces a
default-sized card that renders the in-tree not-found path. There is no
schema-version handshake between a preset and the console that installs it —
the marketplace validator in the `console-marketplace` repo is the only check,
and it reads this repo's checked-in `card-registry-manifest.json` (the stable
`schemaVersion: 1` contract introduced for exactly that consumer,
`web/src/components/cards/cardRegistryManifest.ts`).

### 2. Dynamic cards (in-browser code, sandboxed, user-authored — no distribution)

`web/src/lib/dynamic-cards/` already runs third-party-shaped card code in a
constrained scope: Tier 1 is declarative JSON (`DynamicCardDefinition_T1`:
`dataSource: static|api`, columns, stats, layout), Tier 2 is TSX transpiled
in-browser by Sucrase and evaluated inside the sandbox of
`dynamic-cards/scope.ts`. The sandbox blocks `window`, `document`, `fetch`,
`XMLHttpRequest`, `localStorage`, `eval`, `Reflect`, `Proxy`, and friends
(`BLOCKED_GLOBALS` in `dynamic-cards/compiler.ts`), and exposes instead: React
hooks, the icon registry, `useCardData`, and `useCardFetch` — the only data
path, routed through `/api/card-proxy` (SSRF-guarded, 15 s timeout, 5 MB
response cap, 30 req/min per user — `pkg/api/handlers/proxy/card_proxy.go`).
Definitions persist per-browser in `localStorage`
(`dynamicCardStore.ts`). This is the runtime a plugin card bundle will reuse
(RFC Phase 1: "Reuse core card shell patterns"); what it lacks is any
distribution, versioning, or install story — nothing outside the browser that
authored it can see it.

### 3. Mission packages (declarative, repo-served — no plugin packaging)

Missions are served read-only from the `kubestellar/console-kb` repo through
`/api/missions/browse` and `/api/missions/file`
(`pkg/api/handlers/missions/handler.go`, GitHub Contents/raw API, mirrored by
the `missions-browse` Netlify function). The interchange shape is
`MissionExport` (`web/src/lib/missions/types.ts`): `version` (today
`kc-mission-v1`), `title`, `description`, `type`, `tags`, `missionClass`
(`fixer | install | orbit`), and `steps` of `{ title, description, command?,
yaml?, validation? }` — validated by `validateMissionExport`, which normalizes
and defaults rather than rejecting. `web/src/lib/missions/fileParser.ts`
already converts YAML/Markdown/JSON to this shape on import. This is the
"declarative mission package" the RFC's Summary names as the second Phase 1
plugin type; like presets, it carries no compatibility range and no integrity
field (the serving repo's Git history is the trust boundary).

**What does not exist anywhere:** shipping new card *code* out-of-tree, a
plugin identity/version lifecycle, a compatibility handshake between an
installed artifact and the console version, or permissions declared up front.
That is the gap the manifest below contracts.

## The `v1alpha1` plugin manifest schema

The RFC's example manifest is reproduced here as the normative draft, with each
field's rationale tied to the inventory above. Format: one
`console-plugin.json` per plugin bundle.

```json
{
  "apiVersion": "console.kubestellar.io/v1alpha1",
  "kind": "ConsolePlugin",
  "metadata": {
    "name": "cncf-flux-observability",
    "displayName": "Flux Observability",
    "version": "0.1.0",
    "publisher": "fluxcd",
    "description": "Adds Flux-focused dashboard cards and missions"
  },
  "spec": {
    "runtime": "frontend-module",
    "extensionPoints": ["card", "mission"],
    "entry": "./dist/index.js",
    "permissions": {
      "network": ["/api/card-proxy"],
      "storage": ["plugin.localState"],
      "kubernetes": []
    },
    "compatibility": {
      "console": ">=0.4.0",
      "cardRegistrySchema": 1,
      "pluginApi": "v1alpha1"
    },
    "integrity": {
      "sha256": "<bundle-digest>"
    }
  }
}
```

### Field-by-field rationale

**`apiVersion` / `kind`** — Kubernetes-shaped envelope so the manifest reads
like the repo's other declarative contracts (`ConsoleConfiguration` CRD,
Track 2). The version is the *plugin API's* version, independent of the
console's own release version; `v1alpha1` matches the RFC's phase naming and
signals no compatibility promise yet.

**`metadata.name`** — the plugin's stable identity (the marketplace `id` role).
DNS-label-shaped, unique within a registry listing; `displayName` is the
user-facing title. `metadata.version` is the plugin's own SemVer, so an update
is a version bump with a new `integrity.sha256`, mirroring how marketplace
registry entries re-pin on change.

**`spec.runtime: "frontend-module"`** — Phase 1 has exactly one runtime value:
a JS module evaluated inside the existing dynamic-card sandbox
(`dynamic-cards/scope.ts`), not a new execution environment. The manifest
deliberately has no `runtime: "backend"` option (Phase 4's sidecar model will
add one; see Non-goals).

**`spec.extensionPoints`** — closed enum for Phase 1: `"card"` and `"mission"`,
matching the RFC's "Initial in-scope plugin types" (frontend card bundles,
mission content plugins). A `"card"` extension reuses the Tier 2 dynamic-card
entry contract (default export registered through
`dynamicCardRegistry.registerDynamicCard`); a `"mission"` extension ships a
`MissionExport`-shaped document (`version: "kc-mission-v1"` today) plus its
loader. Presets and themes are **not** extension points — they are marketplace
item types that keep working exactly as the inventory describes.

**`spec.entry`** — a single module path inside the bundle, resolved relative to
the manifest. One entry, not a file list: the module registers its own cards
and missions through the registration surface, the same shape
`ConsolePluginModule.register(context)` in the RFC defines. Bundles may still
carry static assets (icons, demo data JSON) referenced from the entry module.

**`spec.permissions`** — declared up front, deny-by-default (RFC "Permissions").
The three Phase 1 classes map to what the sandbox already enforces:
- `network` — a list of allowed fetch destinations. Only `/api/card-proxy`
  exists as a data path in the sandbox (`useCardFetch`); an entry naming
  anything else is a Phase 1 load-time rejection, not a runtime surprise.
  External hosts, if ever permitted, are proxied and SSRF-checked by the same
  `card_proxy.go` rules.
- `storage` — plugin-scoped keys only (namespaced, e.g. `plugin.<name>.…`);
  raw `localStorage` stays blocked in the sandbox, so this permission grants a
  host-managed namespace, not the global.
- `kubernetes` — **must be empty in Phase 1.** Kubernetes-derived data reaches
  plugin cards only through host data hooks (`useCardData` over
  `useCached*`/`useCache`), never direct API access; the field exists so the
  schema does not need a breaking change when Phase 4's companion model gives
  it meaning.

**`spec.compatibility`** — the handshake none of today's surfaces have:
- `console` — SemVer range against the console's own release version (the
  `/health` `version` field, `pkg/api/buildinfo.go`). A plugin declaring
  `>=0.4.0` installs only on consoles whose version satisfies the range;
  the check happens at install time and is re-checked on console upgrade, so a
  stale plugin warns instead of half-rendering.
- `cardRegistrySchema` — an integer matched against
  `CARD_REGISTRY_MANIFEST_SCHEMA_VERSION` (currently `1`) in
  `web/src/components/cards/cardRegistryManifest.ts`. This is the existing
  stable contract for "which card types exist"; a plugin that names concrete
  card types (in mission steps or preset-config defaults) depends on it. A
  mismatch rejects at install, the same failure the marketplace validator
  produces for an unknown `card_type`.
- `pluginApi` — pinned to `v1alpha1`; it exists so a future `v1beta1` can
  coexist rather than migrate in place.

**`spec.integrity.sha256`** — required, same algorithm and comparison point as
marketplace items (`verifyIntegrity`). The `signature` field from the RFC's
example is **omitted from `v1alpha1`**: nothing verifies it yet (the signing
bar is Open Question 4), and a schema that carries an unenforced field teaches
authors it matters. Phase 3 adds it with the verification to match.

## Phase 1 decision points the schema leaves open

Recorded here with the default each question falls back to, so the Phase 1
tracker inherits decisions rather than re-litigating them:

1. **Loader source policy** (RFC: "local/self-hosted only, or remote URLs?") —
   Default: the marketplace trusted-source list
   (`TRUSTED_MARKETPLACE_DOWNLOAD_SOURCES`: `github.com`/`raw.githubusercontent.com`
   under `/kubestellar/`) is the only permitted download origin for Phase 1,
   extended per-publisher only when the signing bar (below) exists. Rationale:
   it is the origin policy already enforced for unverified content, and Phase 1
   plugins carry no signature.
2. **Plugin routes** (RFC: "allowed in phase 1, or deferred?") — Default:
   deferred. `registerRoute` stays out of the host context; the sandbox blocks
   `window`/`history`, and routes are the RFC's own "optional future extension
   points" item. A plugin's cards integrate through the add-card flow and
   drill-down patterns only.
3. **SDK surface size** (RFC: "how much of the card registry becomes public
   SDK?") — Default: the registration surface only — the sandbox scope
   (`getDynamicScope`: React hooks, icon registry, `cn`, `useCardData`,
   `useCardFetch`, `Skeleton`, `Pagination`) plus the plugin context from the
   RFC. `CARD_COMPONENTS` and the registries stay internal host plumbing;
   plugins reference card types by string (through `cardRegistrySchema`), never
   by importing them.
4. **Signing bar for "verified publisher"** — Default: absent in Phase 1/2.
   `sha256` integrity plus the trusted-origin list is the entire trust story
   until Phase 3, matching marketplace items today. The bar itself (key
   scheme, where publisher keys live) is a Phase 3 question with security-posture
   weight and gets its own tracker then.
5. **Mission plugin UI** (RFC: "purely declarative, or limited custom UI?") —
   Default: purely declarative for Phase 1. A mission plugin ships
   `MissionExport` documents; custom step UI is not an extension point until
   the card path proves the sandbox in production.

## Non-goals (Phase 0)

- No loader, sandbox, or runtime implementation — the manifest describes the
  world `dynamic-cards/` already implements; Phase 1 wires distribution to it.
- No backend execution, shell access, or raw token/kubeconfig access — carried
  over from the RFC's security constraints verbatim; `permissions.kubernetes`
  stays empty and unenforced-by-anything until Phase 4 defines the companion
  model.
- No signature verification — see decision point 4.
- No migration of marketplace presets or `console-kb` missions to the plugin
  manifest. They keep their current contracts; a preset that wants to ship
  code becomes a plugin, and the two coexist.
- No changes to `web/src/` in this deliverable — the schema lives here, as
  documentation, until the Phase 1 tracker lands a validator.
