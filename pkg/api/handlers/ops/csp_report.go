package ops

import (
	"encoding/json"
	"log/slog"
	"net/url"
	"strings"

	"github.com/gofiber/fiber/v2"

	consolemetrics "github.com/kubestellar/console/pkg/api/metrics"
)

// CSP violation report collection (issue #25824).
//
// The browser POSTs every Content-Security-Policy violation to the
// report-uri target. On console.kubestellar.io the Netlify Function
// web/netlify/functions/csp-report.mts serves it; this handler is the Go
// twin for self-hosted deployments, where the CSP middleware
// (pkg/api/middleware_setup.go) names this route in its report-uri.
//
// The report-uri contract is fire-and-forget: browsers ignore the response,
// so the handler always answers 204 and every failure mode is a log line
// plus a console_csp_reports_total{outcome} counter — never a response the
// browser would render. Logged fields are only the document origin, the
// violated directive, and the blocked-URI scheme; the full blocked URI and
// document URI can carry query-string PII and are never logged.

// cspReportMaxBodyBytes caps the report body. A CSP report is a few hundred
// bytes; 64 KiB matches the analyticsBodyGuard cap the repo already uses for
// browser-POSTed payloads.
const cspReportMaxBodyBytes = 64 * 1024

// cspReportContentTypes are the two content types browsers use: the legacy
// report-uri mechanism (application/csp-report) and the Report-To mechanism
// (application/reports+json).
var cspReportContentTypes = map[string]bool{
	"application/csp-report":   true,
	"application/reports+json": true,
}

// cspReportBody is the legacy report-uri shape: {"csp-report": {...}}.
type cspReportBody struct {
	CSPReport cspReportFields `json:"csp-report"`
}

// cspReportFields carries the bounded fields we log. JSON keys use the
// kebab-case names of the CSP Report API.
type cspReportFields struct {
	DocumentURI        string `json:"document-uri"`
	ViolatedDirective  string `json:"violated-directive"`
	EffectiveDirective string `json:"effective-directive"`
	BlockedURI         string `json:"blocked-uri"`
}

// cspReportToEntry is one entry of the Report-To array shape.
type cspReportToEntry struct {
	Type string          `json:"type"`
	Body cspReportFields `json:"body"`
}

// originOf reduces a URL to its origin — query strings and paths can carry PII.
func originOf(raw string) string {
	if raw == "" {
		return "unknown"
	}
	parsed, err := url.Parse(raw)
	if err != nil || parsed.Scheme == "" || parsed.Host == "" {
		return "unparseable"
	}
	return parsed.Scheme + "://" + parsed.Host
}

// schemeOf reduces a blocked URI to its scheme or CSP keyword ("inline",
// "eval", "self"), which carries all the diagnostic value of a report.
func schemeOf(raw string) string {
	if raw == "" {
		return "unknown"
	}
	if raw == "'inline'" || raw == "'eval'" || raw == "'self'" {
		return strings.Trim(raw, "'")
	}
	if idx := strings.Index(raw, ":"); idx > 0 && isSchemeToken(raw[:idx]) {
		return raw[:idx]
	}
	return "opaque"
}

// isSchemeToken reports whether s is a syntactically valid URL scheme.
func isSchemeToken(s string) bool {
	if s == "" {
		return false
	}
	for i, r := range s {
		switch {
		case r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z':
		case r >= '0' && r <= '9', r == '+', r == '-', r == '.':
			if i == 0 {
				return false
			}
		default:
			return false
		}
	}
	return true
}

// CSPReportHandler receives one browser CSP violation report at
// POST /api/csp-report. Always 204 (fire-and-forget contract); bounded
// fields are logged via slog.Warn and counted via
// consolemetrics.RecordCSPReport.
func CSPReportHandler(c *fiber.Ctx) error {
	contentType := strings.TrimSpace(strings.SplitN(c.Get("Content-Type"), ";", 2)[0])
	if !cspReportContentTypes[strings.ToLower(contentType)] {
		slog.Warn("[CSPReport] rejected content-type", "content_type", contentType)
		// Not counted as an outcome: not a report at all.
		return c.SendStatus(fiber.StatusNoContent)
	}

	if len(c.Body()) > cspReportMaxBodyBytes {
		slog.Warn("[CSPReport] rejected oversized body", "limit_bytes", cspReportMaxBodyBytes)
		consolemetrics.RecordCSPReport(consolemetrics.CSPReportOutcomeRejectedBody)
		return c.SendStatus(fiber.StatusNoContent)
	}

	var fields cspReportFields
	body := c.Body()
	if strings.EqualFold(contentType, "application/reports+json") {
		var entries []cspReportToEntry
		if err := json.Unmarshal(body, &entries); err != nil {
			slog.Warn("[CSPReport] rejected unparseable body", "bytes", len(body))
			consolemetrics.RecordCSPReport(consolemetrics.CSPReportOutcomeRejectedParse)
			return c.SendStatus(fiber.StatusNoContent)
		}
		for _, entry := range entries {
			if entry.Type == "csp-violation" {
				fields = entry.Body
				break
			}
		}
	} else {
		var report cspReportBody
		if err := json.Unmarshal(body, &report); err != nil {
			slog.Warn("[CSPReport] rejected unparseable body", "bytes", len(body))
			consolemetrics.RecordCSPReport(consolemetrics.CSPReportOutcomeRejectedParse)
			return c.SendStatus(fiber.StatusNoContent)
		}
		fields = report.CSPReport
	}

	directive := fields.ViolatedDirective
	if directive == "" {
		directive = fields.EffectiveDirective
	}
	if directive == "" {
		directive = "unknown"
	}
	slog.Warn("[CSPReport] violation",
		"document_origin", originOf(fields.DocumentURI),
		"directive", directive,
		"blocked_scheme", schemeOf(fields.BlockedURI),
	)
	consolemetrics.RecordCSPReport(consolemetrics.CSPReportOutcomeAccepted)
	return c.SendStatus(fiber.StatusNoContent)
}
