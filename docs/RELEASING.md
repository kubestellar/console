# Release Process

This document describes the automated release process for the KubeStellar Console project.

## Release Types

### Nightly Releases

- **Schedule**: Daily at 05:00 UTC
- **Version format**: `v0.x.y-nightly.YYYYMMDD`
- **Purpose**: Latest development builds for testing and early adopters
- **Artifacts**:
  - Binary releases via GoReleaser
  - Docker images tagged with `nightly` and the full version tag
  - Homebrew tap formula update

### Weekly Releases

- **Schedule**: Sundays at 12:00 UTC, when there are changes since the last stable release
- **Git tag**: The next stable patch version in `vX.Y.Z` format
- **GitHub release**: Named `vX.Y.Z-weekly` and published with `prerelease: false`
- **Artifacts**:
  - Binary releases via GoReleaser
  - Docker images tagged with `weekly` and `vX.Y.Z`, with `latest` updated to the same image
  - Homebrew tap formula update

### Production Releases

Production releases are created manually and follow semantic versioning:

- **Patch** (`v0.x.Y`): Bug fixes only
- **Minor** (`v0.X.0`): New features, backward compatible
- **Major** (`vX.0.0`): Breaking changes

## Triggering Releases

### Automatic Releases

Nightly and weekly releases are triggered automatically via GitHub Actions scheduled workflows.

### Manual Releases

To trigger a release manually:

1. Go to the **Actions** tab in GitHub
2. Select the **Release** workflow
3. Click **Run workflow**
4. Choose the release type:
   - `nightly` - Creates a nightly pre-release
   - `weekly` - Creates a stable patch release with a `-weekly` release name
   - `patch` - Bumps patch version (0.0.X)
   - `minor` - Bumps minor version (0.X.0)
   - `major` - Bumps major version (X.0.0)
5. Optionally enable **Dry run** to test without creating a release

### Release Changelog Pre-flight

Before triggering a `patch`/`minor`/`major` release, verify the changelog state with the pre-flight check. It fails on three drift classes: when `changelog.d/` still carries unconsumed fragments or `CHANGELOG.md` has no section for the version being cut (the v0.4.1 one-commit release notes states), and when the section exists but is stale - a non-empty `[Unreleased]` below it meaning the tree carries work the section does not, the lost-window shape #26866 gated in #26869:

```bash
TAG=v0.4.2 bash scripts/check-release-changelog.sh
```

Run it after the fold and promotion steps in [Changelog](#changelog) below. All three drift classes name themselves in the output: the fragment count with each file listed, the missing section heading, and the stale-section bullet count. The check is offline and deterministic; its contract is pinned by `scripts/__tests__/check-release-changelog.test.sh` (issues #25389 and #26866). Nightly scheduled releases do not run it - their notes are channel artifacts, not the curated record - but the scheduled Sunday 12:00 UTC weekly release does (since #25933), which is what gives the promotion fold its hard window: it must land on `main` after that morning's 06:43 UTC fragment fold has merged and before the 12:00 UTC tag, or the weekly's pre-flight refuses the window on the stale-section class rather than tagging a record that under-reports the range.

## Release Artifacts

### Changelog

Every PR ships its change as one Markdown fragment under `changelog.d/` named `<category>-<slug>.md` (`added-`, `changed-`, `fixed-`, `improved-`, `removed-`, `security-`; `improved-` folds under Fixed and `removed-` under Changed, the subsections CHANGELOG.md uses). The fragments are the changelog-of-record between releases, and the standing recorder between releases is the scheduled fold: [`changelog-fragment-fold.yml`](https://github.com/kubestellar/console/blob/main/.github/workflows/changelog-fragment-fold.yml) folds every fragment into the `## [Unreleased]` section of `CHANGELOG.md` daily at 06:43 UTC and publishes the result through a fold PR against `main` (the #25882 PR-publish path, landed in #25821 as the fix for the v0.4.2 tag race, #25805), so a release runner normally finds `changelog.d/` empty at tag time. Its failure triage is [`docs/runbooks/changelog-fragment-fold.md`](runbooks/changelog-fragment-fold.md).

Fold daily, promote never: the automation owns only the accumulating half. Promoting the whole `[Unreleased]` section to the new version heading (`## [vX.Y.Z] - YYYY-MM-DD`) and moving its compare link — the same move the v0.4.0 and v0.4.1 sections record — stays a deliberate pre-tag act, because it needs the version number and the tag-day decision. For the scheduled weekly that pre-tag act has a deadline, not just a slot: the promotion fold must be the last changelog change to land before the Sunday 12:00 UTC tag, after that morning's 06:43 UTC fragment fold has merged. A promotion folded earlier is re-staled by any fragment merged after it (the daily fold moves it into `[Unreleased]`, and the pre-flight's stale-section class refuses the tag), so on an active weekend the act belongs to the Sunday 06:43-12:00 UTC window itself.

The by-hand fallback, when the scheduled fold is broken or a fold is needed ahead of the next scheduled run (preview first with the `workflow_dispatch` `dry_run` input on the workflow, or with `--dry-run` locally):

```bash
node scripts/assemble-changelog.mjs --dry-run   # preview the fold (categories, counts, per-file actions)
node scripts/assemble-changelog.mjs             # fold into [Unreleased] and delete the consumed fragments
git add CHANGELOG.md changelog.d/ && git commit # commit the fold in the same change
```

The script fails naming the file on a fragment that is empty, has no recognized prefix, or carries its own Markdown section headers (`#`–`######` — a fragment's body must be bullets or prose only, because the filename prefix already encodes the category), skips a bullet whose text already exists under `[Unreleased]` (so a re-run after a partial fold is safe), and `--check` exits non-zero while any fragment is unconsumed. The assembler's contract is pinned by `scripts/__tests__/assemble-changelog.test.mjs` (issue #25362).

The fragment-presence gate (`scripts/check-changelog-fragment.mjs`, wired into the pre-merge build gate per issue #25772) fails a PR that touches `web/src/`, `pkg/`, `cmd/`, `docs/components/`, or `docs/integrations/` without a fragment, with two exemption classes: the auto-qa tuner's own config file, and Vitest snapshot baselines (`*.snap` under `web/src/`) — a `.snap` refresh is a test-baseline regen that rides dependency bumps (the #25847 lucide-react shape), not a user-facing change, so a PR whose only user-facing touches are `.snap` files needs no fragment. A PR that touches a `.snap` file alongside other user-facing paths still needs its fragment; the exemption clears only the snapshot remainder.

The fold-honesty gate (`scripts/check-changelog-fold-honesty.mjs`, wired into the pre-merge build gate per issue #26586) covers the consumption side the fragment-presence gate cannot see: a PR whose diff removes `changelog.d/` fragments from the tree — deleted or moved out of the directory, the shape every fold or promotion takes — must carry each consumed fragment's bullets in its own `CHANGELOG.md`, or the removal is a dropped record. The gate derives the consumed set rename-proof (base/head `changelog.d/` tree listings plus a directory-scoped diff, so a fragment archived elsewhere instead of deleted cannot bypass it and a rename within the directory is not a consumption), parses each consumed fragment with the assembler's own `parseFragment`, and accepts a bullet that already exists in the base's `[Unreleased]` section (the assembler's duplicate-skip contract, which reads `[Unreleased]` only — a bullet found solely in an old release section is not exempt). Scheduled fold PRs pass by construction; only a hand-authored or agent-authored promotion that skips the assembler can fail it — exactly the class that produced #26585's silently one-bullet-short v0.4.4 section. Its contract is pinned by `scripts/__tests__/check-changelog-fold-honesty.test.mjs`.

### Binary Distributions

GoReleaser creates binaries for:

| OS      | Architecture |
|---------|--------------|
| Linux   | amd64, arm64 |
| macOS   | amd64, arm64 |
| Windows | amd64        |

Binaries are distributed as:
- Compressed archives (`.tar.gz`, `.zip`)
- Checksums file (`checksums.txt`)

### Docker Images

Images are pushed to GitHub Container Registry (`ghcr.io`) under the
repository's own name: the workflow tags `ghcr.io/${{ github.repository }}`
(`release.yml`'s `IMAGE_NAME`), which resolves to `kubestellar/console`, not
`kubestellar/kubestellar-console` (the pre-rebrand `klaude-console` form this
section carried from 2026-01-28 to 2026-12-31; that repository does not exist
on the registry, so `docker pull ghcr.io/kubestellar/kubestellar-console:latest`
fails with `pull access denied`, while the same string under the real name
serves the image). The `latest` tag
follows weekly and manual stable releases. The `weekly` and `nightly` tags track
their respective channels:

```
ghcr.io/kubestellar/console:latest
ghcr.io/kubestellar/console:v0.4.3
ghcr.io/kubestellar/console:nightly
ghcr.io/kubestellar/console:weekly
```

### Homebrew Tap

The Homebrew formula is automatically updated in the [kubestellar/homebrew-tap](https://github.com/kubestellar/homebrew-tap) repository.

Installation:
```bash
brew tap kubestellar/tap
brew install kc-agent
```

### Helm Charts

Helm charts are published to both GitHub Pages and the GHCR OCI registry on every release.

**Option 1: Helm repository (GitHub Pages)**

```bash
helm repo add kubestellar-console https://kubestellar.github.io/console
helm repo update
helm install kc kubestellar-console/kubestellar-console
```

**Option 2: OCI registry (GHCR)**

```bash
helm install kc oci://ghcr.io/kubestellar/charts/kubestellar-console
```

## Workflow Configuration

### Environment Variables

| Variable | Description |
|----------|-------------|
| `GITHUB_TOKEN` | Automatically provided by GitHub Actions |
| `GORELEASER_TOKEN` | GitHub token for GoReleaser |

### Required Secrets

- `HOMEBREW_TAP_TOKEN` - Token with write access to the homebrew tap repository

## Version Calculation

The release workflow automatically calculates the next version based on:

1. The latest Git tag
2. The release type selected

Weekly and manual production releases share the same sequence of stable tags.
For example, a weekly release after `v0.4.0` uses `v0.4.1`, so the next manual
patch release uses `v0.4.2`. Nightly releases use the next stable patch number
with the dated `-nightly.YYYYMMDD` suffix.

The release type determines the version increment:
- `weekly` or `patch`: 0.1.0 → 0.1.1
- `minor`: 0.1.0 → 0.2.0
- `major`: 0.1.0 → 1.0.0

## Rollback Procedures

This section covers how to revert a bad release for each distribution path
above. There was previously no rollback guidance in this document.

### Helm repository / OCI registry deployments

Helm keeps a revision history for the release (see `--history-max` on
`helm install`/`helm upgrade`, default 10):

```bash
# List revisions and find the last known-good one
helm history kc -n <namespace>

# Roll back to a specific revision
helm rollback kc <revision> -n <namespace> --wait --timeout 5m
```

This is the same mechanism `.github/workflows/console-live-promote.yml` uses
to automatically revert `console-live` on a failed canary deploy or smoke
test (`helm rollback "$LIVE_RELEASE" ... --wait --timeout 5m`).

### Kustomize deployments

`deploy/kustomize` pins an explicit image tag rather than tracking a Helm
release. Roll back by re-applying the manifests with the previous known-good
tag (or, if the Deployment's rollout history is intact and no other spec
fields changed since, `kubectl rollout undo deployment/<name> -n <namespace>`).

### In-place self-upgrade (`POST /api/self-upgrade/trigger`)

The self-upgrade feature (`pkg/api/handlers/ops/self_upgrade.go`) patches the
running Deployment's container image directly — it does **not** call Helm
and has **no dedicated rollback endpoint or automatic revert on failure**.
Because it is a plain `Deployment` image patch, standard Kubernetes rollout
history still applies:

```bash
# Revert the most recent self-upgrade
kubectl rollout undo deployment/<deploymentName> -n <namespace>

# Or check history and pick a specific revision
kubectl rollout history deployment/<deploymentName> -n <namespace>
kubectl rollout undo deployment/<deploymentName> -n <namespace> --to-revision=<n>
```

`GET /api/self-upgrade/status` returns the deployment's `currentImage` before
and after a trigger, so confirm the image tag reverted after running
`rollout undo`. If the pod fails to reach ready state post-rollback, see
[`runbooks/backend-health-degraded.md`](runbooks/backend-health-degraded.md)
to triage `/health` vs `/healthz` vs `/watchdog/ready` signals.

## Notifications

Release notifications are sent to:
- GitHub release notes (auto-generated from commits)
- Repository discussions (for production releases)

## Troubleshooting

### Release Failed

1. Check the GitHub Actions logs for errors
2. Common issues:
   - GoReleaser configuration errors
   - Docker build failures
   - Network timeouts

### Homebrew Formula Not Updated

1. Verify the `HOMEBREW_TAP_TOKEN` secret is valid
2. Check if the tap repository workflow completed successfully

### Docker Image Not Published

1. Verify the package permissions in repository settings
2. Check if the image build step completed successfully

## Local Development

To test the release process locally:

```bash
# Install GoReleaser
brew install goreleaser

# Test release build (no publish)
goreleaser release --snapshot --clean

# Check artifacts
ls dist/
```

## Related Files

- `.github/workflows/release.yml` - Main release workflow
- `.github/workflows/helm-release.yml` - Helm chart publishing
- `.goreleaser.yaml` - GoReleaser configuration
- `deploy/helm/kubestellar-console/` - Helm chart source (the directory both release workflows package: `helm package deploy/helm/kubestellar-console` and the Chart.yaml version/appVersion sed targets; cited as `charts/kubestellar-console/` from the release doc's second commit until 2027-01-02, a directory that never existed in the tree)
