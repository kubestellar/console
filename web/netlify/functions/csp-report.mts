/**
 * Netlify Function: CSP Violation Report Collector
 *
 * Receives Content-Security-Policy violation reports POSTed by browsers to
 * /api/csp-report (the report-uri target in netlify.toml's CSP headers) and
 * logs one structured line per report so violations are visible in Netlify
 * function logs — the monitoring premise of #19852, whose collection half
 * never landed: the endpoint the CSP pointed at returned the SPA shell.
 *
 * POST bodies arrive in two shapes (Content-Type decides):
 *   - application/csp-report  → { "csp-report": { ... } }   (report-uri)
 *   - application/reports+json → [ { "type": "csp-violation", "body": {...} } ]
 *                                                               (Report-To)
 *
 * Bounded by design (issue #25824):
 *   - body capped on bytes actually read (CWE-400, same rule as nps.mts);
 *   - per-IP rate limit (a policy regression makes browsers burst);
 *   - logged fields are only origin, directive, and blocked-URI scheme —
 *     never the full blocked URI or document URI, whose query strings can
 *     carry PII;
 *   - always responds 204: browsers send reports fire-and-forget and ignore
 *     the response, so a non-2xx (or a JSON body) is pure noise.
 *
 * No storage, no external export. Netlify function logs are the sink.
 */

import type { Config } from "@netlify/functions"
import { buildCorsHeaders, handlePreflight } from "./_shared/cors"
import { enforceSimpleRateLimit } from "./_shared/rate-limit"
import { readCappedRequestText, RequestBodyTooLargeError } from "./_shared/read-capped-request"

const RATE_LIMIT_STORE_NAME = "csp-report-rate-limit"
const CSP_REPORT_RATE_LIMIT_MAX_REQUESTS = 60
const CSP_REPORT_RATE_LIMIT_WINDOW_MS = 60_000

/** Maximum report body accepted, enforced on bytes actually read. */
export const MAX_BODY_BYTES = 65_536
const ALLOWED_METHODS = "POST, OPTIONS"

/** Content types the two CSP reporting mechanisms use. */
const CSP_REPORT_CONTENT_TYPE = "application/csp-report"
const REPORT_TO_CONTENT_TYPE = "application/reports+json"

/** FNV-1a 32-bit hash of the bounded log line, so duplicate reports (a
 * violated directive firing per-request) can be counted by log tooling
 * without the line growing long. */
function fnv1a32(text: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, "0")
}

/** Reduce a full URL to its origin — query strings and paths can carry PII. */
function originOf(raw: unknown): string {
  if (typeof raw !== "string" || raw.length === 0) return "unknown"
  try {
    return new URL(raw).origin
  } catch {
    return "unparseable"
  }
}

/** Reduce a blocked URI to its scheme (e.g. "inline", "data", "https"),
 * which is all the diagnostic value a CSP report needs. */
function schemeOf(raw: unknown): string {
  if (typeof raw !== "string" || raw.length === 0) return "unknown"
  if (raw === "'inline'" || raw === "'eval'" || raw === "'self'") {
    return raw.replace(/'/g, "")
  }
  const colon = raw.indexOf(":")
  if (colon > 0 && /^[a-zA-Z][a-zA-Z0-9+.-]*$/.test(raw.slice(0, colon))) {
    return raw.slice(0, colon)
  }
  return "opaque"
}

interface CspReportFields {
  documentURI: unknown
  violatedDirective: unknown
  blockedURI: unknown
}

/** Extract the bounded fields from either report shape. */
function extractFields(body: unknown): CspReportFields {
  if (Array.isArray(body)) {
    // Report-To shape: an array of report objects; first csp-violation wins.
    for (const entry of body) {
      if (
        entry !== null && typeof entry === "object"
        && (entry as { type?: unknown }).type === "csp-violation"
      ) {
        return fieldsFromReport((entry as { body?: unknown }).body)
      }
    }
    return { documentURI: "unknown", violatedDirective: "unknown", blockedURI: "unknown" }
  }
  if (body !== null && typeof body === "object") {
    return fieldsFromReport((body as { "csp-report"?: unknown })["csp-report"] ?? body)
  }
  return { documentURI: "unknown", violatedDirective: "unknown", blockedURI: "unknown" }
}

function fieldsFromReport(report: unknown): CspReportFields {
  if (report === null || typeof report !== "object") {
    return { documentURI: "unknown", violatedDirective: "unknown", blockedURI: "unknown" }
  }
  const r = report as Record<string, unknown>
  return {
    documentURI: r["document-uri"] ?? r.documentURI,
    violatedDirective: r["violated-directive"] ?? r.violatedDirective ?? r["effective-directive"] ?? r.effectiveDirective,
    blockedURI: r["blocked-uri"] ?? r.blockedURI,
  }
}

export default async (req: Request): Promise<Response> => {
  const corsHeaders = buildCorsHeaders(req, {
    methods: ALLOWED_METHODS,
    headers: "Content-Type",
  })

  if (req.method === "OPTIONS") {
    return handlePreflight(req, {
      methods: ALLOWED_METHODS,
      headers: "Content-Type",
    })
  }

  // The report-uri contract is POST-only. GET arriving here is a probe or a
  // mistyped navigation; answering 204 with no body avoids both the SPA
  // catch-all's misleading 200 HTML and a JSON error nobody consumes.
  if (req.method !== "POST") {
    return new Response(null, {
      status: 204,
      headers: { ...corsHeaders, Allow: ALLOWED_METHODS },
    })
  }

  const contentType = (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase()
  if (contentType !== CSP_REPORT_CONTENT_TYPE && contentType !== REPORT_TO_CONTENT_TYPE) {
    // Not a browser report. Still 204 (fire-and-forget contract), but logged
    // so endpoint abuse is visible without a body echo.
    console.warn("[csp-report] rejected content-type", JSON.stringify({ contentType }))
    return new Response(null, { status: 204, headers: corsHeaders })
  }

  const clientIp =
    req.headers.get("x-nf-client-connection-ip")
    || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    || "unknown"

  const rate = await enforceSimpleRateLimit({
    storeName: RATE_LIMIT_STORE_NAME,
    prefix: "csp:",
    subject: clientIp,
    maxRequests: CSP_REPORT_RATE_LIMIT_MAX_REQUESTS,
    windowMs: CSP_REPORT_RATE_LIMIT_WINDOW_MS,
  })
  if (rate.limited) {
    // 204 even here: the browser will not retry on any status, and the rate
    // limit exists to protect the log, not to signal back.
    return new Response(null, { status: 204, headers: corsHeaders })
  }

  let rawText: string
  try {
    rawText = await readCappedRequestText(req, MAX_BODY_BYTES, "CSP report")
  } catch (err) {
    if (err instanceof RequestBodyTooLargeError) {
      console.warn("[csp-report] rejected oversized body", JSON.stringify({ maxBytes: MAX_BODY_BYTES }))
      return new Response(null, { status: 204, headers: corsHeaders })
    }
    throw err
  }

  let fields: CspReportFields
  try {
    fields = extractFields(JSON.parse(rawText))
  } catch {
    console.warn("[csp-report] rejected unparseable body", JSON.stringify({ bytes: rawText.length }))
    return new Response(null, { status: 204, headers: corsHeaders })
  }

  const line = JSON.stringify({
    documentOrigin: originOf(fields.documentURI),
    directive: typeof fields.violatedDirective === "string" ? fields.violatedDirective : "unknown",
    blockedScheme: schemeOf(fields.blockedURI),
  })
  console.warn(`[csp-report] ${fnv1a32(line)} ${line}`)

  return new Response(null, { status: 204, headers: corsHeaders })
}

export const config: Config = {
  path: "/api/csp-report",
}
