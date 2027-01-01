package mcp

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/kubestellar/console/pkg/k8s"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/runtime/schema"
	"k8s.io/client-go/dynamic"
	"k8s.io/client-go/kubernetes"
	k8sfake "k8s.io/client-go/kubernetes/fake"
)

type testContextKey string

const testTraceKey testContextKey = "trace-id"

type contextRecordingClient struct {
	*k8s.MultiClusterClient
	healthyClustersFn func(ctx context.Context) ([]k8s.ClusterInfo, []k8s.ClusterInfo, error)
	getPodsFn         func(ctx context.Context, contextName, namespace string) ([]k8s.PodInfo, error)
	getNodesFn        func(ctx context.Context, contextName string) ([]k8s.NodeInfo, error)
	getConfigMapsFn   func(ctx context.Context, contextName, namespace string) ([]k8s.ConfigMap, error)
	getGPUNodesFn     func(ctx context.Context, contextName string) ([]k8s.GPUNode, error)
	getServicesFn     func(ctx context.Context, contextName, namespace string) ([]k8s.Service, error)
	getClientFn       func(contextName string) (kubernetes.Interface, error)
	getDynamicFn      func(contextName string) (dynamic.Interface, error)
}

func (c *contextRecordingClient) HealthyClusters(ctx context.Context) ([]k8s.ClusterInfo, []k8s.ClusterInfo, error) {
	if c.healthyClustersFn != nil {
		return c.healthyClustersFn(ctx)
	}
	return c.MultiClusterClient.HealthyClusters(ctx)
}

func (c *contextRecordingClient) GetPods(ctx context.Context, contextName, namespace string) ([]k8s.PodInfo, error) {
	if c.getPodsFn != nil {
		return c.getPodsFn(ctx, contextName, namespace)
	}
	return c.MultiClusterClient.GetPods(ctx, contextName, namespace)
}

func (c *contextRecordingClient) GetNodes(ctx context.Context, contextName string) ([]k8s.NodeInfo, error) {
	if c.getNodesFn != nil {
		return c.getNodesFn(ctx, contextName)
	}
	return c.MultiClusterClient.GetNodes(ctx, contextName)
}

func (c *contextRecordingClient) GetConfigMaps(ctx context.Context, contextName, namespace string) ([]k8s.ConfigMap, error) {
	if c.getConfigMapsFn != nil {
		return c.getConfigMapsFn(ctx, contextName, namespace)
	}
	return c.MultiClusterClient.GetConfigMaps(ctx, contextName, namespace)
}

func (c *contextRecordingClient) GetGPUNodes(ctx context.Context, contextName string) ([]k8s.GPUNode, error) {
	if c.getGPUNodesFn != nil {
		return c.getGPUNodesFn(ctx, contextName)
	}
	return c.MultiClusterClient.GetGPUNodes(ctx, contextName)
}

func (c *contextRecordingClient) GetServices(ctx context.Context, contextName, namespace string) ([]k8s.Service, error) {
	if c.getServicesFn != nil {
		return c.getServicesFn(ctx, contextName, namespace)
	}
	return c.MultiClusterClient.GetServices(ctx, contextName, namespace)
}

func (c *contextRecordingClient) GetClient(contextName string) (kubernetes.Interface, error) {
	if c.getClientFn != nil {
		return c.getClientFn(contextName)
	}
	return c.MultiClusterClient.GetClient(contextName)
}

func (c *contextRecordingClient) GetDynamicClient(contextName string) (dynamic.Interface, error) {
	if c.getDynamicFn != nil {
		return c.getDynamicFn(contextName)
	}
	return c.MultiClusterClient.GetDynamicClient(contextName)
}

type ctxCapturingDynamicClient struct {
	onList func(ctx context.Context, namespace string, opts metav1.ListOptions) (*unstructured.UnstructuredList, error)
}

func (c *ctxCapturingDynamicClient) Resource(_ schema.GroupVersionResource) dynamic.NamespaceableResourceInterface {
	return &ctxCapturingNamespaceableResource{onList: c.onList}
}

type ctxCapturingNamespaceableResource struct {
	dynamic.ResourceInterface
	namespace string
	onList    func(ctx context.Context, namespace string, opts metav1.ListOptions) (*unstructured.UnstructuredList, error)
}

func (r *ctxCapturingNamespaceableResource) Namespace(ns string) dynamic.ResourceInterface {
	return &ctxCapturingNamespaceableResource{namespace: ns, onList: r.onList}
}

func (r *ctxCapturingNamespaceableResource) List(ctx context.Context, opts metav1.ListOptions) (*unstructured.UnstructuredList, error) {
	return r.onList(ctx, r.namespace, opts)
}

func newAppWithUserContext(ctx context.Context) *fiber.App {
	app := newK8sCoverageApp()
	app.Use(func(c *fiber.Ctx) error {
		c.SetUserContext(ctx)
		return c.Next()
	})
	return app
}

func TestResolveMCPDefaultTimeout(t *testing.T) {
	tests := []struct {
		name     string
		envVal   string
		expected time.Duration
	}{
		{
			name:     "unset uses default 15s",
			envVal:   "",
			expected: mcpDefaultTimeout,
		},
		{
			name:     "valid custom value",
			envVal:   "45",
			expected: 45 * time.Second,
		},
		{
			name:     "whitespace trimmed",
			envVal:   "  10  ",
			expected: 10 * time.Second,
		},
		{
			name:     "minimum allowed value",
			envVal:   "1",
			expected: minMCPRequestTimeout,
		},
		{
			name:     "maximum allowed value",
			envVal:   "300",
			expected: maxMCPRequestTimeout,
		},
		{
			name:     "zero falls back to default",
			envVal:   "0",
			expected: mcpDefaultTimeout,
		},
		{
			name:     "negative falls back to default",
			envVal:   "-5",
			expected: mcpDefaultTimeout,
		},
		{
			name:     "above max falls back to default",
			envVal:   "301",
			expected: mcpDefaultTimeout,
		},
		{
			name:     "non-numeric falls back to default",
			envVal:   "abc",
			expected: mcpDefaultTimeout,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Setenv(mcpTimeoutEnvVar, tt.envVal)
			assert.Equal(t, tt.expected, resolveMCPDefaultTimeout())
		})
	}
}

func TestMCPHandlers_DefaultTimeoutAndRequestContext(t *testing.T) {
	t.Run("explicit requestTimeout overrides env var", func(t *testing.T) {
		t.Setenv(mcpTimeoutEnvVar, "25")
		h := &MCPHandlers{requestTimeout: 7 * time.Second}
		assert.Equal(t, 7*time.Second, h.defaultTimeout())
	})

	t.Run("zero requestTimeout falls back to env var", func(t *testing.T) {
		t.Setenv(mcpTimeoutEnvVar, "25")
		h := &MCPHandlers{}
		assert.Equal(t, 25*time.Second, h.defaultTimeout())
	})

	t.Run("nil receiver falls back safely", func(t *testing.T) {
		t.Setenv(mcpTimeoutEnvVar, "")
		var h *MCPHandlers
		assert.Equal(t, mcpDefaultTimeout, h.defaultTimeout())
		assert.NotNil(t, h.requestContext(nil))
	})
}

func TestWaitWithContextDeadline(t *testing.T) {
	t.Run("completes before deadline returns false", func(t *testing.T) {
		var wg sync.WaitGroup
		ctx, cancel := context.WithCancel(context.Background())
		defer cancel()

		wg.Add(1)
		go func() {
			defer wg.Done()
			time.Sleep(10 * time.Millisecond)
		}()

		early := waitWithContextDeadline(ctx, &wg, cancel, 2*time.Second)
		assert.False(t, early)
	})

	t.Run("cancels immediately when parent ctx cancels before deadline", func(t *testing.T) {
		parentCtx, parentCancel := context.WithCancel(context.Background())
		workerCtx, workerCancel := context.WithCancel(parentCtx)
		defer workerCancel()

		var wg sync.WaitGroup
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-workerCtx.Done()
		}()

		go func() {
			time.Sleep(25 * time.Millisecond)
			parentCancel()
		}()

		start := time.Now()
		early := waitWithContextDeadline(workerCtx, &wg, workerCancel, 5*time.Second)
		elapsed := time.Since(start)

		assert.True(t, early)
		assert.Less(t, elapsed, time.Second, "should unblock promptly on ctx cancel instead of waiting for deadline")
		assert.ErrorIs(t, workerCtx.Err(), context.Canceled)
		wg.Wait()
	})

	t.Run("fires deadline and cancels goroutines when deadline elapses", func(t *testing.T) {
		ctx, cancel := context.WithCancel(context.Background())
		defer cancel()

		var wg sync.WaitGroup
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-ctx.Done()
		}()

		early := waitWithContextDeadline(ctx, &wg, cancel, 30*time.Millisecond)
		assert.True(t, early)
		assert.ErrorIs(t, ctx.Err(), context.Canceled)
		wg.Wait()
	})

	t.Run("handles nil ctx safely", func(t *testing.T) {
		var wg sync.WaitGroup
		_, cancel := context.WithCancel(context.Background())
		defer cancel()

		early := waitWithContextDeadline(nil, &wg, cancel, 100*time.Millisecond)
		assert.False(t, early)
	})
}

func TestQueryAllClustersWithTimeout_Cancellation(t *testing.T) {
	t.Run("pre-canceled context launches zero cluster queries", func(t *testing.T) {
		ctx, cancel := context.WithCancel(context.Background())
		cancel()

		clusters := []k8s.ClusterInfo{
			{Name: "c1"},
			{Name: "c2"},
			{Name: "c3"},
		}

		var calls atomic.Int32
		items, tracker := queryAllClustersWithTimeout(ctx, clusters, 5*time.Second, func(ctx context.Context, clusterName string) ([]string, error) {
			calls.Add(1)
			return []string{clusterName}, nil
		})

		assert.Empty(t, items)
		assert.NotNil(t, tracker)
		assert.Equal(t, int32(0), calls.Load())
	})

	t.Run("mid-flight cancellation stops remaining fan-out and unblocks waiting queries", func(t *testing.T) {
		ctx, cancel := context.WithCancel(context.Background())

		// More clusters than maxConcurrentClusterQueries so the loop blocks on sem.
		const totalClusters = maxConcurrentClusterQueries + 16
		clusters := make([]k8s.ClusterInfo, totalClusters)
		for i := range clusters {
			clusters[i] = k8s.ClusterInfo{Name: "cluster-" + string(rune('a'+(i%26))) + "-" + time.Duration(i).String()}
		}

		var started atomic.Int32
		allSlotsFilled := make(chan struct{})
		var fillOnce sync.Once

		go func() {
			<-allSlotsFilled
			cancel()
		}()

		start := time.Now()
		_, _ = queryAllClustersWithTimeout(ctx, clusters, 10*time.Second, func(ctx context.Context, clusterName string) ([]string, error) {
			if started.Add(1) >= maxConcurrentClusterQueries {
				fillOnce.Do(func() { close(allSlotsFilled) })
			}
			<-ctx.Done()
			return nil, ctx.Err()
		})
		elapsed := time.Since(start)

		assert.Less(t, elapsed, 2*time.Second, "cancelled fan-out should return promptly")
		assert.LessOrEqual(t, int(started.Load()), maxConcurrentClusterQueries,
			"loop should stop launching new queries once context cancels")
	})

	t.Run("nil context defaults safely", func(t *testing.T) {
		items, tracker := queryAllClustersWithTimeout(nil, []k8s.ClusterInfo{{Name: "c1"}}, time.Second, func(ctx context.Context, clusterName string) ([]string, error) {
			return []string{clusterName}, nil
		})
		assert.Equal(t, []string{"c1"}, items)
		assert.NotNil(t, tracker)
	})
}

func TestGetCustomResources_TimeoutAndContextPropagation(t *testing.T) {
	t.Run("single-cluster applies configured timeout and propagates UserContext", func(t *testing.T) {
		env := setupTestEnv(t)

		var (
			gotHasDeadline bool
			gotRemaining   time.Duration
			gotTraceVal    any
		)
		dyn := &ctxCapturingDynamicClient{
			onList: func(ctx context.Context, namespace string, opts metav1.ListOptions) (*unstructured.UnstructuredList, error) {
				var deadline time.Time
				deadline, gotHasDeadline = ctx.Deadline()
				if gotHasDeadline {
					gotRemaining = time.Until(deadline)
				}
				gotTraceVal = ctx.Value(testTraceKey)
				return &unstructured.UnstructuredList{Items: []unstructured.Unstructured{}}, nil
			},
		}

		client := &contextRecordingClient{
			MultiClusterClient: env.K8sClient,
			getDynamicFn: func(contextName string) (dynamic.Interface, error) {
				return dyn, nil
			},
		}

		h := &MCPHandlers{
			k8sClient:      client,
			store:          env.Store,
			requestTimeout: 4 * time.Second,
		}

		reqCtx := context.WithValue(context.Background(), testTraceKey, "trace-cr-1")
		app := newAppWithUserContext(reqCtx)
		app.Get("/custom-resources", h.GetCustomResources)

		req := httptest.NewRequest(http.MethodGet,
			"/custom-resources?group=keda.sh&version=v1alpha1&resource=scaledobjects&cluster=test-cluster&namespace=default", nil)
		req.Header.Set("X-User-ID", testAdminUserID.String())
		resp, err := app.Test(req, -1)
		require.NoError(t, err)
		assert.Equal(t, fiber.StatusOK, resp.StatusCode)

		assert.True(t, gotHasDeadline, "single-cluster GetCustomResources must apply a timeout deadline")
		assert.Greater(t, gotRemaining, time.Duration(0))
		assert.LessOrEqual(t, gotRemaining, 4*time.Second)
		assert.Equal(t, "trace-cr-1", gotTraceVal)
	})

	t.Run("single-cluster respects canceled UserContext", func(t *testing.T) {
		env := setupTestEnv(t)

		var gotCtxErr error
		dyn := &ctxCapturingDynamicClient{
			onList: func(ctx context.Context, namespace string, opts metav1.ListOptions) (*unstructured.UnstructuredList, error) {
				gotCtxErr = ctx.Err()
				return nil, ctx.Err()
			},
		}

		client := &contextRecordingClient{
			MultiClusterClient: env.K8sClient,
			getDynamicFn: func(contextName string) (dynamic.Interface, error) {
				return dyn, nil
			},
		}

		h := &MCPHandlers{
			k8sClient:      client,
			store:          env.Store,
			requestTimeout: 5 * time.Second,
		}

		canceledCtx, cancel := context.WithCancel(context.Background())
		cancel()

		app := newAppWithUserContext(canceledCtx)
		app.Get("/custom-resources", h.GetCustomResources)

		req := httptest.NewRequest(http.MethodGet,
			"/custom-resources?group=keda.sh&version=v1alpha1&resource=scaledobjects&cluster=test-cluster", nil)
		req.Header.Set("X-User-ID", testAdminUserID.String())
		resp, err := app.Test(req, -1)
		require.NoError(t, err)
		assert.Equal(t, fiber.StatusInternalServerError, resp.StatusCode)
		assert.ErrorIs(t, gotCtxErr, context.Canceled)
	})

	t.Run("multi-cluster bounds HealthyClusters and respects canceled UserContext", func(t *testing.T) {
		env := setupTestEnv(t)

		var hcHasDeadline bool
		var listCalls atomic.Int32

		canceledCtx, cancel := context.WithCancel(context.Background())
		client := &contextRecordingClient{
			MultiClusterClient: env.K8sClient,
			healthyClustersFn: func(ctx context.Context) ([]k8s.ClusterInfo, []k8s.ClusterInfo, error) {
				_, hcHasDeadline = ctx.Deadline()
				// Cancel before fan-out loop runs so zero per-cluster listCR calls spawn.
				cancel()
				return []k8s.ClusterInfo{{Name: "c1"}, {Name: "c2"}}, nil, nil
			},
			getDynamicFn: func(contextName string) (dynamic.Interface, error) {
				return &ctxCapturingDynamicClient{
					onList: func(ctx context.Context, namespace string, opts metav1.ListOptions) (*unstructured.UnstructuredList, error) {
						listCalls.Add(1)
						return &unstructured.UnstructuredList{}, nil
					},
				}, nil
			},
		}

		h := &MCPHandlers{
			k8sClient:      client,
			store:          env.Store,
			requestTimeout: 3 * time.Second,
		}

		app := newAppWithUserContext(canceledCtx)
		app.Get("/custom-resources", h.GetCustomResources)

		req := httptest.NewRequest(http.MethodGet,
			"/custom-resources?group=keda.sh&version=v1alpha1&resource=scaledobjects", nil)
		req.Header.Set("X-User-ID", testAdminUserID.String())
		resp, err := app.Test(req, -1)
		require.NoError(t, err)
		assert.Equal(t, fiber.StatusOK, resp.StatusCode)
		assert.True(t, hcHasDeadline, "HealthyClusters must have a timeout deadline")
		assert.Equal(t, int32(0), listCalls.Load(), "canceled context should stop fan-out before listing clusters")
	})
}

func TestHandlers_PropagateUserContextCancellation(t *testing.T) {
	t.Run("GetPods propagates canceled UserContext", func(t *testing.T) {
		env := setupTestEnv(t)
		var gotErr error
		var gotTrace any

		client := &contextRecordingClient{
			MultiClusterClient: env.K8sClient,
			getPodsFn: func(ctx context.Context, contextName, namespace string) ([]k8s.PodInfo, error) {
				gotErr = ctx.Err()
				gotTrace = ctx.Value(testTraceKey)
				return nil, ctx.Err()
			},
		}

		ctx, cancel := context.WithCancel(context.WithValue(context.Background(), testTraceKey, "trace-pods"))
		cancel()

		h := &MCPHandlers{k8sClient: client, store: env.Store, requestTimeout: 5 * time.Second}
		app := newAppWithUserContext(ctx)
		app.Get("/pods", h.GetPods)

		req := httptest.NewRequest(http.MethodGet, "/pods?cluster=test-cluster", nil)
		resp, err := app.Test(req, -1)
		require.NoError(t, err)
		assert.NotEqual(t, fiber.StatusOK, resp.StatusCode)
		assert.ErrorIs(t, gotErr, context.Canceled)
		assert.Equal(t, "trace-pods", gotTrace)
	})

	t.Run("GetNodes propagates canceled UserContext and bounds HealthyClusters", func(t *testing.T) {
		env := setupTestEnv(t)
		var hcErr error
		var hcHasDeadline bool

		client := &contextRecordingClient{
			MultiClusterClient: env.K8sClient,
			healthyClustersFn: func(ctx context.Context) ([]k8s.ClusterInfo, []k8s.ClusterInfo, error) {
				_, hcHasDeadline = ctx.Deadline()
				hcErr = ctx.Err()
				return nil, nil, ctx.Err()
			},
		}

		ctx, cancel := context.WithCancel(context.Background())
		cancel()

		h := &MCPHandlers{k8sClient: client, store: env.Store, requestTimeout: 3 * time.Second}
		app := newAppWithUserContext(ctx)
		app.Get("/nodes", h.GetNodes)

		req := httptest.NewRequest(http.MethodGet, "/nodes", nil)
		resp, err := app.Test(req, -1)
		require.NoError(t, err)
		assert.NotEqual(t, fiber.StatusOK, resp.StatusCode)
		assert.True(t, hcHasDeadline)
		assert.ErrorIs(t, hcErr, context.Canceled)
	})

	t.Run("GetConfigMaps propagates UserContext and configured timeout via listClusterResources", func(t *testing.T) {
		env := setupTestEnv(t)
		var gotHasDeadline bool
		var gotRemaining time.Duration
		var gotErr error

		client := &contextRecordingClient{
			MultiClusterClient: env.K8sClient,
			getConfigMapsFn: func(ctx context.Context, contextName, namespace string) ([]k8s.ConfigMap, error) {
				if d, ok := ctx.Deadline(); ok {
					gotHasDeadline = true
					gotRemaining = time.Until(d)
				}
				gotErr = ctx.Err()
				return nil, ctx.Err()
			},
		}

		ctx, cancel := context.WithCancel(context.Background())
		cancel()

		h := &MCPHandlers{k8sClient: client, store: env.Store, requestTimeout: 2 * time.Second}
		app := newAppWithUserContext(ctx)
		app.Get("/configmaps", h.GetConfigMaps)

		req := httptest.NewRequest(http.MethodGet, "/configmaps?cluster=test-cluster", nil)
		resp, err := app.Test(req, -1)
		require.NoError(t, err)
		assert.NotEqual(t, fiber.StatusOK, resp.StatusCode)
		assert.True(t, gotHasDeadline)
		assert.LessOrEqual(t, gotRemaining, 2*time.Second)
		assert.ErrorIs(t, gotErr, context.Canceled)
	})

	t.Run("GetGPUNodes propagates canceled UserContext", func(t *testing.T) {
		env := setupTestEnv(t)
		var gotErr error

		client := &contextRecordingClient{
			MultiClusterClient: env.K8sClient,
			getGPUNodesFn: func(ctx context.Context, contextName string) ([]k8s.GPUNode, error) {
				gotErr = ctx.Err()
				return nil, ctx.Err()
			},
		}

		ctx, cancel := context.WithCancel(context.Background())
		cancel()

		h := &MCPHandlers{k8sClient: client, store: env.Store}
		app := newAppWithUserContext(ctx)
		app.Get("/gpu-nodes", h.GetGPUNodes)

		req := httptest.NewRequest(http.MethodGet, "/gpu-nodes?cluster=test-cluster", nil)
		resp, err := app.Test(req, -1)
		require.NoError(t, err)
		assert.NotEqual(t, fiber.StatusOK, resp.StatusCode)
		assert.ErrorIs(t, gotErr, context.Canceled)
	})

	t.Run("GetServices multi-cluster stops fan-out when UserContext cancels", func(t *testing.T) {
		env := setupTestEnv(t)
		ctx, cancel := context.WithCancel(context.Background())
		var svcCalls atomic.Int32

		client := &contextRecordingClient{
			MultiClusterClient: env.K8sClient,
			healthyClustersFn: func(hcCtx context.Context) ([]k8s.ClusterInfo, []k8s.ClusterInfo, error) {
				cancel()
				return []k8s.ClusterInfo{{Name: "c1"}, {Name: "c2"}}, nil, nil
			},
			getServicesFn: func(sCtx context.Context, contextName, namespace string) ([]k8s.Service, error) {
				svcCalls.Add(1)
				return nil, sCtx.Err()
			},
		}

		h := &MCPHandlers{k8sClient: client, store: env.Store, requestTimeout: 3 * time.Second}
		app := newAppWithUserContext(ctx)
		app.Get("/services", h.GetServices)

		req := httptest.NewRequest(http.MethodGet, "/services", nil)
		resp, err := app.Test(req, -1)
		require.NoError(t, err)
		assert.Equal(t, fiber.StatusOK, resp.StatusCode)
		assert.Equal(t, int32(0), svcCalls.Load())
	})

	t.Run("GetPodNetworkStats multi-cluster stops fan-out when UserContext cancels", func(t *testing.T) {
		env := setupTestEnv(t)
		ctx, cancel := context.WithCancel(context.Background())
		var getClientCalls atomic.Int32

		client := &contextRecordingClient{
			MultiClusterClient: env.K8sClient,
			healthyClustersFn: func(hcCtx context.Context) ([]k8s.ClusterInfo, []k8s.ClusterInfo, error) {
				cancel()
				return []k8s.ClusterInfo{{Name: "c1"}, {Name: "c2"}}, nil, nil
			},
			getClientFn: func(contextName string) (kubernetes.Interface, error) {
				getClientCalls.Add(1)
				return k8sfake.NewSimpleClientset(), nil
			},
		}

		h := &MCPHandlers{k8sClient: client, store: env.Store, requestTimeout: 3 * time.Second}
		app := newAppWithUserContext(ctx)
		app.Get("/network-stats", h.GetPodNetworkStats)

		req := httptest.NewRequest(http.MethodGet, "/network-stats", nil)
		resp, err := app.Test(req, -1)
		require.NoError(t, err)
		assert.Equal(t, fiber.StatusOK, resp.StatusCode)
		assert.Equal(t, int32(0), getClientCalls.Load())
	})

	t.Run("listClusterResourcesWithTimeout returns ctx.Err when canceled after HealthyClusters", func(t *testing.T) {
		env := setupTestEnv(t)
		ctx, cancel := context.WithCancel(context.Background())
		var fetchCalls atomic.Int32

		client := &contextRecordingClient{
			MultiClusterClient: env.K8sClient,
			healthyClustersFn: func(hcCtx context.Context) ([]k8s.ClusterInfo, []k8s.ClusterInfo, error) {
				_, hasDeadline := hcCtx.Deadline()
				assert.True(t, hasDeadline)
				cancel()
				return []k8s.ClusterInfo{{Name: "c1"}}, nil, nil
			},
		}

		items, tracker, err := listClusterResourcesWithTimeout(ctx, client, "", 2*time.Second, func(ctx context.Context, clusterName string) ([]string, error) {
			fetchCalls.Add(1)
			return []string{"x"}, nil
		})
		assert.ErrorIs(t, err, context.Canceled)
		assert.Nil(t, items)
		assert.Nil(t, tracker)
		assert.Equal(t, int32(0), fetchCalls.Load())
	})

	t.Run("streamClusters bounds HealthyClusters with configured timeout", func(t *testing.T) {
		env := setupTestEnv(t)
		var hcHasDeadline bool
		var hcErr error

		client := &contextRecordingClient{
			MultiClusterClient: env.K8sClient,
			healthyClustersFn: func(ctx context.Context) ([]k8s.ClusterInfo, []k8s.ClusterInfo, error) {
				_, hcHasDeadline = ctx.Deadline()
				hcErr = ctx.Err()
				return nil, nil, errors.New("boom")
			},
		}

		ctx, cancel := context.WithCancel(context.Background())
		cancel()

		h := &MCPHandlers{k8sClient: client, store: env.Store, requestTimeout: 2 * time.Second}
		app := newAppWithUserContext(ctx)
		app.Get("/pods/stream", h.GetPodsStream)

		req := httptest.NewRequest(http.MethodGet, "/pods/stream", nil)
		resp, err := app.Test(req, -1)
		require.NoError(t, err)
		assert.Equal(t, fiber.StatusInternalServerError, resp.StatusCode)
		assert.True(t, hcHasDeadline)
		assert.ErrorIs(t, hcErr, context.Canceled)
	})

	t.Run("GetCustomResources multi-cluster returns valid JSON when healthy clusters succeed", func(t *testing.T) {
		env := setupTestEnv(t)
		dyn := &ctxCapturingDynamicClient{
			onList: func(ctx context.Context, namespace string, opts metav1.ListOptions) (*unstructured.UnstructuredList, error) {
				_, hasDeadline := ctx.Deadline()
				assert.True(t, hasDeadline)
				return &unstructured.UnstructuredList{
					Items: []unstructured.Unstructured{
						{Object: map[string]interface{}{
							"kind":     "ScaledObject",
							"metadata": map[string]interface{}{"name": "so-1", "namespace": "default"},
						}},
					},
				}, nil
			},
		}
		client := &contextRecordingClient{
			MultiClusterClient: env.K8sClient,
			healthyClustersFn: func(ctx context.Context) ([]k8s.ClusterInfo, []k8s.ClusterInfo, error) {
				return []k8s.ClusterInfo{{Name: "c1"}}, nil, nil
			},
			getDynamicFn: func(contextName string) (dynamic.Interface, error) {
				return dyn, nil
			},
		}

		h := &MCPHandlers{k8sClient: client, store: env.Store, requestTimeout: 5 * time.Second}
		app := newAppWithUserContext(context.Background())
		app.Get("/custom-resources", h.GetCustomResources)

		req := httptest.NewRequest(http.MethodGet,
			"/custom-resources?group=keda.sh&version=v1alpha1&resource=scaledobjects", nil)
		req.Header.Set("X-User-ID", testAdminUserID.String())
		resp, err := app.Test(req, -1)
		require.NoError(t, err)
		assert.Equal(t, fiber.StatusOK, resp.StatusCode)

		var payload CustomResourceResponse
		require.NoError(t, json.NewDecoder(resp.Body).Decode(&payload))
		require.Len(t, payload.Items, 1)
		assert.Equal(t, "so-1", payload.Items[0].Name)
	})
}
