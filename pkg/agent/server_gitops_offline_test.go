package agent

import (
	"context"
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// TestGitopsHandlers_Offline drives the real handleDetectDrift and
// handleGitopsSync handlers end to end with fake `git` and `kubectl`
// shell scripts on a temp PATH (#25743). This is the technique
// TestServer_HandleVClusterCheck established (#22615): the handlers
// resolve their subprocesses through PATH, so a fake binary drives the
// full request path (clone, kubectl argv construction, exit-code
// interpretation) without a live cluster or network. The DNS check is
// stubbed through the existing gitopsLookupIPAddr seam.
//
// These arms complement the genuine live-cluster arms in
// TestGitopsHandlers, which stay gated behind KC_INTEGRATION_TESTS.
func TestGitopsHandlers_Offline(t *testing.T) {
	// The fake git "clones" by writing a manifest into the target
	// directory (the last argv element) and exiting 0.
	shimDir := t.TempDir()
	writeShim(t, shimDir, "git", `#!/bin/sh
# git clone --depth 1 [-b branch] -- <url> <tmpdir>
for target in "$@"; do :; done
mkdir -p "$target"
printf 'apiVersion: v1\nkind: ConfigMap\n' > "$target/cm.yaml"
exit 0
`)
	// The fake kubectl records its argv and plays a scripted outcome.
	kubectlArgsFile := filepath.Join(shimDir, "kubectl-args")
	writeShim(t, shimDir, "kubectl", "#!/bin/sh\n"+
		"printf '%s\\n' \"$@\" > \"$KUBECTL_ARGS_FILE\"\n"+
		"if [ \"$KUBECTL_EXIT\" = \"1\" ]; then\n"+
		"  printf 'kind: ConfigMap\\nname: my-cm\\n- image: old\\n+ image: new\\n'\n"+
		"  exit 1\n"+
		"fi\n"+
		"if [ \"$KUBECTL_EXIT\" = \"2\" ]; then\n"+
		"  printf 'error: something broke\\n' >&2\n"+
		"  exit 2\n"+
		"fi\n"+
		"printf 'pod/myapp created\\ndeployment.apps/myapp configured\\n'\n"+
		"exit 0\n")

	origPath := os.Getenv("PATH")
	t.Setenv("PATH", shimDir+string(os.PathListSeparator)+origPath)
	t.Setenv("KUBECTL_ARGS_FILE", kubectlArgsFile)

	originalLookup := gitopsLookupIPAddr
	defer func() { gitopsLookupIPAddr = originalLookup }()
	gitopsLookupIPAddr = func(_ context.Context, _ string) ([]net.IPAddr, error) {
		return []net.IPAddr{{IP: net.ParseIP("8.8.8.8")}}, nil
	}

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
		switch path {
		case "/gitops/detect-drift":
			server.handleDetectDrift(w, req)
		case "/gitops/sync":
			server.handleGitopsSync(w, req)
		}
		return w
	}

	t.Run("detect-drift reports drift on kubectl exit 1", func(t *testing.T) {
		t.Setenv("KUBECTL_EXIT", "1")
		w := postJSON(t, "/gitops/detect-drift",
			`{"repoUrl":"https://example.invalid/org/repo","path":"manifests","namespace":"apps","cluster":"ctx-1"}`)
		if w.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d. Body: %s", w.Code, w.Body.String())
		}
		var resp agentDetectDriftResponse
		if err := json.NewDecoder(w.Body).Decode(&resp); err != nil {
			t.Fatalf("failed to decode response: %v", err)
		}
		if !resp.Drifted {
			t.Error("expected drifted=true for kubectl diff exit 1")
		}
		if resp.Source != "kubectl" {
			t.Errorf("expected source=kubectl, got %q", resp.Source)
		}
		if len(resp.Resources) == 0 {
			t.Error("expected parsed drifted resources from diff output")
		} else {
			r := resp.Resources[0]
			if r.Kind != "ConfigMap" || r.Name != "my-cm" {
				t.Errorf("unexpected parsed resource: %+v", r)
			}
			if r.Namespace != "apps" {
				t.Errorf("expected namespace=apps, got %q", r.Namespace)
			}
		}
		assertKubectlArgs(t, kubectlArgsFile, map[string]string{
			"-n": "apps", "--context": "ctx-1",
		}, "--")
	})

	t.Run("detect-drift returns 500 on kubectl hard failure", func(t *testing.T) {
		t.Setenv("KUBECTL_EXIT", "2")
		w := postJSON(t, "/gitops/detect-drift",
			`{"repoUrl":"https://example.invalid/org/repo","path":"manifests"}`)
		if w.Code != http.StatusInternalServerError {
			t.Fatalf("expected 500, got %d. Body: %s", w.Code, w.Body.String())
		}
	})

	t.Run("sync applies and parses output", func(t *testing.T) {
		t.Setenv("KUBECTL_EXIT", "0")
		w := postJSON(t, "/gitops/sync",
			`{"repoUrl":"https://example.invalid/org/repo","path":"manifests","namespace":"apps","dryRun":true}`)
		if w.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d. Body: %s", w.Code, w.Body.String())
		}
		var resp agentSyncResponse
		if err := json.NewDecoder(w.Body).Decode(&resp); err != nil {
			t.Fatalf("failed to decode response: %v", err)
		}
		if !resp.Success {
			t.Errorf("expected success=true, got false. Message: %s", resp.Message)
		}
		if len(resp.Applied) != 2 {
			t.Errorf("expected 2 applied resources, got %d: %v", len(resp.Applied), resp.Applied)
		}
		assertKubectlArgs(t, kubectlArgsFile, map[string]string{
			"-n": "apps",
		}, "--", "--dry-run=client")
	})

	t.Run("sync returns 200 success=false on kubectl failure", func(t *testing.T) {
		// Backend parity contract: apply failures surface as 200 with
		// Success=false and the stderr in Errors, not as a 5xx.
		t.Setenv("KUBECTL_EXIT", "2")
		w := postJSON(t, "/gitops/sync",
			`{"repoUrl":"https://example.invalid/org/repo","path":"manifests"}`)
		if w.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d. Body: %s", w.Code, w.Body.String())
		}
		var resp agentSyncResponse
		if err := json.NewDecoder(w.Body).Decode(&resp); err != nil {
			t.Fatalf("failed to decode response: %v", err)
		}
		if resp.Success {
			t.Error("expected success=false for failed kubectl apply")
		}
		if len(resp.Errors) == 0 {
			t.Error("expected at least one error entry")
		}
	})
}

// TestGitopsHandlers_OfflineCloneFailure covers the clone-failure arm
// without touching gitopsLookupIPAddr: a URL whose host resolves (via
// the stub) to a blocked IP fails inside gitopsCloneRepo before any
// subprocess runs, exercising the handler's 500 clone-error branch.
func TestGitopsHandlers_OfflineCloneFailure(t *testing.T) {
	originalLookup := gitopsLookupIPAddr
	defer func() { gitopsLookupIPAddr = originalLookup }()
	gitopsLookupIPAddr = func(_ context.Context, _ string) ([]net.IPAddr, error) {
		return []net.IPAddr{{IP: net.ParseIP("127.0.0.1")}}, nil
	}

	server := &Server{
		allowedOrigins: []string{"*"},
		agentToken:     "test-token",
	}

	for _, tc := range []struct {
		name string
		path string
	}{
		{"detect-drift", "/gitops/detect-drift"},
		{"sync", "/gitops/sync"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodPost, tc.path,
				strings.NewReader(`{"repoUrl":"https://example.invalid/org/repo","path":"manifests"}`))
			req.Host = "localhost"
			req.Header.Set("Authorization", "Bearer test-token")
			w := httptest.NewRecorder()
			if tc.path == "/gitops/detect-drift" {
				server.handleDetectDrift(w, req)
			} else {
				server.handleGitopsSync(w, req)
			}
			if w.Code != http.StatusInternalServerError {
				t.Fatalf("expected 500 for clone failure, got %d. Body: %s", w.Code, w.Body.String())
			}
		})
	}
}

// TestGitopsHandlers_SecurityBoundary covers the pre-subprocess request
// validation of both handlers: every arm returns before any exec, so no
// PATH shim is needed (pattern: TestHandleHelmUpgrade_SecurityBoundary).
func TestGitopsHandlers_SecurityBoundary(t *testing.T) {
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
		{name: "OPTIONS preflight", path: "/gitops/detect-drift", method: http.MethodOptions, token: "", body: "", expectedCode: http.StatusNoContent},
		{name: "OPTIONS preflight sync", path: "/gitops/sync", method: http.MethodOptions, token: "", body: "", expectedCode: http.StatusNoContent},
		{name: "missing token", path: "/gitops/detect-drift", method: http.MethodPost, token: "", body: `{"repoUrl":"https://example.invalid/r"}`, expectedCode: http.StatusUnauthorized},
		{name: "wrong token", path: "/gitops/sync", method: http.MethodPost, token: "Bearer wrong", body: `{"repoUrl":"https://example.invalid/r"}`, expectedCode: http.StatusUnauthorized},
		{name: "GET not allowed", path: "/gitops/detect-drift", method: http.MethodGet, token: "Bearer secret123", body: "", expectedCode: http.StatusMethodNotAllowed},
		{name: "GET not allowed sync", path: "/gitops/sync", method: http.MethodGet, token: "Bearer secret123", body: "", expectedCode: http.StatusMethodNotAllowed},
		{name: "invalid JSON", path: "/gitops/detect-drift", method: http.MethodPost, token: "Bearer secret123", body: `{bad-json`, expectedCode: http.StatusBadRequest},
		{name: "missing repoUrl", path: "/gitops/sync", method: http.MethodPost, token: "Bearer secret123", body: `{"path":"manifests"}`, expectedCode: http.StatusBadRequest},
		{name: "invalid cluster name", path: "/gitops/detect-drift", method: http.MethodPost, token: "Bearer secret123", body: `{"repoUrl":"https://example.invalid/r","cluster":"-ctx;rm"}`, expectedCode: http.StatusBadRequest},
		{name: "invalid namespace", path: "/gitops/sync", method: http.MethodPost, token: "Bearer secret123", body: `{"repoUrl":"https://example.invalid/r","namespace":"ns&echo"}`, expectedCode: http.StatusBadRequest},
		{name: "path traversal", path: "/gitops/detect-drift", method: http.MethodPost, token: "Bearer secret123", body: `{"repoUrl":"https://example.invalid/r","path":"../../etc"}`, expectedCode: http.StatusBadRequest},
		{name: "flag injection in path", path: "/gitops/sync", method: http.MethodPost, token: "Bearer secret123", body: `{"repoUrl":"https://example.invalid/r","path":"--kubeconfig=/etc/passwd"}`, expectedCode: http.StatusBadRequest},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req := httptest.NewRequest(tt.method, tt.path, strings.NewReader(tt.body))
			req.Host = "localhost"
			if tt.token != "" {
				req.Header.Set("Authorization", tt.token)
			}
			w := httptest.NewRecorder()
			if tt.path == "/gitops/detect-drift" {
				server.handleDetectDrift(w, req)
			} else {
				server.handleGitopsSync(w, req)
			}
			if w.Code != tt.expectedCode {
				t.Errorf("expected status %d, got %d", tt.expectedCode, w.Code)
			}
		})
	}
}

// writeShim writes an executable shell script named name into dir.
func writeShim(t *testing.T, dir, name, script string) {
	t.Helper()
	path := filepath.Join(dir, name)
	if err := os.WriteFile(path, []byte(script), 0o755); err != nil {
		t.Fatalf("failed to write shim %s: %v", name, err)
	}
}

// assertKubectlArgs reads the argv the fake kubectl recorded and checks
// the flag-injection contract: the "--" separator appears before the
// manifest path (argv positions 0-3 are subcommand, file flag, --, path),
// so a user-controlled path can never be parsed as a kubectl flag (the
// invariant .github/gosec-g204-sites.txt pins at server_gitops.go:165
// and :293), and every expected flag/value pair is present anywhere in
// the argv - server_gitops.go appends -n/--context/--dry-run AFTER the
// separator by design, so they are not "before --".
func assertKubectlArgs(t *testing.T, argsFile string, wantFlags map[string]string, wantLiterals ...string) {
	t.Helper()
	raw, err := os.ReadFile(argsFile)
	if err != nil {
		t.Fatalf("fake kubectl did not record argv: %v", err)
	}
	args := strings.Fields(strings.TrimSpace(string(raw)))

	separatorIdx := -1
	for i, a := range args {
		if a == "--" {
			separatorIdx = i
			break
		}
	}
	if separatorIdx == -1 {
		t.Fatalf("kubectl argv missing -- separator: %v", args)
	}
	if separatorIdx != 2 {
		t.Fatalf("expected -- at argv index 2 (subcommand, file flag, separator, manifest path), got index %d: %v", separatorIdx, args)
	}
	if len(args) < separatorIdx+2 || !strings.HasPrefix(args[separatorIdx+1], "/") {
		t.Errorf("expected the manifest path right after --, got: %v", args)
	}
	for flag, want := range wantFlags {
		found := false
		for i := 0; i+1 < len(args); i++ {
			if args[i] == flag && args[i+1] == want {
				found = true
				break
			}
		}
		if !found {
			t.Errorf("kubectl argv missing %s %s: %v", flag, want, args)
		}
	}
	for _, lit := range wantLiterals {
		found := false
		for _, a := range args {
			if a == lit {
				found = true
				break
			}
		}
		if !found {
			t.Errorf("kubectl argv missing literal %q: %v", lit, args)
		}
	}
}
