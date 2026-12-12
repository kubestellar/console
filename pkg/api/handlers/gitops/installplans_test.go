package gitops

import (
	"encoding/json"
	"net/http"
	"net/url"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGitOpsOperatorFramework_ListInstallPlansAndCatalogSources(t *testing.T) {
	// Mock kubectl: install plans and catalog sources answer their own
	// jsonpath queries with tab-separated rows.
	script := `#!/bin/sh
found_ip=0
found_cs=0
for arg in "$@"; do
    if [ "$arg" = "installplans.operators.coreos.com" ]; then
        found_ip=1
    fi
    if [ "$arg" = "catalogsources.operators.coreos.com" ]; then
        found_cs=1
    fi
done

if [ "$found_ip" -eq 1 ]; then
    printf "install-abc\toperators\tcommunity-operators\tComplete\n"
    printf "install-def\toperators\tcommunity-operators\tRequiresApproval\n"
fi

if [ "$found_cs" -eq 1 ]; then
    printf "operatorhubio-catalog\tolm\tquay.io/operatorhubio/catalog:latest\tREADY\n"
fi
`
	writeFakeKubectl(t, script)

	env := setupTestEnv(t)
	handler := NewGitOpsHandlers(nil, env.K8sClient, env.Store)

	env.App.Get("/api/gitops/operator-framework", handler.ListOperatorFramework)

	req, err := http.NewRequest(http.MethodGet, "/api/gitops/operator-framework?cluster=test-cluster", nil)
	require.NoError(t, err)
	req.Host = "localhost"
	resp, err := env.App.Test(req)
	require.NoError(t, err)
	assert.Equal(t, http.StatusOK, resp.StatusCode)

	var body struct {
		OperatorFramework []OperatorFrameworkResource `json:"operatorFramework"`
	}
	require.NoError(t, json.NewDecoder(resp.Body).Decode(&body))
	require.Len(t, body.OperatorFramework, 3)

	byKind := map[string]OperatorFrameworkResource{}
	for _, row := range body.OperatorFramework {
		byKind[row.Name] = row
	}

	ip, ok := byKind["install-abc"]
	require.True(t, ok, "install plan row missing")
	assert.Equal(t, operatorFrameworkKindInstallPlan, ip.Kind)
	assert.Equal(t, "operators", ip.Namespace)
	assert.Equal(t, "community-operators", ip.Source)
	assert.Equal(t, "Complete", ip.Phase)

	ipPending, ok := byKind["install-def"]
	require.True(t, ok, "pending install plan row missing")
	assert.Equal(t, "RequiresApproval", ipPending.Phase)

	cs, ok := byKind["operatorhubio-catalog"]
	require.True(t, ok, "catalog source row missing")
	assert.Equal(t, operatorFrameworkKindCatalogSource, cs.Kind)
	assert.Equal(t, "quay.io/operatorhubio/catalog:latest", cs.Source)
	assert.Equal(t, "READY", cs.Phase)
}

func TestGitOpsOperatorFramework_List_Validation(t *testing.T) {
	env := setupTestEnv(t)
	handler := NewGitOpsHandlers(nil, env.K8sClient, env.Store)
	env.App.Get("/api/gitops/operator-framework", handler.ListOperatorFramework)

	req, err := http.NewRequest(http.MethodGet, "/api/gitops/operator-framework?cluster="+url.QueryEscape("bad;name"), nil)
	require.NoError(t, err)
	req.Host = "localhost"
	resp, err := env.App.Test(req)
	require.NoError(t, err)
	assert.Equal(t, http.StatusBadRequest, resp.StatusCode)
}

func TestGitOpsOperatorFramework_Stream_Validation(t *testing.T) {
	env := setupTestEnv(t)
	handler := NewGitOpsHandlers(nil, env.K8sClient, env.Store)
	env.App.Get("/api/gitops/operator-framework/stream", handler.StreamOperatorFramework)

	tests := []struct {
		name    string
		cluster string
		status  int
	}{
		{"flag injection blocked", "--context=evil", http.StatusBadRequest},
		{"semicolon blocked", "cluster;rm -rf", http.StatusBadRequest},
		{"space blocked", "cluster name", http.StatusBadRequest},
		{"leading dash blocked", "-badname", http.StatusBadRequest},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			req, err := http.NewRequest(http.MethodGet, "/api/gitops/operator-framework/stream?cluster="+url.QueryEscape(tc.cluster), nil)
			require.NoError(t, err)
			req.Host = "localhost"
			resp, err := env.App.Test(req)
			require.NoError(t, err)
			assert.Equal(t, tc.status, resp.StatusCode)
		})
	}
}
