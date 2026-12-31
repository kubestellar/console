package ops

import (
	"fmt"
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
		{"valid report-to array", `[{"type":"csp-violation","body":{"document-uri":"https://console.kubestellar.io/","effective-directive":"style-src-elem","blocked-uri":"inline"}}]`, "application/reports+json"},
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

func TestCSPReportHandler_RecordsAcceptedReportToOutcome(t *testing.T) {
	app := newCSPReportApp()
	before := cspReportOutcomeCounts(t, app)
	_, err := cspReportRequest(
		`[{"type":"csp-violation","body":{"document-uri":"https://console.kubestellar.io/","effective-directive":"style-src-elem","blocked-uri":"inline"}}]`,
		"application/reports+json",
	).do(t, app)
	require.NoError(t, err)
	after := cspReportOutcomeCounts(t, app)

	assert.Equal(t, before["accepted"]+1, after["accepted"])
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

	// The counter lives on the global default Prometheus registry, shared
	// with every other test in this package, so the assertion must be on the
	// DELTA the request causes, never on the series being absent.
	before := cspReportOutcomeCounts(t, app)
	_, err := cspReportRequest(`{"not":"a report"}`, "application/json").do(t, app)
	require.NoError(t, err)
	after := cspReportOutcomeCounts(t, app)

	// A non-report POST is endpoint noise, not a report outcome: no outcome
	// counter may move for it.
	for _, outcome := range []string{"accepted", "rejected_parse", "rejected_body"} {
		assert.Equal(t, before[outcome], after[outcome],
			"wrong-content-type request must not move the %s counter", outcome)
	}
}

// cspReportOutcomeCounts parses the console_csp_reports_total series out of
// /metrics into an outcome -> current-value map.
func cspReportOutcomeCounts(t *testing.T, app *fiber.App) map[string]float64 {
	t.Helper()
	scraped := scrapeMetrics(t, app)
	counts := map[string]float64{"accepted": 0, "rejected_parse": 0, "rejected_body": 0}
	for _, line := range strings.Split(scraped, "\n") {
		var outcome string
		var value float64
		if _, err := fmt.Sscanf(line, `console_csp_reports_total{outcome=%q} %g`, &outcome, &value); err != nil {
			continue
		}
		counts[outcome] = value
	}
	return counts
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
		{"blob:https://x", "blob"}, // scheme token before the first colon wins, matching how CSP reports name it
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
