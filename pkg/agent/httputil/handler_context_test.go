package httputil

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

// fakeContext is a HandlerContext that records the calls RequireJSON must
// make, so the tests pin the prologue sequence (CORS → Content-Type →
// OPTIONS-204 → token-401) without a Server.
type fakeContext struct {
	corsCalled   bool
	corsMethods  []string
	tokenValid   bool
	tokenChecked bool
}

func (f *fakeContext) SetCORSHeaders(w http.ResponseWriter, r *http.Request, methods ...string) {
	f.corsCalled = true
	f.corsMethods = methods
}

func (f *fakeContext) ValidateToken(r *http.Request) bool {
	f.tokenChecked = true
	return f.tokenValid
}

func TestRequireJSON_AuthorizedGET(t *testing.T) {
	ctx := &fakeContext{tokenValid: true}
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/x", nil)

	if !RequireJSON(ctx, rec, req) {
		t.Fatal("expected RequireJSON to return true for an authorized non-OPTIONS request")
	}
	if !ctx.corsCalled {
		t.Error("CORS headers were not set")
	}
	if !ctx.tokenChecked {
		t.Error("token was not checked")
	}
	if got := rec.Header().Get("Content-Type"); got != "application/json" {
		t.Errorf("expected Content-Type application/json, got %q", got)
	}
	if rec.Code != http.StatusOK {
		t.Errorf("expected no status written (200 default), got %d", rec.Code)
	}
}

func TestRequireJSON_OptionsShortCircuit(t *testing.T) {
	ctx := &fakeContext{tokenValid: true}
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodOptions, "/x", nil)

	if RequireJSON(ctx, rec, req) {
		t.Fatal("expected RequireJSON to return false for a preflight OPTIONS request")
	}
	if rec.Code != http.StatusNoContent {
		t.Errorf("expected 204 for preflight, got %d", rec.Code)
	}
	if ctx.tokenChecked {
		t.Error("token must not be checked for a preflight OPTIONS request (the browser sends no Authorization header)")
	}
}

func TestRequireJSON_Unauthorized(t *testing.T) {
	ctx := &fakeContext{tokenValid: false}
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/x", nil)

	if RequireJSON(ctx, rec, req) {
		t.Fatal("expected RequireJSON to return false for an unauthorized request")
	}
	if rec.Code != http.StatusUnauthorized {
		t.Errorf("expected 401, got %d", rec.Code)
	}
	if rec.Body.String() != "Unauthorized\n" {
		t.Errorf("expected body \"Unauthorized\\n\", got %q", rec.Body.String())
	}
}

func TestRequireJSON_ForwardsMethods(t *testing.T) {
	ctx := &fakeContext{tokenValid: true}
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/x", nil)

	RequireJSON(ctx, rec, req, http.MethodPost, http.MethodOptions)

	if len(ctx.corsMethods) != 2 || ctx.corsMethods[0] != http.MethodPost || ctx.corsMethods[1] != http.MethodOptions {
		t.Errorf("expected methods [POST OPTIONS] forwarded to SetCORSHeaders, got %v", ctx.corsMethods)
	}
}
