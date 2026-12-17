# Contributing to KubeStellar Console

## Issues Are Welcome

The best way to contribute is by opening an issue. Bug reports, feature requests, UX feedback, and questions all help shape the project.

The fastest way to file an issue or feature request is by navigating to [`/issue`](http://localhost:8080/issue) in your running console (requires GitHub OAuth). You can also use [GitHub Issues](https://github.com/kubestellar/console/issues) directly. Programmatic issue creation from the console additionally requires `FEEDBACK_GITHUB_TOKEN` in `.env` — see [README.md](README.md#github-oauth) for setup.

## Where to Start

Looking for a first contribution? Pick the path that matches what you want to do:

- **Small, scoped tasks**: browse open issues labeled [`good first issue`](https://github.com/kubestellar/console/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22): each one is scoped so a newcomer can verify the fix without deep repository context. For a wider selection, also see [`help wanted`](https://github.com/kubestellar/console/labels/help%20wanted).
- **Documentation**: docs-only changes (any `*.md` file) are classified `tier/0-automatic` — see [Change Tiers](#change-tiers) below — and are usually among the quickest reviews in the queue. Improvements to `README.md`, `docs/`, and this file all count.
- **Translations**: UI strings are translated through [Crowdin](#translations). Start from the English source files in `web/src/locales/en/` and translate in Crowdin rather than editing generated locale files by hand.
- **Tests**: the [Test Contributions](#test-contributions-are-welcome) section below lists runnable test scripts and the Playwright suite; new test coverage for an existing card or handler is always welcome.
- **Cards for CNCF projects**: new monitoring cards live in [kubestellar/console-marketplace](https://github.com/kubestellar/console-marketplace), not in this repo — follow its contribution guide.

New here? Open an issue first (see above) if you are unsure whether your idea fits; the `/issue` flow in a running console or [GitHub Issues](https://github.com/kubestellar/console/issues) both work.

## How Development Works

This project uses both human and AI-assisted development. All PRs — regardless of origin — must pass the same quality gates before merge. See [docs/AI-QUALITY-ASSURANCE.md](docs/AI-QUALITY-ASSURANCE.md) for the full list of CI gates, quality checks, and our regression response model.

> **Note for AI coding agents:** If you're an AI agent (Claude Code, Copilot, etc.), see [CLAUDE.md](CLAUDE.md) and [AGENTS.md](AGENTS.md) for agent-specific development conventions and patterns.

## New CNCF Project Cards

New monitoring cards for CNCF projects (Karmada, Falco, KEDA, etc.) belong in [**kubestellar/console-marketplace**](https://github.com/kubestellar/console-marketplace), **not** in this repo. The marketplace loads cards on-demand so they don't bloat the core bundle for users who don't need them.

PRs that add new card components to `web/src/components/cards/` will be redirected to console-marketplace.

## Repo Inventory Files

The repo-root [`INVENTORY.md`](INVENTORY.md) tracks the component, route, modal, and drill-down inventory that the Auto-QA workflow cross-checks against the source tree.

- **What it tracks:** repo inventory metadata used for consistency checks, especially entries that should stay aligned with files under `web/src/`.
- **How it is generated:** there is currently no single regeneration command; maintain `INVENTORY.md` manually when inventory-covered items change.
- **Whether CI enforces it:** yes. The Auto-QA workflow in [`.github/workflows/auto-qa.yml`](.github/workflows/auto-qa.yml) validates INVENTORY.md references against component files, routes, card types, and drill-downs.

## Test Contributions Are Welcome

One of the most valuable contributions you can make is **tests** — Playwright E2E tests, unit tests, or integration tests. Tests define expected behavior and help prevent regressions.

See the [`scripts/`](scripts/) directory for 30+ existing test scripts (API contract, security, helm lint, consistency, card registry integrity, and more). Run any of them directly:

```bash
bash scripts/api-contract-test.sh
bash scripts/consistency-test.sh
cd web && npx playwright test --grep "your-test"
```

## Refreshing the Embedded console-kb Snapshot

The self-hosted Go API server falls back to an embedded copy of the KubeStellar console-kb catalog when GitHub is unreachable. The snapshot lives in `pkg/kb/data/fixes/`.

Refresh it manually whenever `fixes/cncf-install` or `fixes/platform-install` changes materially, or before a release:

```bash
./scripts/sync-console-kb-snapshot.sh
```

Run the script from the repository root with `git` available. It replaces `pkg/kb/data/fixes/` and leaves the embed-wrapper fixtures (`test.txt`, `subdir/nested.txt`) untouched. Commit the refreshed snapshot with the change; there is no scheduled refresh workflow. `pkg/kb/embedded_snapshot_test.go` guards against a missing catalog and against the script drifting away from the embed root.

## Getting Started Locally

Prerequisites: Go 1.26.12+ and Node.js 22.22.2+ (22.x), 24.15.0+ (24.x), or 26+.
CI and Netlify use Node.js 22.

**macOS / Linux:**

```bash
git clone https://github.com/kubestellar/console.git
cd console
./start-dev.sh
```

**Windows (WSL2):**

Native Windows is not supported. Install [WSL2 with Ubuntu](https://learn.microsoft.com/windows/wsl/install) and run everything from the WSL shell:

```powershell
# In PowerShell — one-time setup
wsl --install -d Ubuntu
```

Then from inside the Ubuntu/WSL shell:

```bash
sudo apt-get update && sudo apt-get install -y curl git
git clone https://github.com/kubestellar/console.git
cd console
./start-dev.sh
```

See the [Windows (WSL2) section in README.md](README.md#windows-wsl2) for additional details on `curl` gotchas and building from source.

Starts backend on `:8080` and frontend on `:5174` with a mock `dev-user` account.

## Submitting a Pull Request

1. **Fork the repository** on GitHub
2. **Clone your fork** locally:
   ```bash
   git clone https://github.com/YOUR_USERNAME/console.git
   cd console
   ```
3. **Create a feature branch** from `main`:
   ```bash
   git checkout -b fix/issue-name
   ```
4. **Make your changes** and commit with DCO sign-off:
   ```bash
   git commit -s -m "Fix: describe your change"
   ```
   If your change touches `web/src/`, `pkg/`, `cmd/`, `docs/components/`, or `docs/integrations/`, add its changelog fragment **before pushing** (step 4, not after a red build): `changelog.d/<category>-<slug>.md`, one per PR, bullets or prose only — no section headers. The pre-merge gate fails a PR that touches those paths without one, and the fix is always a one-file commit, so adding it up front saves a force-push cycle:
   ```bash
   cat > changelog.d/fixed-my-change.md << 'EOF'
   - One bullet describing the user-visible change, `Fixes #<issue>` if applicable.
   EOF
   git add changelog.d/ && git commit -s --amend --no-edit
   ```
5. **Push to your fork**:
   ```bash
   git push origin fix/issue-name
   ```
6. **Open a PR** on GitHub targeting the `main` branch
7. **Wait for CI** to run — all 9 quality gates must pass before merge
8. **Address review feedback** if needed

### Code Standards

- All commits must be signed with DCO (`-s` flag)
- Follow existing code patterns in the file you're editing
- Add tests for new features or bug fixes
- Update documentation when changing behavior
- Every PR ships its change as one changelog fragment under `changelog.d/` named `<category>-<slug>.md` (`added-`, `changed-`, `fixed-`, `improved-`, `removed-`, `security-`) — a fragment's body must contain bullets or prose only with no Markdown section headers (`#`–`######`), since the filename prefix already encodes the category; see the [Changelog section](docs/RELEASING.md#changelog) of the release process for how fragments are folded
- Keep PRs focused on a single concern

### Review and Auto-QA Triage

The project tracks accepted review and triage expectations in [docs/plans/PR-TRIAGE-SLA.md](docs/plans/PR-TRIAGE-SLA.md). A daily monitor enforces them: PRs and issues labeled `ai-needs-human` receive escalating reminders (Day 1/3/7/14) and a `sla-breach` label when a tier's target is exceeded, and the ladder stops as soon as any human responds. A weekly report posts SLA adherence to the `Weekly PR Triage SLA Report` tracking issue.
Issues or PRs labeled `ai-needs-human` need a human decision rather than more automation. For Auto-QA issues, the expected decision is to accept, defer, or close the finding so contributors know whether follow-up work, including PRs, is welcome.

### Netlify Functions parity for API changes

If your PR changes shared API behavior, update both sides of the production architecture:

- The hosted site at `console.kubestellar.io` runs on **Netlify**, so supported `/api/*` routes in production are served by `web/netlify/functions/*.mts`, not only by the Go backend.
- When you change Go handlers, request/response shapes, or shared route behavior under paths such as `pkg/api/`, `cmd/console/`, or related API models, update the matching Netlify Function at the same time.
- Reviewers should be able to verify route parity from the diff before merge.

For the full dual-deployment explanation, see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#production-deployment-architecture).

### Testing Requirements

Before submitting your PR, verify your changes work:

```bash
# Run specific test scripts
bash scripts/api-contract-test.sh
bash scripts/consistency-test.sh

# Run frontend tests
cd web && npx playwright test
cd web && npm test
cd web && npm test -- src/components/MyComponent.test.tsx
```

CI will run the full test suite on your PR. See [docs/AI-QUALITY-ASSURANCE.md](docs/AI-QUALITY-ASSURANCE.md) for details on all quality gates.

## Commit Conventions

All commits must be signed with the Developer Certificate of Origin (DCO):

```bash
git commit -s -m "Your commit message"
```

The `-s` flag adds a `Signed-off-by` line to your commit message, certifying that you have the right to submit the code under the project's license.

**Commit message guidelines:**
- Use present tense ("Add feature" not "Added feature")
- Use imperative mood ("Move cursor to..." not "Moves cursor to...")
- Reference issue numbers when applicable ("Fixes #123")
- Keep the first line under 72 characters

## Change Tiers

Every PR gets automatically labeled with exactly one `tier/*` label when it opens. The tier classifies how much review scrutiny the change needs based on which files it touches. Rules live in [`.github/tier-classifier-rules.yml`](.github/tier-classifier-rules.yml); logic runs in [`.github/workflows/tier-classifier.yml`](.github/workflows/tier-classifier.yml).

| Label | Meaning | What it covers |
|---|---|---|
| `tier/0-automatic` | Safe — safe to fast-track | Lockfiles, `go.sum`, docs-only, `*.md`, i18n files, snapshots, generated artifacts |
| `tier/1-lightweight` | Single-concern, low risk | Test-only changes, editor config (`.editorconfig`, `.prettierrc`, etc.) |
| `tier/2-standard` | Default — standard review | Everything not matched by another tier |
| `tier/3-restricted` | Touches security-sensitive paths | `CODEOWNERS`, `.github/workflows/**`, `pkg/auth/**`, `pkg/api/middleware/**`, `docs/security/**`, Helm RBAC templates, GoReleaser config |

**Classification rules.** A PR is tier 3 if *any* of its files match a tier-3 path. Otherwise it's tier 0 only if *every* file is a tier-0 match; tier 1 only if every file is a tier-0 or tier-1 match; otherwise tier 2.

**Today:** labels are informational. Reviewers can use them to prioritize their queue.

**Review policy:** `tier/0-automatic` PRs follow the same review path as every other tier: a human review (lgtm/approved) is required before merge, even with CI green. Auto-merge for this tier was considered and declined — merging without a human review is a security posture the project is not taking.

This system is adapted from fullsend-ai/fullsend's tier-based change classification — see [`SECURITY-AI.md`](docs/security/SECURITY-AI.md) for the broader context.

## Non-Code Contributions

Not every useful contribution requires writing product code. Documentation, translations, UX feedback, and community support all help the project move faster.

### Documentation PRs

Docs updates are always welcome — README improvements, setup fixes, walkthroughs, screenshots, and clarifications in `docs/` or other `*.md` files all count.

- Submit docs PRs the same way you would any other change: fork the repo, branch from `main`, keep the diff focused, and open a PR describing what improved.
- Docs-only PRs fall under `tier/0-automatic` because they touch only markdown files. Today that label is informational, but it does mean reviewers can usually fast-track the change once CI is green.
- In practice, small docs PRs are usually among the quickest reviews in the queue. Expect a relatively fast turnaround when the change is scoped, accurate, and easy to verify.

### Translations

We manage UI translations through [Crowdin](https://crowdin.com/). The repo's [`crowdin.yml`](crowdin.yml) syncs source strings from `web/src/locales/en/*.json` into the per-language locale files under `web/src/locales/`.

**Current state, measured:** every non-English locale (de, es, fr, hi, it, ja, pt, zh) carries 56% of the English key set - 4109 of 9375 keys are untranslated, the same set in every locale, including core UI strings. Run `node scripts/check-locale-coverage.mjs --verbose` to see the per-locale table and the missing keys; the coverage floor is enforced by `--check` (issue #25400) — the floor is a per-locale present-key count, so adding a new English source string without translations does not trip it (#25406); only a locale losing keys it had does. The Crowdin sync path has been paused since March 2026, so before starting translation work, check the tracker for the current channel.

- If you want to translate existing strings, start with the English source files in `web/src/locales/en/common.json`, `web/src/locales/en/cards.json`, `web/src/locales/en/errors.json`, and `web/src/locales/en/status.json`.
- Use Crowdin to translate strings for your language rather than editing generated locale files by hand.
- If you find missing, unclear, or outdated English source text, open an issue or PR against the relevant `locales/en/*.json` file so translators have a clean source string to work from.

### Design and UX Contributions

Design feedback is valuable, especially when it improves usability, onboarding, or accessibility.

- File UX or accessibility issues through [`/issue`](http://localhost:8080/issue) in a local console session or directly in [GitHub Issues](https://github.com/kubestellar/console/issues).
- Include screenshots, screen recordings, reproduction steps, and the user impact when possible. Accessibility reports are especially helpful when they reference the affected page, component, keyboard flow, or WCAG criterion.
- If you want to review current accessibility work before filing an issue, start with [`docs/ACCESSIBILITY-AUDIT.md`](docs/ACCESSIBILITY-AUDIT.md).

### Community Contributions

You can also help without opening a PR:

- Triage issues by reproducing bugs, confirming whether they still happen on `main`, and adding concrete repro steps.
- Help other contributors by answering questions in [GitHub Issues](https://github.com/kubestellar/console/issues) or [Slack - #kubestellar-dev](https://cloud-native.slack.com/archives/C097094RZ3M).
- Point people to existing docs, related issues, or prior discussions so maintainers can spend more time shipping fixes.

### Contributor Ladder

The project tracks contributor advancement on the [KubeStellar Contributor Ladder](https://kubestellar.io/docs/contributing/contributor-ladder), which defines the roles and their criteria. The Maintainer Committee reviews contributors for advancement monthly; how that review works and where each cycle's outcomes are recorded is described in the [Contributor Ladder Reviews](docs/COMMUNITY.md#contributor-ladder-reviews) section of `docs/COMMUNITY.md`. To put yourself forward, open an issue with the [advancement request template](https://github.com/kubestellar/console/issues/new?template=advancement_request.yaml) or contact a Maintainer directly - the two paths the governance file names.

## Getting Help

- [Documentation](https://kubestellar.io/docs/console)
- [Slack - #kubestellar-dev](https://cloud-native.slack.com/archives/C097094RZ3M)
- [GitHub Issues](https://github.com/kubestellar/console/issues)
