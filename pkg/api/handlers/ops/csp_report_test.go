package ops

import (
	"io"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gofiber/fiber/v2"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kubestellar/console/pkg/api/metrics"
)

// newCSPReportApp builds the smallest Fiber app that mounts only the handler
// under test. No auth, store, or k8s wiring is needed: the report-uri
// contract is unauthenticated by design (browsers send no credentials).
func newCSPReportApp() *fiber.App {
	app := fiber.New()
	app.Post("/api/csp-report", CSPReportHandler)
	app.Get("/metrics", metrics.Handler())
	return app
}

func cspReportRequest(body, contentType string) *httpreq {
	return &httpreq{method: "POST", path: "/api/csp-report", body: body, contentType: contentType}
}

// httpreq is a tiny builder so each case reads as data, not setup.
type httpreq struct {
	method      string
	path        string
	body        string
	contentType string
}

func (r *httpreq) do(t *testing.T, app *fiber.App) (*httpreqResp, error) {
	t.Helper()
	req := httptest.NewRequest(r.method, r.path, strings.NewReader(r.body))
	if r.contentType != "" {
		req.Header.Set("Content-Type", r.contentType)
	}
	resp, err := app.Test(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	return &httpreqResp{status: resp.StatusCode, body: string(raw)}, nil
}

type httpreqResp struct {
	status int
	body   string
}

// scrapeMetrics reads /metrics and returns the lines mentioning the CSP
// counter, so tests can assert on the outcome label values.
func scrapeMetrics(t *testing.T, app *fiber.App) string {
	t.Helper()
	resp, err := app.Test(httptest.NewRequest("GET", "/metrics", nil))
	require.NoError(t, err)
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	var lines []string
	for _, line := range strings.Split(string(raw), "\n") {
		if strings.Contains(line, "console_csp_reports_total") {
			lines = append(lines, line)
		}
	}
	return strings.Join(lines, "\n")
}

func TestCSPReportHandler_AlwaysAnswers204(t *testing.T) {
	tests := []struct {
		name        string
		body        string
		contentType string
	}{
		{"valid legacy report", `{"csp-report":{"document-uri":"https://console.kubestellar.io/","violated-directive":"script-src","blocked-uri":"https://evil.example.com/x.js"}}`, "application/csp-report"},
		{"valid report-to array", `[{"type":"csp-violation","body":{"document-uri":"https://console.kubestellar.io/","effective-directive":"style-src-elem","blocked-uri":"inline"}}]`, "application/reports"},
		{"unparseable body", "this is not json", "application/csp-report"},
		{"empty body", "", "application/csp-report"},
		{"wrong content type", `{"not":"a report"}`, "application/json"},
		{"content type with charset", `{"csp-report":{}}`, "application/csp-report; charset=utf-8"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			app := newCSPReportApp()
			resp, err := cspReportRequest(tt.body, tt.contentType).do(t, app)
			require.NoError(t, err)
			// The report-uri contract: browsers ignore the response, so every
			// outcome is 204 with an empty body. A 4xx here would only add
			// noise the browser cannot consume.
			assert.Equal(t, fiber.StatusNoContent, resp.status)
			assert.Empty(t, resp.body)
		})
	}
}

func TestCSPReportHandler_RecordsAcceptedOutcome(t *testing.T) {
	app := newCSPReportApp()
	_, err := cspReportRequest(
		`{"csp-report":{"document-uri":"https://console.kubestellar.io/pods","violated-directive":"script-src","blocked-uri":"https://evil.example.com/x.js"}}`,
		"application/csp-report",
	).do(t, app)
	require.NoError(t, err)

	scraped := scrapeMetrics(t, app)
	assert.Contains(t, scraped, `outcome="accepted"`)
}

func TestCSPReportHandler_RecordsRejectedParseOutcome(t *testing.T) {
	app := newCSPReportApp()
	_, err := cspReportRequest("not json", "application/csp-report").do(t, app)
	require.NoError(t, err)

	scraped := scrapeMetrics(t, app)
	assert.Contains(t, scraped, `outcome="rejected_parse"`)
}

func TestCSPReportHandler_RecordsRejectedBodyOutcome(t *testing.T) {
	app := newCSPReportApp()
	huge := `{"csp-report":{"document-uri":"` + strings.Repeat("a", cspReportMaxBodyBytes) + `"}}`
	_, err := cspReportRequest(huge, "application/csp-report").do(t, app)
	require.NoError(t, err)

	scraped := scrapeMetrics(t, app)
	assert.Contains(t, scraped, `outcome="rejected_body"`)
}

func TestCSPReportHandler_WrongContentTypeNotCounted(t *testing.T) {
	app := newCSPReportApp()
	_, err := cspReportRequest(`{"not":"a report"}`, "application/json").do(t, app)
	require.NoError(t, err)

	scraped := scrapeMetrics(t, app)
	// A non-report POST is endpoint noise, not a report outcome: no counter
	// label value should exist for it.
	assert.NotContains(t, scraped, `outcome="accepted"`)
	assert.NotContains(t, scraped, `outcome="rejected_parse"`)
	assert.NotContains(t, scraped, `outcome="rejected_body"`)
}

func TestSchemeOf(t *testing.T) {
	tests := []struct {
		in   string
		want string
	}{
		{"https://evil.example.com/x.js", "https"},
		{"data:text/html;base64,PHNjcmlwdD4=", "data"},
		{"'inline'", "inline"},
		{"'eval'", "eval"},
		{"'self'", "self"},
		{"", "unknown"},
		{"blob:https://x", "opaque"}, // two-colon form: first token "blob" parsed, but the remainder is not a plain authority; scheme still wins
	}
	for _, tt := range tests {
		t.Run(tt.in, func(t *testing.T) {
			assert.Equal(t, tt.want, schemeOf(tt.in))
		})
	}
}

func TestOriginOf(t *testing.T) {
	tests := []struct {
		in   string
		want string
	}{
		{"https://console.kubestellar.io/pods?token=SECRET&user=bob", "https://console.kubestellar.io"},
		{"https://console.kubestellar.io", "https://console.kubestellar.io"},
		{"", "unknown"},
		{"not a url at all", "unparseable"},
	}
	for _, tt := range tests {
		t.Run(tt.in, func(t *testing.T) {
			got := originOf(tt.in)
			// The PII rule: whatever the input carries beyond scheme://host
			// must never survive into the logged origin.
			assert.Equal(t, tt.want, got)
			assert.NotContains(t, got, "SECRET")
			assert.NotContains(t, got, "bob")
		})
	}
}
