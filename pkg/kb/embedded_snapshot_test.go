package kb

import (
	"encoding/json"
	"os"
	"path"
	"path/filepath"
	"strings"
	"testing"
)

// The old demo fixture at data/fixes/index.json held one mission; the real
// embedded catalog is orders of magnitude larger. Keep a low floor so normal
// catalog growth or churn does not make this guard flaky.
const minEmbeddedCatalogMissions = 100

func TestEmbeddedCatalogSnapshotIsPopulated(t *testing.T) {
	raw, err := ReadFile("fixes/index.json")
	if err != nil {
		t.Fatalf("ReadFile(\"fixes/index.json\") returned error: %v", err)
	}

	var index struct {
		Missions []struct {
			Path  string `json:"path"`
			Title string `json:"title"`
		} `json:"missions"`
	}
	if err := json.Unmarshal(raw, &index); err != nil {
		t.Fatalf("parse embedded fixes/index.json: %v", err)
	}
	if len(index.Missions) < minEmbeddedCatalogMissions {
		t.Fatalf(
			"embedded console-kb catalog has %d missions; want at least %d. Run scripts/sync-console-kb-snapshot.sh and commit the refreshed snapshot",
			len(index.Missions),
			minEmbeddedCatalogMissions,
		)
	}

	for _, dir := range []string{"fixes/cncf-install", "fixes/platform-install"} {
		info, err := Stat(dir)
		if err != nil {
			t.Errorf("Stat(%q) returned error: %v", dir, err)
			continue
		}
		if !info.IsDir() {
			t.Errorf("Stat(%q) expected directory, got file", dir)
		}
	}
}

func TestSyncScriptTargetsEmbeddedDataRoot(t *testing.T) {
	scriptPath := filepath.Join("..", "..", "scripts", "sync-console-kb-snapshot.sh")
	script, err := os.ReadFile(scriptPath)
	if err != nil {
		t.Fatalf("ReadFile(%q) returned error: %v", scriptPath, err)
	}

	want := `TARGET_DIR="$REPO_ROOT/` + path.Join("pkg", "kb", dataRoot) + `"`
	if !strings.Contains(string(script), want) {
		t.Fatalf("sync script must target the go:embed root (%s); expected %q", path.Join("pkg", "kb", dataRoot), want)
	}
}
