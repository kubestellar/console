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

// storeSeriesCount parses the scraped output and returns the current
// value of one console_store_* series line, so tests can assert on deltas
// rather than absolute counts (the registry is process-global and earlier
// tests in the package also issue SQL). Pass the full series name
// including any _total / _count suffix and the exact label-value text
// between the braces, e.g. storeSeriesCount(t, body,
// "console_store_sql_errors_total", `error_type="busy",operation="exec"`).
func storeSeriesCount(t *testing.T, body, name, labels string) float64 {
	t.Helper()
	prefix := name
	if labels != "" {
		prefix += "{" + labels + "}"
	}
	prefix += " "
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
	constraintBefore := storeSeriesCount(t, before, "console_store_sql_errors_total", `error_type="constraint",operation="exec"`)
	otherBefore := storeSeriesCount(t, before, "console_store_sql_errors_total", `error_type="other",operation="exec"`)
	execCountBefore := storeSeriesCount(t, before, "console_store_sql_duration_seconds_count", `operation="exec"`)
	queryCountBefore := storeSeriesCount(t, before, "console_store_sql_duration_seconds_count", `operation="query"`)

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
	if got := storeSeriesCount(t, after, "console_store_sql_errors_total", `error_type="constraint",operation="exec"`) - constraintBefore; got < 1 {
		t.Errorf("expected the duplicate-insert constraint failure to add >=1 to console_store_sql_errors_total{error_type=\"constraint\"}, delta was %v", got)
	}
	if got := storeSeriesCount(t, after, "console_store_sql_errors_total", `error_type="other",operation="exec"`) - otherBefore; got < 1 {
		t.Errorf("expected the missing-table failure to add >=1 to console_store_sql_errors_total{error_type=\"other\"}, delta was %v", got)
	}
	// The duration histogram exposes _bucket/_sum/_count series per
	// operation, never a bare labeled line, so assert the observation
	// count grew for each arm.
	if got := storeSeriesCount(t, after, "console_store_sql_duration_seconds_count", `operation="exec"`) - execCountBefore; got < 1 {
		t.Errorf("expected the successful upsert to add >=1 exec observation to console_store_sql_duration_seconds_count, delta was %v", got)
	}
	if got := storeSeriesCount(t, after, "console_store_sql_duration_seconds_count", `operation="query"`) - queryCountBefore; got < 1 {
		t.Errorf("expected the successful SELECT to add >=1 query observation to console_store_sql_duration_seconds_count, delta was %v", got)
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
