package httputil

import "net/http"

// HandlerContext abstracts the minimal Server interface required by extracted
// handler files. This interface decouples handler groups from the full Server
// struct, enabling incremental extraction and testing without circular imports
// or tight coupling to the monolithic server implementation (#18334).
//
// Implementing types must provide:
//   - SetCORSHeaders: CORS header injection for cross-origin requests
//   - ValidateToken: authorization check for protected endpoints
//
// JSON serialization is handled by standalone WriteJSON/WriteJSONError
// functions in this package.
type HandlerContext interface {
	// SetCORSHeaders sets common CORS headers for HTTP endpoints. An optional
	// list of HTTP methods may be supplied to override the default
	// Access-Control-Allow-Methods value — required for POST/PUT/DELETE
	// endpoints so browser preflight requests succeed.
	SetCORSHeaders(w http.ResponseWriter, r *http.Request, methods ...string)

	// ValidateToken validates the bearer token from the Authorization header
	// against the server's configured agent token. Returns true if the request
	// is authorized (or if no token is configured), false otherwise.
	ValidateToken(r *http.Request) bool
}

// RequireJSON performs the prologue every JSON HTTP handler on the agent
// server repeats: CORS headers, the Content-Type header, the OPTIONS
// preflight short-circuit (204), and the bearer-token check (401). It
// returns true when the handler may proceed to its method-specific logic;
// it returns false after writing the response itself (the preflight answer
// or the 401), in which case the caller must return immediately.
//
// Use it as the first statement of a handler:
//
//	if !httputil.RequireJSON(s, w, r) {
//		return
//	}
//
// The methods variadic is forwarded to SetCORSHeaders so the #8201 audit
// rule (every handler serving a non-GET method MUST pass an explicit
// method list, e.g. http.MethodPost, http.MethodOptions) cannot be
// forgotten per-handler: pass it here exactly as it was passed to
// SetCORSHeaders. Handlers that serve only GET may omit it and keep the
// default advertised methods.
//
// This helper is the single implementation of the CORS → OPTIONS-204 →
// token-401 → Content-Type sequence that previously had to be hand-copied
// into every handler file (33 copies across 18 files at its peak, the
// clone growth that reddened the Go jscpd ratchet's headroom — issue
// #25888); migrating handlers to it removes 2–3 clone pairs per file.
func RequireJSON(ctx HandlerContext, w http.ResponseWriter, r *http.Request, methods ...string) bool {
	ctx.SetCORSHeaders(w, r, methods...)
	w.Header().Set("Content-Type", "application/json")

	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return false
	}

	if !ctx.ValidateToken(r) {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return false
	}

	return true
}
