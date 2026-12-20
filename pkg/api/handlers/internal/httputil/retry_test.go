package httputil

import (
	"context"
	"errors"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func alwaysRetryableClassifier() func(resp *http.Response, err error) RetryDecision {
	return func(resp *http.Response, err error) RetryDecision {
		if err != nil {
			return RetryDecision{Retry: false, Err: err}
		}
		if resp.StatusCode == http.StatusOK {
			return RetryDecision{Retry: false}
		}
		return RetryDecision{Retry: true, Err: errors.New("retryable status")}
	}
}

func TestDoWithRetry_SucceedsFirstAttempt(t *testing.T) {
	calls := 0
	resp, err := DoWithRetry(context.Background(), RetryConfig{MaxAttempts: 3, BaseDelay: time.Millisecond},
		func() (*http.Response, error) {
			calls++
			return &http.Response{StatusCode: http.StatusOK}, nil
		},
		alwaysRetryableClassifier(),
	)
	require.NoError(t, err)
	require.NotNil(t, resp)
	require.Equal(t, 1, calls)
}

func TestDoWithRetry_RetriesThenSucceeds(t *testing.T) {
	calls := 0
	resp, err := DoWithRetry(context.Background(), RetryConfig{MaxAttempts: 3, BaseDelay: time.Millisecond},
		func() (*http.Response, error) {
			calls++
			if calls < 3 {
				return &http.Response{StatusCode: http.StatusTooManyRequests}, nil
			}
			return &http.Response{StatusCode: http.StatusOK}, nil
		},
		alwaysRetryableClassifier(),
	)
	require.NoError(t, err)
	require.NotNil(t, resp)
	require.Equal(t, 3, calls)
}

func TestDoWithRetry_ExhaustsAttempts(t *testing.T) {
	calls := 0
	resp, err := DoWithRetry(context.Background(), RetryConfig{MaxAttempts: 3, BaseDelay: time.Millisecond},
		func() (*http.Response, error) {
			calls++
			return &http.Response{StatusCode: http.StatusTooManyRequests}, nil
		},
		alwaysRetryableClassifier(),
	)
	require.Error(t, err)
	require.Nil(t, resp)
	require.Equal(t, 3, calls)
}

func TestDoWithRetry_RespectsContextCancellationDuringBackoff(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	calls := 0
	go func() {
		time.Sleep(20 * time.Millisecond)
		cancel()
	}()
	_, err := DoWithRetry(ctx, RetryConfig{MaxAttempts: 5, BaseDelay: time.Second},
		func() (*http.Response, error) {
			calls++
			return &http.Response{StatusCode: http.StatusTooManyRequests}, nil
		},
		alwaysRetryableClassifier(),
	)
	require.Error(t, err)
	require.Equal(t, 1, calls)
}

func TestDoWithRetry_RespectsRetryAfterHeader(t *testing.T) {
	calls := 0
	start := time.Now()
	_, err := DoWithRetry(context.Background(), RetryConfig{MaxAttempts: 2, BaseDelay: time.Hour, RespectRetryAfter: true},
		func() (*http.Response, error) {
			calls++
			if calls == 1 {
				header := make(http.Header)
				header.Set("Retry-After", "1")
				resp := &http.Response{StatusCode: http.StatusTooManyRequests, Header: header}
				return resp, nil
			}
			return &http.Response{StatusCode: http.StatusOK}, nil
		},
		alwaysRetryableClassifier(),
	)
	require.NoError(t, err)
	elapsed := time.Since(start)
	require.GreaterOrEqual(t, elapsed, time.Second, "should wait at least the Retry-After duration")
	require.Less(t, elapsed, 5*time.Second, "Retry-After=1 should override the 1h base delay")
}

func TestDoWithRetry_ReturnsImmediatelyOnPreCancelledContext(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	calls := 0
	resp, err := DoWithRetry(ctx, RetryConfig{MaxAttempts: 3, BaseDelay: time.Millisecond},
		func() (*http.Response, error) {
			calls++
			return &http.Response{StatusCode: http.StatusOK}, nil
		},
		alwaysRetryableClassifier(),
	)
	require.ErrorIs(t, err, context.Canceled)
	require.Nil(t, resp)
	require.Equal(t, 0, calls)
}

func TestDoWithRetry_MaxDelayCapsBackoff(t *testing.T) {
	calls := 0
	var backoffs []time.Duration
	_, err := DoWithRetry(context.Background(),
		RetryConfig{
			MaxAttempts: 3,
			BaseDelay:   50 * time.Millisecond,
			MaxDelay:    time.Millisecond,
			OnRetry: func(attempt int, backoff time.Duration) {
				backoffs = append(backoffs, backoff)
			},
		},
		func() (*http.Response, error) {
			calls++
			return &http.Response{StatusCode: http.StatusTooManyRequests}, nil
		},
		alwaysRetryableClassifier(),
	)
	require.Error(t, err)
	require.Equal(t, 3, calls)
	require.Len(t, backoffs, 2)
	for _, b := range backoffs {
		require.Equal(t, time.Millisecond, b, "backoff should be capped at MaxDelay")
	}
}

func TestDoWithRetry_OnRetryReportsAttemptNumbers(t *testing.T) {
	var attempts []int
	_, err := DoWithRetry(context.Background(),
		RetryConfig{
			MaxAttempts: 3,
			BaseDelay:   time.Millisecond,
			OnRetry: func(attempt int, backoff time.Duration) {
				attempts = append(attempts, attempt)
			},
		},
		func() (*http.Response, error) {
			return &http.Response{StatusCode: http.StatusTooManyRequests}, nil
		},
		alwaysRetryableClassifier(),
	)
	require.Error(t, err)
	require.Equal(t, []int{1, 2}, attempts)
}

func TestDoWithRetry_IgnoresInvalidRetryAfterHeader(t *testing.T) {
	calls := 0
	start := time.Now()
	_, err := DoWithRetry(context.Background(), RetryConfig{MaxAttempts: 2, BaseDelay: time.Millisecond, RespectRetryAfter: true},
		func() (*http.Response, error) {
			calls++
			if calls == 1 {
				header := make(http.Header)
				header.Set("Retry-After", "not-a-number")
				return &http.Response{StatusCode: http.StatusTooManyRequests, Header: header}, nil
			}
			return &http.Response{StatusCode: http.StatusOK}, nil
		},
		alwaysRetryableClassifier(),
	)
	require.NoError(t, err)
	require.Equal(t, 2, calls)
	require.Less(t, time.Since(start), time.Second, "invalid Retry-After should fall back to the computed backoff")
}

func TestDoWithRetry_NetworkErrorNotRetriedByDefault(t *testing.T) {
	calls := 0
	_, err := DoWithRetry(context.Background(), RetryConfig{MaxAttempts: 3, BaseDelay: time.Millisecond},
		func() (*http.Response, error) {
			calls++
			return nil, errors.New("boom")
		},
		alwaysRetryableClassifier(),
	)
	require.Error(t, err)
	require.Equal(t, 1, calls)
}

func TestDoWithRetry_BackoffShiftIsClampedForHugeMaxAttempts(t *testing.T) {
	// gosec G115 (issue #26121): the old expression converted
	// attempt-1 through uint after shifting int64(1), which the pinned
	// nightly gosec flags as an integer-overflow conversion. Worse, the
	// naive shift overflows int64 negative once attempt-1 reaches ~44
	// for a 1ms base, and a negative duration escapes DoWithRetry's
	// MaxDelay cap (negative < MaxDelay), leaking a garbage backoff
	// through OnRetry. The shift is now clamped and saturated by
	// shiftBackoff, so every computed backoff stays positive and the
	// MaxDelay cap still bounds it.
	var backoffs []time.Duration
	_, err := DoWithRetry(context.Background(),
		RetryConfig{
			MaxAttempts: 100,
			BaseDelay:   time.Millisecond,
			MaxDelay:    2 * time.Millisecond,
			OnRetry: func(attempt int, backoff time.Duration) {
				backoffs = append(backoffs, backoff)
			},
		},
		func() (*http.Response, error) {
			return &http.Response{StatusCode: http.StatusTooManyRequests}, nil
		},
		alwaysRetryableClassifier(),
	)
	require.Error(t, err)
	require.NotEmpty(t, backoffs)
	// The unshifted first retry is exactly BaseDelay.
	require.Equal(t, time.Millisecond, backoffs[0], "first retry backoff should be BaseDelay, got %v", backoffs[0])
	// The second retry is BaseDelay<<1; from the third on, MaxDelay caps.
	for i, b := range backoffs {
		require.Positive(t, int64(b), "backoff %d must stay positive, got %v (an overflowed shift reads negative)", i, b)
		require.LessOrEqual(t, b, 2*time.Millisecond, "backoff %d must stay capped by MaxDelay, got %v", i, b)
	}
	// All 99 retries ran their OnRetry (MaxAttempts 100, first attempt
	// is not a retry).
	require.Len(t, backoffs, 99)
}

func TestShiftBackoffSaturatesInsteadOfWrapping(t *testing.T) {
	// A base large enough that even the clamped shift would carry a bit
	// past int64's sign: shiftBackoff must saturate at math.MaxInt64
	// rather than wrap negative (a negative duration escapes the
	// MaxDelay cap in DoWithRetry).
	base := 100 * time.Second // 37 bits; maxBackoffShift 29 >= 64-37
	got := shiftBackoff(base, 50)
	require.Equal(t, time.Duration(math.MaxInt64), got, "oversized shift must saturate at MaxInt64, got %v", got)

	// Small bases use the clamped shift directly.
	require.Equal(t, time.Millisecond, shiftBackoff(time.Millisecond, 0))
	require.Equal(t, 2*time.Millisecond, shiftBackoff(time.Millisecond, 1))
	require.Equal(t, time.Millisecond<<maxBackoffShift, shiftBackoff(time.Millisecond, 99))

	// Non-positive bases pass through untouched.
	require.Zero(t, shiftBackoff(0, 7))
	require.Equal(t, -time.Second, shiftBackoff(-time.Second, 7))

	// The saturation must hold for the extreme base as well: doubling
	// MaxInt64 wraps negative in plain int64 arithmetic, so the helper
	// must saturate rather than return a negative duration.
	require.Equal(t, time.Duration(math.MaxInt64), shiftBackoff(time.Duration(math.MaxInt64), 1))
}

func TestShiftBackoffAvoidsG115Conversions(t *testing.T) {
	// Issue #26121 recurred because the first fix's rewritten helper
	// introduced NEW integer type conversions (uint(s), uint64(base))
	// that gosec's G115 also flags: the nightly went from 1 HIGH finding
	// to 2. The helper must keep its whole computation in int64-typed
	// arithmetic with no conversions at all, so nothing in the file
	// matches the G115 shape. This test pins that contract on the
	// helper's own source, mirroring pkg/k8s's boundary test style.
	_, filename, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatal("failed to determine current test file path")
	}
	src, err := os.ReadFile(filepath.Join(filepath.Dir(filename), "retry.go"))
	if err != nil {
		t.Fatalf("reading retry.go source: %v", err)
	}
	for _, banned := range []string{"uint(", "uint64(", "uint32(", "int64("} {
		if strings.Contains(string(src), banned) {
			t.Fatalf("retry.go reintroduces an integer type conversion %q that gosec G115 can flag (issue #26121): keep shiftBackoff in plain int64 arithmetic", banned)
		}
	}
}
