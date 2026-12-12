package agent

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// TestHelmRollbackUninstall_Offline drives the real handleHelmRollback
// and handleHelmUninstall handlers through a fake `helm` script on a
// temp PATH (#25743). The handlers resolve `helm` through PATH, so a
// fake binary covers the success and failure arms of both handlers
// without a live cluster, replacing the only tests that previously
// reached them (gated behind KC_INTEGRATION_TESTS, which CI never sets).
func TestHelmRollbackUninstall_Offline(t *testing.T) {
	shimDir := t.TempDir()
	helmArgsFile := filepath.Join(shimDir, "helm-args")
	writeShim(t, shimDir, "helm", "#!/bin/sh\n"+
		"printf '%s\\n' \"$@\" > \"$HELM_ARGS_FILE\"\n"+
		"if [ \"$HELM_EXIT\" = \"1\" ]; then\n"+
		"  printf 'Error: release not found\\n' >&2\n"+
		"  exit 1\n"+
		"fi\n"+
		"printf 'Rollback was a success\\n'\n"+
		"exit 0\n")

	origPath := os.Getenv("PATH")
	t.Setenv("PATH", shimDir+string(os.PathListSeparator)+origPath)
	t.Setenv("HELM_ARGS_FILE", helmArgsFile)

	server := &Server{
		allowedOrigins: []string{"*"},
		agentToken:     "test-token",
	}

	postJSON := func(t *testing.T, path, body string) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(http.MethodPost, path, strings.NewReader(body))
		req.Host = "localhost"
		req.Header.Set("Authorization", "Bearer test-token")
		w := httptest.NewRecorder()
		if path == "/helm/rollback" {
			server.handleHelmRollback(w, req)
		} else {
			server.handleHelmUninstall(w, req)
		}
		return w
	}

	t.Run("rollback success", func(t *testing.T) {
		t.Setenv("HELM_EXIT", "0")
		w := postJSON(t, "/helm/rollback",
			`{"release":"my-rel","namespace":"my-ns","cluster":"ctx-1","revision":3}`)
		if w.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d. Body: %s", w.Code, w.Body.String())
		}
		var resp map[string]any
		if err := json.NewDecoder(w.Body).Decode(&resp); err != nil {
			t.Fatalf("failed to decode response: %v", err)
		}
		if resp["success"] != true {
			t.Errorf("expected success=true, got %v", resp["success"])
		}
		assertHelmArgs(t, helmArgsFile, []string{"rollback", "my-rel", "3", "-n", "my-ns", "--kube-context", "ctx-1"})
	})

	t.Run("rollback failure returns 500", func(t *testing.T) {
		t.Setenv("HELM_EXIT", "1")
		w := postJSON(t, "/helm/rollback",
			`{"release":"my-rel","namespace":"my-ns","revision":3}`)
		if w.Code != http.StatusInternalServerError {
			t.Fatalf("expected 500, got %d. Body: %s", w.Code, w.Body.String())
		}
	})

	t.Run("uninstall success", func(t *testing.T) {
		t.Setenv("HELM_EXIT", "0")
		w := postJSON(t, "/helm/uninstall",
			`{"release":"my-rel","namespace":"my-ns"}`)
		if w.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d. Body: %s", w.Code, w.Body.String())
		}
		var resp map[string]any
		if err := json.NewDecoder(w.Body).Decode(&resp); err != nil {
			t.Fatalf("failed to decode response: %v", err)
		}
		if resp["success"] != true {
			t.Errorf("expected success=true, got %v", resp["success"])
		}
		assertHelmArgs(t, helmArgsFile, []string{"uninstall", "my-rel", "-n", "my-ns"})
	})

	t.Run("uninstall failure returns 500", func(t *testing.T) {
		t.Setenv("HELM_EXIT", "1")
		w := postJSON(t, "/helm/uninstall",
			`{"release":"my-rel","namespace":"my-ns"}`)
		if w.Code != http.StatusInternalServerError {
			t.Fatalf("expected 500, got %d. Body: %s", w.Code, w.Body.String())
		}
	})
}

// TestHelmRollbackUninstall_SecurityBoundary covers the pre-subprocess
// validation of both handlers; every arm returns before any exec.
// Mirrors TestHandleHelmUpgrade_SecurityBoundary.
func TestHelmRollbackUninstall_SecurityBoundary(t *testing.T) {
	server := &Server{
		agentToken:     "secret123",
		allowedOrigins: []string{"*"},
	}

	tests := []struct {
		name         string
		path         string
		method       string
		token        string
		body         string
		expectedCode int
	}{
		{name: "rollback OPTIONS preflight", path: "/helm/rollback", method: http.MethodOptions, token: "", body: "", expectedCode: http.StatusNoContent},
		{name: "uninstall OPTIONS preflight", path: "/helm/uninstall", method: http.MethodOptions, token: "", body: "", expectedCode: http.StatusNoContent},
		{name: "rollback missing token", path: "/helm/rollback", method: http.MethodPost, token: "", body: `{"release":"r","namespace":"n","revision":1}`, expectedCode: http.StatusUnauthorized},
		{name: "uninstall wrong token", path: "/helm/uninstall", method: http.MethodPost, token: "Bearer wrong", body: `{"release":"r","namespace":"n"}`, expectedCode: http.StatusUnauthorized},
		{name: "rollback GET not allowed", path: "/helm/rollback", method: http.MethodGet, token: "Bearer secret123", body: "", expectedCode: http.StatusMethodNotAllowed},
		{name: "uninstall GET not allowed", path: "/helm/uninstall", method: http.MethodGet, token: "Bearer secret123", body: "", expectedCode: http.StatusMethodNotAllowed},
		{name: "rollback invalid JSON", path: "/helm/rollback", method: http.MethodPost, token: "Bearer secret123", body: `{bad-json`, expectedCode: http.StatusBadRequest},
		{name: "uninstall invalid JSON", path: "/helm/uninstall", method: http.MethodPost, token: "Bearer secret123", body: `{bad-json`, expectedCode: http.StatusBadRequest},
		{name: "rollback missing release", path: "/helm/rollback", method: http.MethodPost, token: "Bearer secret123", body: `{"namespace":"n","revision":1}`, expectedCode: http.StatusBadRequest},
		{name: "uninstall missing namespace", path: "/helm/uninstall", method: http.MethodPost, token: "Bearer secret123", body: `{"release":"r"}`, expectedCode: http.StatusBadRequest},
		{name: "rollback zero revision", path: "/helm/rollback", method: http.MethodPost, token: "Bearer secret123", body: `{"release":"r","namespace":"n","revision":0}`, expectedCode: http.StatusBadRequest},
		{name: "rollback injection in release", path: "/helm/rollback", method: http.MethodPost, token: "Bearer secret123", body: `{"release":"r;rm -rf /","namespace":"n","revision":1}`, expectedCode: http.StatusBadRequest},
		{name: "uninstall injection in namespace", path: "/helm/uninstall", method: http.MethodPost, token: "Bearer secret123", body: `{"release":"r","namespace":"n&echo pwned"}`, expectedCode: http.StatusBadRequest},
		{name: "uninstall flag in cluster", path: "/helm/uninstall", method: http.MethodPost, token: "Bearer secret123", body: `{"release":"r","namespace":"n","cluster":"--kubeconfig=/etc/passwd"}`, expectedCode: http.StatusBadRequest},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req := httptest.NewRequest(tt.method, tt.path, strings.NewReader(tt.body))
			req.Host = "localhost"
			if tt.token != "" {
				req.Header.Set("Authorization", tt.token)
			}
			w := httptest.NewRecorder()
			if tt.path == "/helm/rollback" {
				server.handleHelmRollback(w, req)
			} else {
				server.handleHelmUninstall(w, req)
			}
			if w.Code != tt.expectedCode {
				t.Errorf("expected status %d, got %d", tt.expectedCode, w.Code)
			}
		})
	}
}

// assertHelmArgs reads the argv the fake helm recorded and asserts the
// expected prefix, pinning the subprocess contract (subcommand, release,
// revision, namespace and context flags) that the G204 ledger entries at
// server_helm.go:222 and :295 document.
func assertHelmArgs(t *testing.T, argsFile string, wantPrefix []string) {
	t.Helper()
	raw, err := os.ReadFile(argsFile)
	if err != nil {
		t.Fatalf("fake helm did not record argv: %v", err)
	}
	args := strings.Fields(strings.TrimSpace(string(raw)))
	if len(args) < len(wantPrefix) {
		t.Fatalf("helm argv shorter than expected prefix: %v", args)
	}
	for i, want := range wantPrefix {
		if args[i] != want {
			t.Errorf("helm argv[%d] = %q, want %q (full argv: %v)", i, args[i], want, args)
		}
	}
}
