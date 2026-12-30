package store

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"errors"
	"net/http"
	"sync"
	"time"

	consolemetrics "github.com/kubestellar/console/pkg/api/metrics"
	"github.com/kubestellar/console/pkg/safego"
	"github.com/prometheus/client_golang/prometheus/promhttp"
)

// This file is the store layer's half of issue #26729: pkg/store was the
// only always-on console-server package with zero Prometheus coverage.
// The conn wrapper below is a single choke point (installed by
// fkConnector.Connect, through which every physical connection passes) that
// counts and times every SQL statement the pool makes, so ~260 call sites
// across 26 store files are covered without editing any of them.
//
// No exporter or external data flow is added: series land on the default
// registry the console's existing /metrics endpoint already serves.

// sqliteErrCode extracts the modernc.org/sqlite result code from an error
// returned by the driver, via its exported sqlite.Error type. Returns -1
// for errors that are not driver errors (context cancellation, pool-level
// failures), which the metrics layer classifies as "other".
func sqliteErrCode(err error) int {
	var codeErr interface{ Code() int }
	if errors.As(err, &codeErr) {
		return codeErr.Code()
	}
	return -1
}

// instrumentedConn wraps a driver.Conn so every statement the connection
// pool routes through ExecContext/QueryContext is counted and timed, and
// every failure classified into the bounded StoreError* enum. It embeds the
// wrapped conn and delegates the driver's optional interfaces (Ping,
// IsValid, ResetSession, BeginTx, PrepareContext) so wrapping does not
// hide them from database/sql; see the delegation methods below.
type instrumentedConn struct {
	driver.Conn
}

// Unwrap returns the wrapped connection. modernc.org/sqlite's exported
// helpers (e.g. sqlite.Limit) use it to see through wrappers, and fail on
// one without it — the driver's connector docs name it as part of the
// wrapper contract alongside the optional interfaces below.
func (c *instrumentedConn) Unwrap() driver.Conn { return c.Conn }

// instrument is the shared funnel for both statement entry points.
func instrument(operation string, err error, start time.Time) {
	consolemetrics.RecordStoreSQLDuration(operation, time.Since(start))
	if err != nil {
		consolemetrics.RecordStoreSQLError(operation, sqliteErrCode(err))
	}
}

// Optional-interface delegation. Embedding driver.Conn promotes only that
// interface's own methods (Prepare, Close, Begin), so the modernc conn's
// Pinger, Validator, SessionResetter, ConnBeginTx and ConnPrepareContext
// implementations would be hidden by the wrap: database/sql would then
// discard rolled-back connections instead of resetting them (it derives
// keepConnOnRollback from SessionResetter && Validator), skip validation
// when returning connections to the pool, and fall back to
// context.Background() Prepare. Delegating each optional interface with a
// fallback preserves the unwrapped driver's behaviour for every conn that
// implements it while keeping the wrapper safe for one that does not.
func (c *instrumentedConn) Ping(ctx context.Context) error {
	if p, ok := c.Conn.(driver.Pinger); ok {
		return p.Ping(ctx)
	}
	return nil
}

func (c *instrumentedConn) IsValid() bool {
	if v, ok := c.Conn.(driver.Validator); ok {
		return v.IsValid()
	}
	return true
}

func (c *instrumentedConn) ResetSession(ctx context.Context) error {
	if s, ok := c.Conn.(driver.SessionResetter); ok {
		return s.ResetSession(ctx)
	}
	return nil
}

func (c *instrumentedConn) BeginTx(ctx context.Context, opts driver.TxOptions) (driver.Tx, error) {
	if b, ok := c.Conn.(driver.ConnBeginTx); ok {
		return b.BeginTx(ctx, opts)
	}
	// Fall back exactly as database/sql's ctxDriverBegin would for a conn
	// without ConnBeginTx: the context-free Begin for default options, and
	// an error for options the legacy interface cannot express.
	if opts.ReadOnly {
		return nil, errors.New("sql: driver does not support read-only transactions")
	}
	if opts.Isolation != driver.IsolationLevel(sql.LevelDefault) {
		return nil, errors.New("sql: driver does not support non-default isolation level")
	}
	return c.Conn.Begin()
}

func (c *instrumentedConn) PrepareContext(ctx context.Context, query string) (driver.Stmt, error) {
	if p, ok := c.Conn.(driver.ConnPrepareContext); ok {
		return p.PrepareContext(ctx, query)
	}
	// Fall back to the legacy Prepare the embedded interface promotes.
	return c.Conn.Prepare(query)
}

func (c *instrumentedConn) ExecContext(ctx context.Context, query string, args []driver.NamedValue) (driver.Result, error) {
	start := time.Now()
	execer, ok := c.Conn.(driver.ExecerContext)
	if !ok {
		// The wrapped conn wants the Prepare path; skip instrumentation
		// rather than panic. modernc.org/sqlite implements ExecerContext,
		// so this arm is unreachable with the current driver.
		return nil, driver.ErrSkip
	}
	res, err := execer.ExecContext(ctx, query, args)
	instrument(consolemetrics.StoreOperationExec, err, start)
	return res, err
}

func (c *instrumentedConn) QueryContext(ctx context.Context, query string, args []driver.NamedValue) (driver.Rows, error) {
	start := time.Now()
	queryer, ok := c.Conn.(driver.QueryerContext)
	if !ok {
		return nil, driver.ErrSkip
	}
	rows, err := queryer.QueryContext(ctx, query, args)
	instrument(consolemetrics.StoreOperationQuery, err, start)
	return rows, err
}

// storePoolReflectorInterval is how often pool stats are sampled from
// db.Stats() onto the console_store_pool_* gauges. A var (not a const) so
// tests can shorten it instead of waiting a real 15s per tick.
var storePoolReflectorInterval = 15 * time.Second

// poolStatsDelta computes the per-interval wait deltas from the
// cumulative db.Stats() counters, guarding against a counter reset (a
// recreated pool) that would make the raw difference negative: in that
// case the current cumulative value is published as the interval's delta.
func poolStatsDelta(prevCount int64, prevDuration float64, stats sql.DBStats) (int64, float64) {
	waitCount := stats.WaitCount - prevCount
	waitDuration := stats.WaitDuration.Seconds() - prevDuration
	if waitCount < 0 {
		waitCount = stats.WaitCount
	}
	if waitDuration < 0 {
		waitDuration = stats.WaitDuration.Seconds()
	}
	return waitCount, waitDuration
}

// StartPoolReflector samples db.Stats() every
// storePoolReflectorInterval and publishes the bounded pool gauges. The
// wait counters are cumulative in db.Stats(), so the reflector publishes
// per-interval deltas via poolStatsDelta. It stops when stop is closed
// (server shutdown), registering on wg when non-nil so Shutdown's
// lifecycle.wg.Wait() drain covers it the same way it covers the KB-gap
// sweeper. Exported so pkg/api can run it on the server lifecycle; tests
// that build stores directly do not call it and so spawn no goroutine.
func (s *SQLiteStore) StartPoolReflector(stop <-chan struct{}, wg *sync.WaitGroup) {
	db := s.db
	if wg != nil {
		wg.Add(1)
	}
	safego.GoWith("store/pool-reflector", func() {
		if wg != nil {
			defer wg.Done()
		}
		ticker := time.NewTicker(storePoolReflectorInterval)
		defer ticker.Stop()
		var lastWaitCount int64
		var lastWaitDuration float64
		for {
			select {
			case <-stop:
				return
			case <-ticker.C:
				stats := db.Stats()
				waitCount, waitDuration := poolStatsDelta(lastWaitCount, lastWaitDuration, stats)
				lastWaitCount = stats.WaitCount
				lastWaitDuration = stats.WaitDuration.Seconds()
				consolemetrics.RecordStorePoolStats(
					stats.OpenConnections, stats.InUse, stats.Idle,
					waitCount, waitDuration,
				)
			}
		}
	})
}

// MetricsHandler returns the Prometheus HTTP handler for the store's own
// metrics endpoint, served by kc-agent-style sidecars that want store
// series without the full console app. The console server itself serves
// these series on its existing /metrics route via pkg/api/metrics.Handler.
func MetricsHandler() http.Handler {
	return promhttp.Handler()
}
