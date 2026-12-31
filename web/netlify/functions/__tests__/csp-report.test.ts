// @vitest-environment node
/**
 * @vitest-environment node
 *
 * Unit tests for csp-report.mts (issue #25824): the CSP violation-report
 * collector that the report-uri directive in netlify.toml points at.
 *
 * The report-uri contract these tests pin:
 *   - browsers POST fire-and-forget and ignore the response, so EVERY
 *     outcome answers 204 with no body — an error response would only
 *     double the browser's own reporting noise;
 *   - logged fields are bounded (document ORIGIN, directive, blocked-URI
 *     SCHEME) — the full blocked/document URIs can carry query-string PII
 *     and must never appear in a log line;
 *   - the body cap is enforced on bytes actually read (CWE-400), and a
 *     rate-limited or malformed report is discarded silently, never echoed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  TEST_CORS_ORIGIN,
  makeNetlifyRequest,
} from "./netlify-handler-helpers";
import handler, { MAX_BODY_BYTES } from "../csp-report.mts";

const HTTP_STATUS_NO_CONTENT = 204;

// Hoisted mocks: Netlify Blobs power the rate limiter, same shape as nps.test.ts.
const { mockEnforceSimpleRateLimit } = vi.hoisted(() => ({
  mockEnforceSimpleRateLimit: vi.fn(),
}));

vi.mock("../_shared/rate-limit", () => ({
  enforceSimpleRateLimit: mockEnforceSimpleRateLimit,
}));

// Silence the console the handler writes to, but keep each call recorded so
// the bounded-fields assertions can inspect the emitted line. Created fresh
// per test (a module-scope spy loses its implementation to vi.clearAllMocks).
let mockWarn: ReturnType<typeof vi.spyOn>;

function reportRequest(
  body: string,
  contentType = "application/csp-report",
  method = "POST",
): Request {
  return new Request("https://example.test/api/csp-report", {
    method,
    headers: {
      Origin: TEST_CORS_ORIGIN,
      "Content-Type": contentType,
    },
    body,
  });
}

/**
 * The handler logs one console.warn argument shaped
 * "[csp-report] <8-hex-hash> <json>"; return the <json> part.
 */
function violationLineJSON(mockWarn: { mock: { calls: unknown[][] } }): string {
  const arg = mockWarn.mock.calls[0][0] as string;
  return arg.slice(arg.indexOf("{"));
}

function legacyReport(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    "csp-report": {
      "document-uri": "https://console.kubestellar.io/deployments",
      "violated-directive": "script-src",
      "blocked-uri": "https://evil.example.com/x.js",
      ...overrides,
    },
  });
}

describe("csp-report", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEnforceSimpleRateLimit.mockResolvedValue({
      limited: false,
      retryAfterSeconds: 0,
    });
    mockWarn = vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    mockWarn.mockRestore();
  });

  describe("the fire-and-forget response contract", () => {
    it("answers 204 with an empty body for a valid legacy report", async () => {
      const res = await handler(reportRequest(legacyReport()));
      expect(res.status).toBe(HTTP_STATUS_NO_CONTENT);
      expect(await res.text()).toBe("");
    });

    it("answers 204 for a valid Report-To array body", async () => {
      const body = JSON.stringify([
        {
          type: "csp-violation",
          body: {
            "document-uri": "https://console.kubestellar.io/",
            "effective-directive": "style-src-elem",
            "blocked-uri": "inline",
          },
        },
      ]);
      const res = await handler(
        reportRequest(body, "application/reports+json"),
      );
      expect(res.status).toBe(HTTP_STATUS_NO_CONTENT);
      expect(mockWarn).toHaveBeenCalledTimes(1);
      const fields = JSON.parse(violationLineJSON(mockWarn));
      expect(fields.documentOrigin).toBe("https://console.kubestellar.io");
      expect(fields.directive).toBe("style-src-elem");
      expect(fields.blockedScheme).toBe("opaque");
    });

    it("answers 204 for GET (no SPA catch-all HTML, no JSON error)", async () => {
      const res = await handler(makeNetlifyRequest("/api/csp-report"));
      expect(res.status).toBe(HTTP_STATUS_NO_CONTENT);
      expect(await res.text()).toBe("");
    });

    it("answers 204 (never 405) for a non-report content type", async () => {
      const res = await handler(
        reportRequest(JSON.stringify({ not: "a report" }), "application/json"),
      );
      expect(res.status).toBe(HTTP_STATUS_NO_CONTENT);
    });

    it("answers 204 when the rate limit trips", async () => {
      mockEnforceSimpleRateLimit.mockResolvedValue({
        limited: true,
        retryAfterSeconds: 60,
      });
      const res = await handler(reportRequest(legacyReport()));
      expect(res.status).toBe(HTTP_STATUS_NO_CONTENT);
      expect(mockWarn).not.toHaveBeenCalled();
    });
  });

  describe("bounded-field logging (PII never reaches the log)", () => {
    it("logs the document ORIGIN, directive and blocked SCHEME only", async () => {
      await handler(reportRequest(legacyReport()));
      expect(mockWarn).toHaveBeenCalledTimes(1);
      const fields = JSON.parse(violationLineJSON(mockWarn));
      expect(fields.documentOrigin).toBe("https://console.kubestellar.io");
      expect(fields.directive).toBe("script-src");
      expect(fields.blockedScheme).toBe("https");
    });

    it("strips the query string and path from a PII-carrying document URI", async () => {
      await handler(
        reportRequest(
          legacyReport({
            "document-uri":
              "https://console.kubestellar.io/pods?token=SECRET&user=bob",
          }),
        ),
      );
      const line = violationLineJSON(mockWarn);
      expect(line).not.toContain("SECRET");
      expect(line).not.toContain("bob");
      expect(JSON.parse(line).documentOrigin).toBe(
        "https://console.kubestellar.io",
      );
    });

    it("strips the blocked URI down to its scheme", async () => {
      await handler(
        reportRequest(
          legacyReport({ "blocked-uri": "data:text/html;base64,PHNjcmlwdD4=" }),
        ),
      );
      const line = violationLineJSON(mockWarn);
      expect(line).not.toContain("base64");
      expect(JSON.parse(line).blockedScheme).toBe("data");
    });

    it("classifies CSP keyword blocked URIs without quotes", async () => {
      await handler(reportRequest(legacyReport({ "blocked-uri": "'inline'" })));
      const line = violationLineJSON(mockWarn);
      expect(JSON.parse(line).blockedScheme).toBe("inline");
    });

    it("falls back to effective-directive when violated-directive is absent", async () => {
      const body = JSON.stringify({
        "csp-report": {
          "document-uri": "https://console.kubestellar.io/",
          "effective-directive": "connect-src",
          "blocked-uri": "https://evil.example.com",
        },
      });
      await handler(reportRequest(body));
      const line = violationLineJSON(mockWarn);
      expect(JSON.parse(line).directive).toBe("connect-src");
    });
  });

  describe("rejection arms stay silent and 204", () => {
    it("caps the body on bytes actually read", async () => {
      const huge = "a".repeat(MAX_BODY_BYTES + 1);
      const res = await handler(reportRequest(huge));
      expect(res.status).toBe(HTTP_STATUS_NO_CONTENT);
      const logged = mockWarn.mock.calls[0][1] as string;
      expect(JSON.parse(logged).maxBytes).toBe(MAX_BODY_BYTES);
    });

    it("discards an unparseable body without echoing it", async () => {
      const res = await handler(reportRequest("this is not json"));
      expect(res.status).toBe(HTTP_STATUS_NO_CONTENT);
      const logged = mockWarn.mock.calls[0][1] as string;
      expect(logged).not.toContain("this is not json");
      expect(JSON.parse(logged).bytes).toBe("this is not json".length);
    });

    it("answers 204 for an empty body", async () => {
      const res = await handler(reportRequest(""));
      expect(res.status).toBe(HTTP_STATUS_NO_CONTENT);
      expect(JSON.parse(mockWarn.mock.calls[0][1] as string).bytes).toBe(0);
    });
  });

  describe("rate limiting", () => {
    it("applies a per-IP rate limit before reading the body", async () => {
      await handler(reportRequest(legacyReport()));
      expect(mockEnforceSimpleRateLimit).toHaveBeenCalledTimes(1);
      const opts = mockEnforceSimpleRateLimit.mock.calls[0][0] as Record<
        string,
        unknown
      >;
      expect(opts.prefix).toBe("csp:");
      expect(opts.maxRequests).toBe(60);
      expect(opts.windowMs).toBe(60_000);
    });
  });

  describe("CORS", () => {
    it("handles OPTIONS preflight for allowed origins", async () => {
      const res = await handler(
        makeNetlifyRequest("/api/csp-report", { method: "OPTIONS" }),
      );
      expect(res.status).toBe(204);
      expect(res.headers.get("access-control-allow-origin")).toBe(
        TEST_CORS_ORIGIN,
      );
    });
  });
});
