package mcp

import (
	"context"
	"sync"
	"time"

	"github.com/kubestellar/console/pkg/safego"

	"github.com/kubestellar/console/pkg/k8s"
)

// queryAllClusters fans out queryFn across all clusters concurrently,
// collecting results from each into a single slice.
//
// Each per-cluster goroutine runs under mcpDefaultTimeout. The overall
// fan-out is coordinated by waitWithDeadline (MaxResponseDeadline).
//
// Used to eliminate the repeated boilerplate loop in mcp_resources.go:
//
//	var wg sync.WaitGroup
//	var mu sync.Mutex
//	allXxx := make([]T, 0)
//	var errTracker clusterErrorTracker
//	clusterCtx, clusterCancel := context.WithCancel(ctx)
//	defer clusterCancel()
//	for _, cl := range clusters { wg.Add(1); go func(...) { ... }(cl.Name) }
//	WaitWithDeadline(&wg, clusterCancel, MaxResponseDeadline)
//
// Callers receive (results []T, errTracker) and compose the fiber.Map response.
func queryAllClusters[T any](
	ctx context.Context,
	clusters []k8s.ClusterInfo,
	queryFn func(ctx context.Context, clusterName string) ([]T, error),
) ([]T, *clusterErrorTracker) {
	return queryAllClustersWithTimeout(ctx, clusters, resolveMCPDefaultTimeout(), queryFn)
}

// maxConcurrentClusterQueries bounds the number of simultaneous per-cluster
// goroutines to prevent resource exhaustion in large fleets.
const maxConcurrentClusterQueries = 32

// queryAllClustersWithTimeout is like queryAllClusters but accepts a custom
// per-cluster timeout. Use this when the default timeout is insufficient
// (e.g., GPU node queries, pod listings on large clusters).
func queryAllClustersWithTimeout[T any](
	ctx context.Context,
	clusters []k8s.ClusterInfo,
	perClusterTimeout time.Duration,
	queryFn func(ctx context.Context, clusterName string) ([]T, error),
) ([]T, *clusterErrorTracker) {
	if ctx == nil {
		ctx = context.Background()
	}
	var wg sync.WaitGroup
	var mu sync.Mutex
	results := make([]T, 0)
	errTracker := &clusterErrorTracker{}

	clusterCtx, clusterCancel := context.WithCancel(ctx)
	defer clusterCancel()

	sem := make(chan struct{}, maxConcurrentClusterQueries)

loop:
	for _, cl := range clusters {
		if clusterCtx.Err() != nil {
			break
		}
		select {
		case <-clusterCtx.Done():
			break loop
		case sem <- struct{}{}: // acquire semaphore slot
		}
		if clusterCtx.Err() != nil {
			<-sem
			break
		}
		wg.Add(1)
		clusterName := cl.Name
		safego.GoWith("mcp-query/"+clusterName, func() {
			defer func() { <-sem }() // release semaphore slot
			defer wg.Done()
			itemCtx, cancel := context.WithTimeout(clusterCtx, perClusterTimeout)
			defer cancel()
			items, err := queryFn(itemCtx, clusterName)
			if err != nil {
				errTracker.add(clusterName, err)
			} else if len(items) > 0 {
				mu.Lock()
				results = append(results, items...)
				mu.Unlock()
			}
		})
	}

	waitWithContextDeadline(clusterCtx, &wg, clusterCancel, MaxResponseDeadline)
	mu.Lock()
	snapshot := make([]T, len(results))
	copy(snapshot, results)
	mu.Unlock()
	return snapshot, errTracker
}
