#!/usr/bin/env bash
# Refresh the embedded console-kb snapshot used by the Go API server's offline
# fallback (pkg/kb/data). This is a manual refresh, not a scheduled job: run it
# when console-kb's fixes/cncf-install or fixes/platform-install catalog changes
# materially, or before a release, and commit the refreshed snapshot. The
# embed-wrapper fixtures (pkg/kb/data/test.txt and pkg/kb/data/subdir/nested.txt)
# are left untouched.
set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
REPO_ROOT=$(cd "$SCRIPT_DIR/.." && pwd)
TARGET_DIR="$REPO_ROOT/pkg/kb/data"
WORK_DIR="$REPO_ROOT/.snapshot-work/console-kb"
SOURCE_REF="master"
SOURCE_URL="https://github.com/kubestellar/console-kb.git"

if ! command -v git >/dev/null 2>&1; then
  echo "git is required" >&2
  exit 1
fi

rm -rf "$WORK_DIR" "$TARGET_DIR/fixes"
mkdir -p "$(dirname "$WORK_DIR")" "$TARGET_DIR"

git clone --depth 1 --filter=blob:none --sparse --branch "$SOURCE_REF" "$SOURCE_URL" "$WORK_DIR" >/dev/null 2>&1
git -C "$WORK_DIR" sparse-checkout set fixes/cncf-install fixes/platform-install >/dev/null 2>&1

mkdir -p "$TARGET_DIR/fixes"
cp -R "$WORK_DIR/fixes/cncf-install" "$TARGET_DIR/fixes/"
cp -R "$WORK_DIR/fixes/platform-install" "$TARGET_DIR/fixes/"
git -C "$WORK_DIR" show "HEAD:fixes/index.json" > "$TARGET_DIR/fixes/index.json"
rm -rf "$WORK_DIR"

echo "Synced console-kb snapshot into $TARGET_DIR"
