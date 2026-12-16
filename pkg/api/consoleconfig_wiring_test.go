package api

import (
	"errors"
	"testing"

	"k8s.io/apimachinery/pkg/runtime"
	"k8s.io/apimachinery/pkg/runtime/schema"
	"k8s.io/client-go/dynamic"
	dynamicfake "k8s.io/client-go/dynamic/fake"

	"github.com/kubestellar/console/pkg/apis/v1alpha1"
	"github.com/kubestellar/console/pkg/consoleconfig"
)

// fakeClientProvider implements dynamicClientProvider for wiring tests.
type fakeClientProvider struct {
	inCluster bool
	client    dynamic.Interface
	clientErr error
	gets      []string
}

// Compile-time seam check: the fake satisfies the same interface the server
// wiring asks *k8s.MultiClusterClient for.
var _ dynamicClientProvider = (*fakeClientProvider)(nil)

func (f *fakeClientProvider) IsInCluster() bool { return f.inCluster }

func (f *fakeClientProvider) GetDynamicClient(contextName string) (dynamic.Interface, error) {
	f.gets = append(f.gets, contextName)
	if f.clientErr != nil {
		return nil, f.clientErr
	}
	return f.client, nil
}

func newFakeConsoleConfigClient() dynamic.Interface {
	return dynamicfake.NewSimpleDynamicClientWithCustomListKinds(runtime.NewScheme(), map[schema.GroupVersionResource]string{
		v1alpha1.ConsoleConfigurationGVR: "ConsoleConfigurationList",
	})
}

func newWiringServer(t *testing.T) *Server {
	t.Helper()
	return &Server{consoleConfigStore: consoleconfig.NewSnapshotStore()}
}

func TestStartConsoleConfigurationController_NilProviderSkipped(t *testing.T) {
	server := newWiringServer(t)
	if controller := server.startConsoleConfigurationController(nil); controller != nil {
		t.Error("nil provider must skip the controller")
	}
}

func TestStartConsoleConfigurationController_ClientErrorSkipped(t *testing.T) {
	server := newWiringServer(t)
	provider := &fakeClientProvider{clientErr: errors.New("no cluster")}
	if controller := server.startConsoleConfigurationController(provider); controller != nil {
		t.Error("client error must skip the controller")
	}
}

func TestStartConsoleConfigurationController_InClusterUsesInClusterContext(t *testing.T) {
	server := newWiringServer(t)
	provider := &fakeClientProvider{inCluster: true, client: newFakeConsoleConfigClient()}

	controller := server.startConsoleConfigurationController(provider)
	if controller == nil {
		t.Fatal("controller not started")
	}
	defer controller.Stop()
	if len(provider.gets) != 1 || provider.gets[0] != "in-cluster" {
		t.Errorf("contexts requested=%v, want [in-cluster]", provider.gets)
	}
}

func TestStartConsoleConfigurationController_KubeconfigUsesCurrentContext(t *testing.T) {
	server := newWiringServer(t)
	provider := &fakeClientProvider{client: newFakeConsoleConfigClient()}

	controller := server.startConsoleConfigurationController(provider)
	if controller == nil {
		t.Fatal("controller not started")
	}
	defer controller.Stop()
	if len(provider.gets) != 1 || provider.gets[0] != "" {
		t.Errorf("contexts requested=%v, want the current context (\"\")", provider.gets)
	}
}
