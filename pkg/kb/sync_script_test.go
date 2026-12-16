package kb

import (
	"encoding/json"
	"os"
	"regexp"
	"strings"
	"testing"
)

const (
	syncScriptPath   = "../../scripts/sync-console-kb-snapshot.sh"
	kbSourcePath     = "kb.go"
	embedDirective   = "//go:embed all:" + "data"
	embedRootDirPath = "pkg/kb/data"
	// minEmbeddedMissionCount is a floor, not the exact live count: the
	// production snapshot holds ~1,700 missions, while the test fixture held one.
	minEmbeddedMissionCount = 1000
	embeddedIndexPath       = "fixes/index.json"
)

type embeddedIndex struct {
	Missions []json.RawMessage `json:"missions"`
}

var targetDirPattern = regexp.MustCompile(`(?m)^TARGET_DIR="\$REPO_ROOT/([^"]+)"`)

// TestSyncScriptTargetMatchesEmbedRoot guards against the snapshot refresh
// script writing to a directory that go:embed never reads.
func TestSyncScriptTargetMatchesEmbedRoot(t *testing.T) {
	script, err := os.ReadFile(syncScriptPath)
	if err != nil {
		t.Fatalf("reading sync script: %v", err)
	}
	m := targetDirPattern.FindSubmatch(script)
	if m == nil {
		t.Fatalf("sync script has no TARGET_DIR=\"$REPO_ROOT/...\" assignment")
	}
	target := string(m[1])

	src, err := os.ReadFile(kbSourcePath)
	if err != nil {
		t.Fatalf("reading kb.go: %v", err)
	}
	if !strings.Contains(string(src), embedDirective) {
		t.Fatalf("kb.go no longer contains %q; update this guard", embedDirective)
	}

	if target != embedRootDirPath {
		t.Errorf("sync script TARGET_DIR %q does not match go:embed root %q", target, embedRootDirPath)
	}
}

// TestEmbeddedSnapshotHasRealCatalog reads the snapshot through the embed FS and
// fails if the fallback would serve a placeholder catalog instead of real missions.
func TestEmbeddedSnapshotHasRealCatalog(t *testing.T) {
	raw, err := ReadFile(embeddedIndexPath)
	if err != nil {
		t.Fatalf("embedded %s missing: %v", embeddedIndexPath, err)
	}
	var idx embeddedIndex
	if err := json.Unmarshal(raw, &idx); err != nil {
		t.Fatalf("embedded %s is not valid JSON: %v", embeddedIndexPath, err)
	}
	if len(idx.Missions) < minEmbeddedMissionCount {
		t.Fatalf("embedded snapshot lists %d missions, want at least %d (placeholder fixture served as fallback?)",
			len(idx.Missions), minEmbeddedMissionCount)
	}
}
