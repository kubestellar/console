package store

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
)

// scrapeStoreMetrics serves the store's metrics handler once and returns
// the body, the same registry the console's /metrics route serves.
func scrapeStoreMetrics(t *testing.T) string {
	t.Helper()
	rec := httptest.NewRecorder()
	MetricsHandler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/metrics", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("metrics scrape returned %d", rec.Code)
	}
	return rec.Body.String()
}

// storeErrorCount parses the scraped output and returns the current value
// of console_store_sql_errors_total for one error_type/operation pair, so
// tests can assert on deltas rather than absolute counts (the registry is
// process-global and earlier tests in the package also issue SQL).
func storeErrorCount(t *testing.T, body, errorType, operation string) float64 {
	t.Helper()
	prefix := `console_store_sql_errors_total{error_type="` + errorType + `",operation="` + operation + `"} `
	for _, line := range strings.Split(body, "\n") {
		if strings.HasPrefix(line, prefix) {
			v, err := strconv.ParseFloat(strings.TrimSpace(line[len(prefix):]), 64)
			if err != nil {
				t.Fatalf("unparseable counter line %q: %v", line, err)
			}
			return v
		}
	}
	return 0
}

// TestInstrumentedConnRecordsMetrics verifies the fkConnector choke point
// wraps every physical connection so statements issued through the normal
// database/sql surface are timed, and failures classified into the bounded
// StoreError* enum, without editing any call site (issue #26729).
func TestInstrumentedConnRecordsMetrics(t *testing.T) {
	s := OpenTestDB(t)

	before := scrapeStoreMetrics(t)
	constraintBefore := storeErrorCount(t, before, "constraint", "exec")
	otherBefore := storeErrorCount(t, before, "other", "exec")

	// A successful statement goes through ExecContext and lands in the
	// duration histogram only.
	if err := s.SaveClusterGroup(ctx, "metrics-probe", []byte(`{}`)); err != nil {
		t.Fatalf("save cluster group: %v", err)
	}

	// A constraint failure: cluster_groups.name is the PRIMARY KEY, so a
	// duplicate insert violates it. The raw ExecContext path classifies
	// SQLITE_CONSTRAINT (19) into "constraint".
	_, dupErr := s.db.Exec("INSERT INTO cluster_groups (name, data, updated_at) VALUES ('metrics-probe', '{}', CURRENT_TIMESTAMP)")
	if dupErr == nil {
		t.Fatal("expected duplicate cluster group insert to fail")
	}

	// A missing table is a generic driver error, classified "other".
	if _, missingErr := s.db.Exec("SELECT * FROM no_such_table_metrics_probe"); missingErr == nil {
		t.Fatal("expected statement against a missing table to fail")
	}

	// QueryContext arm: a successful read records a query observation.
	rows, err := s.db.Query("SELECT name FROM cluster_groups")
	if err != nil {
		t.Fatalf("query cluster groups: %v", err)
	}
	rows.Close()

	after := scrapeStoreMetrics(t)
	if got := storeErrorCount(t, after, "constraint", "exec") - constraintBefore; got < 1 {
		t.Errorf("expected the duplicate-insert constraint failure to add >=1 to console_store_sql_errors_total{error_type=\"constraint\"}, delta was %v", got)
	}
	if got := storeErrorCount(t, after, "other", "exec") - otherBefore; got < 1 {
		t.Errorf("expected the missing-table failure to add >=1 to console_store_sql_errors_total{error_type=\"other\"}, delta was %v", got)
	}
	if !strings.Contains(after, `console_store_sql_duration_seconds{operation="exec"}`) {
		t.Errorf("expected an exec operation duration series after a successful upsert:\n%s", after)
	}
	if !strings.Contains(after, `console_store_sql_duration_seconds{operation="query"}`) {
		t.Errorf("expected a query operation duration series after a successful SELECT:\n%s", after)
	}
}

// TestSQLiteErrCode verifies the result-code extractor: driver errors
// expose their code, non-driver errors yield -1 (classified "other").
func TestSQLiteErrCode(t *testing.T) {
	if got := sqliteErrCode(errNoDriverProbe); got != -1 {
		t.Errorf("plain error: expected code -1, got %d", got)
	}
}

// errNoDriverProbe is a non-driver error for the extractor test.
var errNoDriverProbe = errors.New("probe: not a driver error")
