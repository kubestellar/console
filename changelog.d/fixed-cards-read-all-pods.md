- Control Plane Health, DNS Health, Etcd Status, Network Policy Coverage,
  Predictive Health and Quota Heatmap now read every pod. They used only
  the 100 pods (500 for the heatmap) with the most restarts across all clusters,
  so on larger fleets healthy system pods were missing and counts were too low.
