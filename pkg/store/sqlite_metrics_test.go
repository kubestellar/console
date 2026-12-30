package store

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"errors"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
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

// TestStartPoolReflectorPublishesPoolStats verifies the 15s reflector
// samples db.Stats() onto the pool gauges and exits when stop closes.
// The interval is shortened via the package-level variable so the test
// does not wait a real 15s.
func TestStartPoolReflectorPublishesPoolStats(t *testing.T) {
	s := OpenTestDB(t)

	origInterval := storePoolReflectorInterval
	storePoolReflectorInterval = 20 * time.Millisecond
	t.Cleanup(func() { storePoolReflectorInterval = origInterval })

	stop := make(chan struct{})
	s.StartPoolReflector(stop, nil)

	// Issue one statement so the pool has at least one observation to
	// report, then wait for at least one reflector tick.
	if err := s.SaveClusterGroup(ctx, "pool-probe", []byte(`{}`)); err != nil {
		t.Fatalf("save cluster group: %v", err)
	}

	deadline := time.Now().Add(5 * time.Second)
	sawGauge := false
	for !sawGauge && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
		for _, line := range strings.Split(scrapeStoreMetrics(t), "\n") {
			if strings.HasPrefix(line, "console_store_pool_open_connections ") {
				sawGauge = true
				break
			}
		}
	}
	if !sawGauge {
		close(stop)
		t.Fatal("reflector never published console_store_pool_open_connections within 5s")
	}

	// Snapshot the gauge value, close stop, and confirm the series stops
	// moving: the strongest signal available that the reflector exited
	// instead of leaking a goroutine that holds the test DB open past
	// t.Cleanup's Close.
	gaugeValue := func() string {
		for _, line := range strings.Split(scrapeStoreMetrics(t), "\n") {
			if strings.HasPrefix(line, "console_store_pool_open_connections ") {
				return line
			}
		}
		return ""
	}
	first := gaugeValue()
	close(stop)
	// Wait long enough for two would-be ticks at the shortened interval,
	// then assert the gauge is unchanged.
	time.Sleep(3 * storePoolReflectorInterval)
	if second := gaugeValue(); second != first {
		t.Errorf("pool gauge kept changing after stop closed (before %q, after %q); reflector did not exit", first, second)
	}
}

// TestInstrumentedConnSkipsWithoutContextExecer verifies the wrapper's
// driver.ErrSkip arms: a conn that does not implement ExecerContext or
// QueryerContext is passed through without panicking.
func TestInstrumentedConnSkipsWithoutContextExecer(t *testing.T) {
	wrapped := &instrumentedConn{Conn: &prepareOnlyConn{}}

	if _, err := wrapped.ExecContext(context.Background(), "SELECT 1", nil); !errors.Is(err, driver.ErrSkip) {
		t.Errorf("ExecContext on a prepare-only conn: expected driver.ErrSkip, got %v", err)
	}
	if _, err := wrapped.QueryContext(context.Background(), "SELECT 1", nil); !errors.Is(err, driver.ErrSkip) {
		t.Errorf("QueryContext on a prepare-only conn: expected driver.ErrSkip, got %v", err)
	}
}

// prepareOnlyConn implements only the base driver.Conn interface, so the
// wrapper's optional-interface arms must take their ErrSkip path.
type prepareOnlyConn struct{}

func (c *prepareOnlyConn) Prepare(query string) (driver.Stmt, error) {
	return nil, errors.New("not implemented")
}
func (c *prepareOnlyConn) Close() error              { return nil }
func (c *prepareOnlyConn) Begin() (driver.Tx, error) { return nil, errors.New("not implemented") }

// TestPoolStatsDelta covers the reflector's delta computation, including
// both counter-reset guard arms: a reset pool reports its current
// cumulative value as the interval delta rather than a negative one.
func TestPoolStatsDelta(t *testing.T) {
	cases := []struct {
		name         string
		prevCount    int64
		prevDuration float64
		waitCount    int64
		waitDuration time.Duration
		wantCount    int64
		wantDuration float64
	}{
		{
			name:         "normal interval delta",
			prevCount:    10,
			prevDuration: 4.0,
			waitCount:    17,
			waitDuration: 9 * time.Second,
			wantCount:    7,
			wantDuration: 5.0,
		},
		{
			name:         "zero activity",
			prevCount:    10,
			prevDuration: 4.0,
			waitCount:    10,
			waitDuration: 4 * time.Second,
			wantCount:    0,
			wantDuration: 0,
		},
		{
			// prevCount 50 > current 3: the raw delta would be -47, the
			// guard publishes the current cumulative 3 instead.
			name:      "count reset clamps to current cumulative",
			prevCount: 50,
			waitCount: 3,
			wantCount: 3,
		},
		{
			// prevCount 5 > current 0 and prevDuration 99 > current 2s:
			// both arms clamp.
			name:         "both counters reset clamp to current cumulative",
			prevCount:    5,
			prevDuration: 99.0,
			waitDuration: 2 * time.Second,
			wantCount:    0,
			wantDuration: 2.0,
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			stats := sql.DBStats{WaitCount: tc.waitCount, WaitDuration: tc.waitDuration}
			gotCount, gotDuration := poolStatsDelta(tc.prevCount, tc.prevDuration, stats)
			if gotCount != tc.wantCount {
				t.Errorf("count delta = %d, want %d", gotCount, tc.wantCount)
			}
			if gotDuration != tc.wantDuration {
				t.Errorf("duration delta = %v, want %v", gotDuration, tc.wantDuration)
			}
		})
	}
}

// fullOptionalConn implements every optional interface database/sql probes
// for (Pinger, Validator, SessionResetter, ConnBeginTx, ConnPrepareContext)
// with observable behaviour, so the wrapper's delegation methods can be
// verified to forward to the wrapped conn instead of hiding it.
type fullOptionalConn struct {
	prepareOnlyConn
	pinged    bool
	reset     bool
	beginTx   bool
	prepCtx   bool
	lastQuery string
}

func (c *fullOptionalConn) Ping(ctx context.Context) error {
	c.pinged = true
	return nil
}
func (c *fullOptionalConn) IsValid() bool { return true }
func (c *fullOptionalConn) ResetSession(ctx context.Context) error {
	c.reset = true
	return nil
}
func (c *fullOptionalConn) BeginTx(ctx context.Context, opts driver.TxOptions) (driver.Tx, error) {
	c.beginTx = true
	return nil, nil
}
func (c *fullOptionalConn) PrepareContext(ctx context.Context, query string) (driver.Stmt, error) {
	c.prepCtx = true
	c.lastQuery = query
	return nil, nil
}

// rejectingPinger pairs the base interface with a Pinger that fails, so
// the delegation's error path is exercised too.
type rejectingPinger struct {
	prepareOnlyConn
}

func (c *rejectingPinger) Ping(ctx context.Context) error { return errNoDriverProbe }

// TestInstrumentedConnDelegatesOptionalInterfaces verifies the wrapper
// forwards database/sql's optional interfaces (Ping, IsValid, ResetSession,
// BeginTx, PrepareContext) to the wrapped conn. Without these delegation
// methods, embedding driver.Conn promotes only Prepare/Close/Begin, so a
// wrapped modernc conn would lose SessionResetter and Validator —
// database/sql would discard rolled-back connections and skip pool
// validation — and db.Ping would succeed without touching the driver.
func TestInstrumentedConnDelegatesOptionalInterfaces(t *testing.T) {
	inner := &fullOptionalConn{}
	wrapped := &instrumentedConn{Conn: inner}
	ctx := context.Background()

	if err := wrapped.Ping(ctx); err != nil {
		t.Errorf("Ping: expected nil, got %v", err)
	}
	if !inner.pinged {
		t.Error("Ping was not delegated to the wrapped conn")
	}
	if !wrapped.IsValid() {
		t.Error("IsValid: expected the wrapped conn's true")
	}
	if err := wrapped.ResetSession(ctx); err != nil {
		t.Errorf("ResetSession: expected nil, got %v", err)
	}
	if !inner.reset {
		t.Error("ResetSession was not delegated to the wrapped conn")
	}
	if _, err := wrapped.BeginTx(ctx, driver.TxOptions{}); err != nil {
		t.Errorf("BeginTx: expected nil, got %v", err)
	}
	if !inner.beginTx {
		t.Error("BeginTx was not delegated to the wrapped conn")
	}
	if _, err := wrapped.PrepareContext(ctx, "SELECT 1"); err != nil {
		t.Errorf("PrepareContext: expected nil, got %v", err)
	}
	if !inner.prepCtx || inner.lastQuery != "SELECT 1" {
		t.Error("PrepareContext was not delegated to the wrapped conn")
	}

	// A conn with no optional interfaces takes the fallback arms instead
	// of panicking: Ping and ResetSession report success, IsValid reports
	// true, BeginTx and PrepareContext fall back to the legacy methods.
	bare := &instrumentedConn{Conn: &prepareOnlyConn{}}
	if err := bare.Ping(ctx); err != nil {
		t.Errorf("bare Ping: expected nil fallback, got %v", err)
	}
	if err := bare.ResetSession(ctx); err != nil {
		t.Errorf("bare ResetSession: expected nil fallback, got %v", err)
	}
	if !bare.IsValid() {
		t.Error("bare IsValid: expected true fallback")
	}

	// The delegating Ping forwards the wrapped conn's error unchanged.
	rej := &instrumentedConn{Conn: &rejectingPinger{}}
	if err := rej.Ping(ctx); !errors.Is(err, errNoDriverProbe) {
		t.Errorf("rejecting Ping: expected the wrapped conn's error, got %v", err)
	}
}

// TestInstrumentedConnUnwrapAndBeginTxFallback pins the two parts of the
// wrapper's delegation contract the delegation test above does not reach:
// Unwrap must expose the wrapped conn itself (modernc.org/sqlite helpers
// such as sqlite.Limit see through wrappers via it and fail on one without
// it), and BeginTx's fallback must reject option sets the legacy
// context-free Begin cannot express, exactly as database/sql's
// ctxDriverBegin would for an unwrapped conn without ConnBeginTx.
func TestInstrumentedConnUnwrapAndBeginTxFallback(t *testing.T) {
	inner := &prepareOnlyConn{}
	wrapped := &instrumentedConn{Conn: inner}
	ctx := context.Background()

	if wrapped.Unwrap() != inner {
		t.Errorf("Unwrap returned %#v, want the wrapped conn %#v", wrapped.Unwrap(), inner)
	}

	// Default options take the legacy Begin path (prepareOnlyConn's Begin
	// errors, proving the path was taken rather than the options being
	// silently dropped).
	if _, err := wrapped.BeginTx(ctx, driver.TxOptions{}); err == nil {
		t.Error("BeginTx fallback with default options: expected the wrapped Begin error, got nil")
	}
	// A read-only request is rejected, not silently begun read-write.
	if _, err := wrapped.BeginTx(ctx, driver.TxOptions{ReadOnly: true}); err == nil ||
		!strings.Contains(err.Error(), "read-only") {
		t.Errorf("BeginTx fallback with ReadOnly: expected read-only rejection, got %v", err)
	}
	// A non-default isolation level is rejected the same way.
	if _, err := wrapped.BeginTx(ctx, driver.TxOptions{Isolation: driver.IsolationLevel(4)}); err == nil ||
		!strings.Contains(err.Error(), "isolation") {
		t.Errorf("BeginTx fallback with non-default isolation: expected isolation rejection, got %v", err)
	}
}

// TestStartPoolReflectorRegistersOnWaitGroup verifies the reflector's
// lifecycle integration: a non-nil WaitGroup is decremented once the stop
// channel closes, so Shutdown's lifecycle.wg.Wait() drain covers the
// reflector the same way it covers the KB-gap sweeper. A nil WaitGroup
// must stay allowed (direct test callers).
func TestStartPoolReflectorRegistersOnWaitGroup(t *testing.T) {
	s := OpenTestDB(t)

	origInterval := storePoolReflectorInterval
	storePoolReflectorInterval = 5 * time.Millisecond
	t.Cleanup(func() { storePoolReflectorInterval = origInterval })

	var wg sync.WaitGroup
	stop := make(chan struct{})
	s.StartPoolReflector(stop, &wg)
	close(stop)

	// Done() fires within the drain timeout; WaitGroup misuse (Done more
	// often than Add) would panic here.
	done := make(chan struct{})
	go func() {
		wg.Wait()
		close(done)
	}()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("reflector did not call wg.Done() after stop closed within 5s")
	}
}
