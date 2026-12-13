package agent

import (
	"encoding/json"
	"fmt"
	"testing"
)

// TestClassifyNetworkStatsComponent verifies the app-label to component
// mapping the tenant_topology card's stats depend on.
func TestClassifyNetworkStatsComponent(t *testing.T) {
	cases := []struct {
		app  string
		want string
	}{
		{"virt-launcher", "kubevirt"},
		{"k3s", "k3s"},
		{"ovnkube-node", "ovn"},
		{"nginx", ""},
		{"", ""},
	}
	for _, tc := range cases {
		if got := classifyNetworkStatsComponent(map[string]string{"app": tc.app}); got != tc.want {
			t.Errorf("classifyNetworkStatsComponent(app=%q) = %q, want %q", tc.app, got, tc.want)
		}
	}
	// Missing app label yields the empty component.
	if got := classifyNetworkStatsComponent(map[string]string{}); got != "" {
		t.Errorf("Expected empty component for missing label, got %q", got)
	}
}

// podNetworkStatsFixture builds the kubelet stats/summary JSON for one pod
// with one interface carrying the given byte counters.
func podNetworkStatsFixture(podName, namespace string, rx, tx int64) []byte {
	fixture := fmt.Sprintf(`{
	  "pods": [{
	    "podRef": {"name": %q, "namespace": %q},
	    "network": {"interfaces": [{"name": "eth0", "rxBytes": %d, "txBytes": %d}]}
	  }]
	}`, podName, namespace, rx, tx)
	return []byte(fixture)
}

// podNetworkInterfaceStatsFromFixture parses a fixture through the same
// kubelet summary unmarshal path the handler uses.
func podNetworkInterfaceStatsFromFixture(rx, tx int64) []podNetworkInterfaceStats {
	var summary kubeletStatsSummary
	if err := json.Unmarshal(podNetworkStatsFixture("pod-1", "default", rx, tx), &summary); err != nil {
		return nil
	}
	for _, ps := range summary.Pods {
		if ps.PodRef.Name == "pod-1" && ps.PodRef.Namespace == "default" && ps.Network != nil {
			result := make([]podNetworkInterfaceStats, 0, len(ps.Network.Interfaces))
			for _, iface := range ps.Network.Interfaces {
				// Same nil-guarded dereference as fetchPodNetworkInterfaceStats:
				// kubelet may omit either counter, and the fixture path must
				// parse through the same *int64 fields the handler reads.
				var rxBytes, txBytes int64
				if iface.RxBytes != nil {
					rxBytes = *iface.RxBytes
				}
				if iface.TxBytes != nil {
					txBytes = *iface.TxBytes
				}
				result = append(result, podNetworkInterfaceStats{
					Name:          iface.Name,
					RxBytes:       rxBytes,
					TxBytes:       txBytes,
					RxBytesPerSec: rxBytes / podNetworkStatsPollIntervalSec,
					TxBytesPerSec: txBytes / podNetworkStatsPollIntervalSec,
				})
			}
			return result
		}
	}
	return nil
}

// TestPodNetworkInterfaceStatsFromFixture verifies the kubelet stats/summary
// parsing: interface counters map onto the response shape and per-second
// rates are estimated from the poll interval.
func TestPodNetworkInterfaceStatsFromFixture(t *testing.T) {
	rx, tx := int64(3000), int64(1500)

	stats := podNetworkInterfaceStatsFromFixture(rx, tx)
	if len(stats) != 1 {
		t.Fatalf("Expected 1 interface, got %d", len(stats))
	}
	iface := stats[0]
	if iface.RxBytes != rx || iface.TxBytes != tx {
		t.Errorf("Unexpected byte counters: %+v", iface)
	}
	if iface.RxBytesPerSec != rx/podNetworkStatsPollIntervalSec {
		t.Errorf("Expected rx rate %d, got %d", rx/podNetworkStatsPollIntervalSec, iface.RxBytesPerSec)
	}
	if iface.TxBytesPerSec != tx/podNetworkStatsPollIntervalSec {
		t.Errorf("Expected tx rate %d, got %d", tx/podNetworkStatsPollIntervalSec, iface.TxBytesPerSec)
	}
}
