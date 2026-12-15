package middleware_test

import (
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gofiber/fiber/v2"

	"github.com/kubestellar/console/pkg/api/middleware"
)

// testOKBody is the response body returned by the downstream handler in tests.
const testOKBody = "ok"

// newTestApp creates a Fiber app with the CSRF middleware and a catch-all
// handler that returns 200 "ok" for any route.
func newTestApp() *fiber.App {
	app := fiber.New()
	app.Use(middleware.RequireCSRF())
	app.Use(func(c *fiber.Ctx) error {
		return c.SendString(testOKBody)
	})
	return app
}

func TestCSRF_SafeMethodsPassThrough(t *testing.T) {
	t.Parallel()
	app := newTestApp()

	safeMethods := []string{
		http.MethodGet,
		http.MethodHead,
		http.MethodOptions,
	}

	for _, method := range safeMethods {
		t.Run(method, func(t *testing.T) {
			req := httptest.NewRequest(method, "/any-path", nil)
			req.Host = "localhost"
			// No CSRF header — should still pass for safe methods
			resp, err := app.Test(req)
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if resp.StatusCode != http.StatusOK {
				t.Errorf("expected 200, got %d", resp.StatusCode)
			}
		})
	}
}

func TestCSRF_UnsafeMethodsRejectedWithoutHeader(t *testing.T) {
	t.Parallel()
	app := newTestApp()

	unsafeMethods := []string{
		http.MethodPost,
		http.MethodPut,
		http.MethodDelete,
		http.MethodPatch,
	}

	for _, method := range unsafeMethods {
		t.Run(method, func(t *testing.T) {
			req := httptest.NewRequest(method, "/any-path", nil)
			req.Host = "localhost"
			resp, err := app.Test(req)
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if resp.StatusCode != http.StatusForbidden {
				t.Errorf("expected 403, got %d", resp.StatusCode)
			}
		})
	}
}

func TestCSRF_UnsafeMethodsRejectedWithWrongValue(t *testing.T) {
	t.Parallel()
	app := newTestApp()

	req := httptest.NewRequest(http.MethodPost, "/any-path", nil)
	req.Host = "localhost"
	req.Header.Set(middleware.CSRFHeaderName, "BadValue")
	resp, err := app.Test(req)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if resp.StatusCode != http.StatusForbidden {
		t.Errorf("expected 403, got %d", resp.StatusCode)
	}
}

func TestCSRF_UnsafeMethodsPassWithCorrectHeader(t *testing.T) {
	t.Parallel()
	app := newTestApp()

	unsafeMethods := []string{
		http.MethodPost,
		http.MethodPut,
		http.MethodDelete,
		http.MethodPatch,
	}

	for _, method := range unsafeMethods {
		t.Run(method, func(t *testing.T) {
			req := httptest.NewRequest(method, "/any-path", nil)
			req.Host = "localhost"
			req.Header.Set(middleware.CSRFHeaderName, middleware.CSRFHeaderValue)
			resp, err := app.Test(req)
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if resp.StatusCode != http.StatusOK {
				t.Errorf("expected 200, got %d", resp.StatusCode)
			}
			body, _ := io.ReadAll(resp.Body)
			if string(body) != testOKBody {
				t.Errorf("expected body %q, got %q", testOKBody, string(body))
			}
		})
	}
}

// TestCSRF_CSPReportPathPassesWithoutHeader pins the browser-beacon exemption
// (console-live #20594): a browser firing a CSP violation report POSTs to
// /api/csp-report with no custom headers by spec, so the guard must not 403
// it - the live canary's auth-boundary invariant failed on exactly that 403
// once #25824 pointed report-uri at the collector. The endpoint stays
// unauthenticated, publicLimiter-rate-limited and body-capped, so no CSRF
// surface exists on it.
func TestCSRF_CSPReportPathPassesWithoutHeader(t *testing.T) {
	t.Parallel()
	app := newTestApp()

	req := httptest.NewRequest(http.MethodPost, "/api/csp-report", nil)
	req.Host = "localhost"
	// No X-Requested-With: browsers cannot attach one to a CSP report.
	resp, err := app.Test(req)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if resp.StatusCode != http.StatusOK {
		t.Errorf("expected 200 for the CSP report-uri target (browser POSTs carry no custom header), got %d", resp.StatusCode)
	}
	body, _ := io.ReadAll(resp.Body)
	if string(body) != testOKBody {
		t.Errorf("expected body %q, got %q", testOKBody, string(body))
	}
}

// TestCSRF_ExemptionIsPathExact ensures the exemption cannot be walked with a
// path extension or prefix trick: only the exact /api/csp-report path is
// exempt; sibling and suffixed paths keep the full guard.
func TestCSRF_ExemptionIsPathExact(t *testing.T) {
	t.Parallel()
	app := newTestApp()

	notExempt := []string{
		"/api/csp-report/",
		"/api/csp-report/other",
		"/api/csp-reports",
		"/api/other",
	}

	for _, path := range notExempt {
		t.Run(path, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodPost, path, nil)
			req.Host = "localhost"
			resp, err := app.Test(req)
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if resp.StatusCode != http.StatusForbidden {
				t.Errorf("expected 403 for %q (the exemption is exact-match on /api/csp-report only), got %d", path, resp.StatusCode)
			}
		})
	}
}
