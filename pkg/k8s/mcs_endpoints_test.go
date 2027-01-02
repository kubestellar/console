package k8s

import (
	"context"
	"errors"
	"testing"

	discoveryv1 "k8s.io/api/discovery/v1"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/runtime"
	"k8s.io/client-go/dynamic"
	dynamicfake "k8s.io/client-go/dynamic/fake"
	"k8s.io/client-go/kubernetes"
	typedfake "k8s.io/client-go/kubernetes/fake"
	k8stesting "k8s.io/client-go/testing"
)

func testServiceImport(namespace, name string) *unstructured.Unstructured {
	return &unstructured.Unstructured{Object: map[string]interface{}{
		"apiVersion": "multicluster.x-k8s.io/v1alpha1",
		"kind":       "ServiceImport",
		"metadata":   map[string]interface{}{"name": name, "namespace": namespace},
		"spec":       map[string]interface{}{"type": "ClusterSetIP"},
	}}
}

func testImportedSlice(name, namespace, service, sourceCluster string, addressType discoveryv1.AddressType, endpoints ...discoveryv1.Endpoint) *discoveryv1.EndpointSlice {
	return &discoveryv1.EndpointSlice{
		ObjectMeta: metav1.ObjectMeta{
			Name:      name,
			Namespace: namespace,
			Labels:    map[string]string{mcsServiceNameLabel: service, mcsSourceClusterLabel: sourceCluster},
		},
		AddressType: addressType,
		Endpoints:   endpoints,
	}
}

func testEndpoint(address string, ready *bool) discoveryv1.Endpoint {
	return discoveryv1.Endpoint{Addresses: []string{address}, Conditions: discoveryv1.EndpointConditions{Ready: ready}}
}

func newImportsTestClient(client kubernetes.Interface, imports ...runtime.Object) *MultiClusterClient {
	m, _ := NewMultiClusterClient("")
	m.dynamicClients = map[string]dynamic.Interface{"c1": dynamicfake.NewSimpleDynamicClient(setupScheme(), imports...)}
	m.clients = map[string]kubernetes.Interface{"c1": client}
	injectTestClusters(m, "c1")
	return m
}

func TestMCS_ServiceImportEndpoints(t *testing.T) {
	yes, no := true, false
	const v4, v6 = discoveryv1.AddressTypeIPv4, discoveryv1.AddressTypeIPv6

	// A slice of an ordinary, non-imported service must not be counted.
	local := testImportedSlice("local", "prod", "api", "", v4, testEndpoint("10.0.0.99", &yes))
	local.Labels = map[string]string{discoveryv1.LabelServiceName: "api"}

	tests := []struct {
		name   string
		slices []runtime.Object
		want   int
	}{
		{"no slices", nil, 0},
		{"ready and unset count, not ready does not", []runtime.Object{
			testImportedSlice("s1", "prod", "api", "east", v4,
				testEndpoint("10.0.0.1", &yes), testEndpoint("10.0.0.2", nil), testEndpoint("10.0.0.3", &no)),
		}, 2},
		{"source clusters add up, even with the same address", []runtime.Object{
			testImportedSlice("s1", "prod", "api", "east", v4, testEndpoint("10.0.0.1", &yes)),
			testImportedSlice("s2", "prod", "api", "west", v4, testEndpoint("10.0.0.1", &yes)),
		}, 2},
		{"dual-stack endpoints count once", []runtime.Object{
			testImportedSlice("s1", "prod", "api", "east", v4, testEndpoint("10.0.0.1", &yes), testEndpoint("10.0.0.2", &yes)),
			testImportedSlice("s2", "prod", "api", "east", v6, testEndpoint("fd00::1", &yes), testEndpoint("fd00::2", &yes)),
		}, 2},
		{"slices for different ports count once", []runtime.Object{
			testImportedSlice("s1", "prod", "api", "east", v4, testEndpoint("10.0.0.1", &yes)),
			testImportedSlice("s2", "prod", "api", "east", v4, testEndpoint("10.0.0.1", &yes)),
		}, 1},
		{"other services, namespaces and local slices are ignored", []runtime.Object{
			testImportedSlice("s1", "prod", "other", "east", v4, testEndpoint("10.0.0.1", &yes)),
			testImportedSlice("s2", "dev", "api", "east", v4, testEndpoint("10.0.0.2", &yes)),
			local,
		}, 0},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			m := newImportsTestClient(typedfake.NewSimpleClientset(tt.slices...), testServiceImport("prod", "api"))

			for _, namespace := range []string{"", "prod"} {
				imports, err := m.ListServiceImportsForCluster(context.Background(), "c1", namespace)
				if err != nil || len(imports) != 1 {
					t.Fatalf("namespace %q: got %d imports, err %v", namespace, len(imports), err)
				}
				if imports[0].Endpoints != tt.want {
					t.Errorf("namespace %q: got %d endpoints, want %d", namespace, imports[0].Endpoints, tt.want)
				}
			}

			list, err := m.ListServiceImports(context.Background())
			if err != nil || len(list.Items) != 1 {
				t.Fatalf("all clusters: err %v, list %+v", err, list)
			}
			if list.Items[0].Endpoints != tt.want {
				t.Errorf("all clusters: got %d endpoints, want %d", list.Items[0].Endpoints, tt.want)
			}
		})
	}
}

func TestMCS_ServiceImportsReturnedWhenEndpointSlicesFail(t *testing.T) {
	client := typedfake.NewSimpleClientset()
	client.PrependReactor("list", "endpointslices", func(k8stesting.Action) (bool, runtime.Object, error) {
		return true, nil, errors.New("endpointslices is forbidden")
	})
	m := newImportsTestClient(client, testServiceImport("prod", "api"))

	imports, err := m.ListServiceImportsForCluster(context.Background(), "c1", "")
	if err != nil {
		t.Fatalf("expected the imports without an error, got %v", err)
	}
	if len(imports) != 1 || imports[0].Endpoints != 0 {
		t.Errorf("expected one import with 0 endpoints, got %+v", imports)
	}
}
