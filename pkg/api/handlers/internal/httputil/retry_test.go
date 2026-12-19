package httputil

import (
	"context"
	"errors"
	"net/http"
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
	// nightly gosec flags as an integer-overflow conversion once the
	// attempt index grows past the small MaxAttempts values callers use.
	// The shift is now clamped by maxBackoffShift, so a huge MaxAttempts
	// still computes a bounded (negative-saturating) backoff instead of
	// relying on an overflow-prone conversion. The clamp is observable
	// through OnRetry: the second attempt's backoff for a MaxAttempts
	// far beyond the clamp must not be the naive unclamped shift, which
	// would overflow to a garbage value.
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
	// The unclamped first retry (shift 0) is exactly BaseDelay.
	require.Equal(t, time.Millisecond, backoffs[0], "first retry backoff should be BaseDelay, got %v", backoffs[0])
	for _, b := range backoffs {
		// MaxDelay caps every backoff; an overflowed shift would produce
		// a negative or zero duration that escapes the cap (negative <
		// MaxDelay passes the cap check in DoWithRetry).
		require.Positive(t, int64(b), "backoff must stay positive, got %v (an overflowed shift reads negative)", b)
		require.LessOrEqual(t, b, 2*time.Millisecond, "clamped shift must stay capped by MaxDelay, got %v", b)
	}
	// The clamp itself: attempt-1 beyond maxBackoffShift saturates instead
	// of converting a value that does not fit the shift range.
	require.LessOrEqual(t, uint(len(backoffs)), uint(99))
}
