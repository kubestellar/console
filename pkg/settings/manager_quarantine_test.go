package settings

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

// quarantineName builds a settings.json.corrupt.<timestamp> path with a
// controlled timestamp, so tests can create quarantines in a known
// chronological order without sleeping between renames.
func quarantineName(t *testing.T, settingsPath string, ts time.Time) string {
	t.Helper()
	return settingsPath + ".corrupt." + ts.UTC().Format("20060102T150405Z")
}

// TestQuarantine_PruneKeepsNewest: with more than
// settingsQuarantineRetention quarantine copies present, pruning must
// delete the oldest and keep the newest N (#25411: without pruning,
// each corruption event leaks one full copy forever - the DB twin of
// this pattern filled the data PVC).
func TestQuarantine_PruneKeepsNewest(t *testing.T) {
	dir := t.TempDir()
	sm := &SettingsManager{
		settingsPath: filepath.Join(dir, settingsFileName),
		keyPath:      filepath.Join(dir, keyFileName),
	}
	base := time.Date(2026, 12, 7, 6, 0, 0, 0, time.UTC)
	for i := 0; i < settingsQuarantineRetention+3; i++ {
		path := quarantineName(t, sm.settingsPath, base.Add(time.Duration(i)*time.Minute))
		if err := os.WriteFile(path, []byte("junk"), settingsFileMode); err != nil {
			t.Fatalf("failed to write quarantine %s: %v", path, err)
		}
	}

	sm.pruneCorruptQuarantinesLocked(quarantineName(t, sm.settingsPath, base.Add(time.Duration(settingsQuarantineRetention+2)*time.Minute)))

	got, err := filepath.Glob(sm.settingsPath + ".corrupt.*")
	if err != nil {
		t.Fatalf("Glob failed: %v", err)
	}
	if len(got) != settingsQuarantineRetention {
		t.Fatalf("quarantine count = %d, want %d (paths: %v)", len(got), settingsQuarantineRetention, got)
	}
	// The newest N by timestamp must be the survivors: the last three
	// written (indices retention, retention+1, retention+2).
	wantNewest := []string{
		quarantineName(t, sm.settingsPath, base.Add(time.Duration(settingsQuarantineRetention)*time.Minute)),
		quarantineName(t, sm.settingsPath, base.Add(time.Duration(settingsQuarantineRetention+1)*time.Minute)),
		quarantineName(t, sm.settingsPath, base.Add(time.Duration(settingsQuarantineRetention+2)*time.Minute)),
	}
	for _, want := range wantNewest {
		if _, statErr := os.Stat(want); statErr != nil {
			t.Fatalf("newest quarantine %s was pruned: %v", want, statErr)
		}
	}
	// The oldest ones must be gone.
	for i := 0; i < 3; i++ {
		path := quarantineName(t, sm.settingsPath, base.Add(time.Duration(i)*time.Minute))
		if _, statErr := os.Stat(path); !os.IsNotExist(statErr) {
			t.Fatalf("oldest quarantine %s still present", path)
		}
	}
}

// TestQuarantine_PruneNoopAtOrBelowRetention: at and below the
// retention count, pruning must not delete anything.
func TestQuarantine_PruneNoopAtOrBelowRetention(t *testing.T) {
	for _, count := range []int{settingsQuarantineRetention, settingsQuarantineRetention - 1, 0} {
		if count < 0 {
			continue
		}
		dir := t.TempDir()
		sm := &SettingsManager{
			settingsPath: filepath.Join(dir, settingsFileName),
			keyPath:      filepath.Join(dir, keyFileName),
		}
		base := time.Date(2026, 12, 7, 6, 0, 0, 0, time.UTC)
		for i := 0; i < count; i++ {
			path := quarantineName(t, sm.settingsPath, base.Add(time.Duration(i)*time.Minute))
			if err := os.WriteFile(path, []byte("junk"), settingsFileMode); err != nil {
				t.Fatalf("failed to write quarantine %s: %v", path, err)
			}
		}

		sm.pruneCorruptQuarantinesLocked("")

		got, err := filepath.Glob(sm.settingsPath + ".corrupt.*")
		if err != nil {
			t.Fatalf("Glob failed: %v", err)
		}
		if len(got) != count {
			t.Fatalf("quarantine count = %d after prune at count %d, want unchanged", len(got), count)
		}
	}
}

// TestQuarantine_PruneAlwaysKeepsJustWrittenBackup: even when the
// just-written backup sorts among the oldest (a same-second rename can
// tie on name ordering with older copies), it must survive pruning.
// In that tie case the directory holds retention+1 copies (the keep
// plus the newest retention); the invariant that matters is that the
// count is bounded, not off by the keep.
func TestQuarantine_PruneAlwaysKeepsJustWrittenBackup(t *testing.T) {
	dir := t.TempDir()
	sm := &SettingsManager{
		settingsPath: filepath.Join(dir, settingsFileName),
		keyPath:      filepath.Join(dir, keyFileName),
	}
	base := time.Date(2026, 12, 7, 6, 0, 0, 0, time.UTC)
	// The keep must exist on disk and sort among the oldest, or the
	// skip branch it exists to exercise can never run.
	keep := quarantineName(t, sm.settingsPath, base)
	if err := os.WriteFile(keep, []byte("junk"), settingsFileMode); err != nil {
		t.Fatalf("failed to write keep quarantine %s: %v", keep, err)
	}
	for i := 1; i <= settingsQuarantineRetention+2; i++ {
		path := quarantineName(t, sm.settingsPath, base.Add(time.Duration(i)*time.Second))
		if err := os.WriteFile(path, []byte("junk"), settingsFileMode); err != nil {
			t.Fatalf("failed to write quarantine %s: %v", path, err)
		}
	}

	sm.pruneCorruptQuarantinesLocked(keep)

	if _, statErr := os.Stat(keep); statErr != nil {
		t.Fatalf("just-written quarantine %s was pruned: %v", keep, statErr)
	}
	got, err := filepath.Glob(sm.settingsPath + ".corrupt.*")
	if err != nil {
		t.Fatalf("Glob failed: %v", err)
	}
	if len(got) != settingsQuarantineRetention+1 {
		t.Fatalf("quarantine count = %d, want %d (retention + the skipped keep; paths: %v)", len(got), settingsQuarantineRetention+1, got)
	}
}

// TestQuarantine_LoadPrunesOldQuarantines: the end-to-end path - Load
// hitting a corrupt settings file writes a quarantine and prunes the
// excess in the same call, so the directory cannot grow without bound
// across repeated corruption events.
func TestQuarantine_LoadPrunesOldQuarantines(t *testing.T) {
	dir := t.TempDir()
	sm := &SettingsManager{
		settingsPath: filepath.Join(dir, settingsFileName),
		keyPath:      filepath.Join(dir, keyFileName),
	}
	if err := sm.init(); err != nil {
		t.Fatalf("init failed: %v", err)
	}
	base := time.Date(2026, 12, 7, 6, 0, 0, 0, time.UTC)
	// settingsQuarantineRetention + 2 pre-existing quarantines: after
	// Load quarantines the current corrupt file, at most
	// settingsQuarantineRetention may remain.
	for i := 0; i < settingsQuarantineRetention+2; i++ {
		path := quarantineName(t, sm.settingsPath, base.Add(time.Duration(i)*time.Minute))
		if err := os.WriteFile(path, []byte("junk"), settingsFileMode); err != nil {
			t.Fatalf("failed to write quarantine %s: %v", path, err)
		}
	}
	if err := os.WriteFile(sm.settingsPath, []byte("{not-json"), settingsFileMode); err != nil {
		t.Fatalf("failed to write corrupt settings file: %v", err)
	}

	if err := sm.Load(); err != nil {
		t.Fatalf("Load failed on corrupt settings: %v", err)
	}

	got, err := filepath.Glob(sm.settingsPath + ".corrupt.*")
	if err != nil {
		t.Fatalf("Glob failed: %v", err)
	}
	if len(got) > settingsQuarantineRetention {
		t.Fatalf("quarantine count = %d after Load, want <= %d (paths: %v)", len(got), settingsQuarantineRetention, got)
	}
	// The corruption evidence from THIS load must survive.
	foundNew := false
	for _, path := range got {
		data, readErr := os.ReadFile(path)
		if readErr == nil && string(data) == "{not-json" {
			foundNew = true
		}
	}
	if !foundNew {
		t.Fatalf("just-quarantined corrupt settings not found among survivors: %v", got)
	}
}
