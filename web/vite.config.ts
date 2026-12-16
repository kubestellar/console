import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import istanbul from 'vite-plugin-istanbul'
import { compression } from 'vite-plugin-compression2'
import { execSync } from 'child_process'
import path from 'path'
import type { Plugin as VitePlugin, Rolldown } from 'vite'

const isE2ECoverage = process.env.VITE_COVERAGE === 'true'

// Get git version from tags (e.g., v0.3.6-nightly.20260124)
function getGitVersion(): string {
  try {
    // git describe gives: v0.3.6-nightly.20260124-11-g23946568
    // We extract just the tag part for display
    const describe = execSync('git describe --tags --always', { encoding: 'utf-8' }).trim()
    // If it's a clean tag (no commits since), return as-is
    // If it has commits since tag, extract the base tag
    const match = describe.match(/^(v[\d.]+(?:-[^-]+)?(?:\.[^-]+)?)/)
    return match ? match[1] : describe
  } catch {
    return '0.0.0'
  }
}

// Get git commit hash at build time
function getGitCommitHash(): string {
  try {
    return execSync('git rev-parse HEAD', { encoding: 'utf-8' }).trim()
  } catch {
    return 'unknown'
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      'echarts-for-react/lib/types': path.resolve(__dirname, './src/lib/compat/echarts-for-react/lib/types.ts'),
      'echarts-for-react': path.resolve(__dirname, './src/lib/compat/echarts-for-react/index.tsx'),
    },
  },
  define: {
    // Version from git tags, can be overridden by VITE_APP_VERSION for CI/CD
    __APP_VERSION__: JSON.stringify(process.env.VITE_APP_VERSION || getGitVersion()),
    __COMMIT_HASH__: JSON.stringify(process.env.VITE_COMMIT_HASH || getGitCommitHash()),
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
    // Dev mode is true in development unless explicitly overridden
    __DEV_MODE__: process.env.VITE_DEV_MODE !== undefined
      ? JSON.stringify(process.env.VITE_DEV_MODE === 'true')
      : JSON.stringify(mode === 'development'),
    // Strip console/debugger in production (replaces terser drop_console).
    // Use a no-op arrow function instead of 'undefined' to avoid
    // `undefined()` crashes in vendor code that calls globalThis.console.*.
    ...(mode === 'production' ? {
      'globalThis.console.log': '(()=>{})',
      'globalThis.console.info': '(()=>{})',
      'globalThis.console.debug': '(()=>{})',
      'globalThis.console.trace': '(()=>{})',
    } : {}),
  },
  plugins: [
    react({
      // React Compiler disabled — it strips useCallback/useMemo that are
      // load-bearing for useLayoutEffect dependency stability in CardDataContext,
      // causing infinite re-render loops (React error #185) in production builds.
      // Re-enable only after adding 'use no memo' directives to all affected files.
    }),
    // Inject build commit hash into the HTML <meta name="app-build-id"> tag
    // so the stale-HTML detection script can compare against the server.
    {
      name: 'inject-build-id',
      transformIndexHtml(html: string) {
        return html.replace('__COMMIT_HASH__', process.env.VITE_COMMIT_HASH || getGitCommitHash())
      },
    },
    // Emit a module-to-chunk mapping (dist/chunk-modules.json) so bundle-size
    // work can be evidence-driven instead of guesswork: the perf workflow
    // uploads it as an artifact, and the next manualChunks rule can be written
    // against the actual module list of the oversized chunk (see #25081).
    // Gated behind PERF_MODULE_REPORT=1 so local and PR builds stay unchanged.
    process.env.PERF_MODULE_REPORT === '1' &&
      ({
        name: 'chunk-module-report',
        apply: 'build',
        generateBundle(this: Rolldown.PluginContext, _options, bundle) {
          const report: Record<string, { fileName: string; bytes: number; modules: string[] }> = {}
          for (const file of Object.values(bundle)) {
            if (file.type !== 'chunk') continue
            report[file.name] = {
              fileName: file.fileName,
              bytes: file.code.length,
              modules: file.moduleIds.filter((id: string) => !id.startsWith('\0')),
            }
          }
          // Sort by size descending so the biggest chunks read first.
          const sorted = Object.fromEntries(
            Object.entries(report).sort((a, b) => b[1].bytes - a[1].bytes)
          )
          this.emitFile({
            type: 'asset',
            fileName: 'chunk-modules.json',
            source: JSON.stringify(sorted, null, 2),
          })
        },
      }) satisfies VitePlugin,
    // Pre-compress assets at build time — avoids chunked encoding on slow networks
    compression({ algorithms: ['gzip'], exclude: [/\.(br)$/], threshold: 1024 }),
    compression({ algorithms: ['brotliCompress'], exclude: [/\.(gz)$/], threshold: 1024 }),
    // Enable Istanbul instrumentation for E2E coverage
    isE2ECoverage &&
      istanbul({
        include: 'src/*',
        exclude: ['node_modules', 'e2e/**', '**/*.spec.ts', '**/*.test.ts'],
        extension: ['.js', '.ts', '.tsx', '.jsx'],
        requireEnv: false,
        forceBuildInstrument: true,
      }),
  ].filter(Boolean),
  worker: {
    format: 'es',
  },
  optimizeDeps: {
    exclude: ['@sqlite.org/sqlite-wasm'],
  },
  build: {
    // Vite 8 uses Oxc minifier by default (replaces terser/esbuild).
    // drop_console equivalent is handled via rolldownOptions.output.
    rolldownOptions: {
      // Required by output.codeSplitting.includeDependenciesRecursively: false
      // (issue #25883): rolldown refuses the combination without it and falls
      // back to dependency capture, which silently merges named chunks.
      preserveEntrySignatures: 'allow-extension',
      output: {
        // Chunk naming uses codeSplitting.groups instead of the deprecated
        // manualChunks function (issue #25883). Under the manualChunks
        // migration rolldown wraps the function in a single group with
        // includeDependenciesRecursively defaulting to true, which captures
        // each named module's whole dependency closure into that module's
        // chunk and silently overrides every other name the function returns:
        // the cards-aiml-llmd barrel swallowed both llmd families plus all
        // 263 framer-motion modules (a 396KB chunk) even though the monitor,
        // bench and motion-vendor rules all matched, and the codemirror
        // vendors were swallowed into cards-drasi-editor the same way. With
        // includeDependenciesRecursively: false a module lands in exactly the
        // chunk its name says and cross-chunk imports replace the swallowing.
        codeSplitting: {
          includeDependenciesRecursively: false,
          groups: [
            {
              debugName: 'source-chunk-rules',
              name: (id) => {
                // One chunk per page file (e.g. WhiteLabel.tsx + WhiteLabel.sections.tsx → page-whitelabel)
                const pageChunkName = (moduleId: string): string => {
                  const rest = moduleId.split('/src/pages/')[1] ?? ''
                  const base = rest.split('/')[0].split('.')[0].split('?')[0].toLowerCase()
                  return base ? `page-${base}` : 'app-pages'
                }
                // Bucket remaining root-level card files alphabetically to keep cards-misc under 300KB
                const CARDS_MISC_BUCKETS: ReadonlyArray<readonly [string, string]> = [
                  ['a', 'b'], ['c', 'c'], ['d', 'h'], ['i', 'o'], ['p', 's'], ['t', 'z'],
                ]
                const cardsMiscChunkName = (moduleId: string): string => {
                  const rest = moduleId.split('/src/components/cards/')[1] ?? ''
                  const first = rest.charAt(0).toLowerCase()
                  const bucket = CARDS_MISC_BUCKETS.find(([lo, hi]) => first >= lo && first <= hi)
                  return bucket ? `cards-misc-${bucket[0]}${bucket[1]}` : 'cards-misc'
                }
                const sourceChunkRules = [
                  // Specific card registry files first (most specific matches first)
                  ['card-registry', ['/src/components/cards/cardRegistry.ts']],
                  ['card-registry-data', ['/src/config/cards/', '/src/components/cards/cardMetadata.ts', '/src/components/cards/cardDescriptors.registry.ts']],
                  // Auth components (Login/AuthCallback eagerly imported in lazyRoutes)
                  ['auth-components', ['/src/components/auth/']],
                  // Split page components into separate chunks by feature area (before general dashboard/layout)
                  ['pages-admin', ['/src/components/cluster-admin/', '/src/components/settings/', '/src/components/namespaces/']],
                  ['pages-workloads', ['/src/components/workloads/', '/src/components/pods/', '/src/components/deployments/', '/src/components/compute/', '/src/components/nodes/']],
                  ['pages-network', ['/src/components/services/', '/src/components/network/', '/src/components/storage/']],
                  ['pages-security', ['/src/components/security/', '/src/components/compliance/', '/src/components/data-compliance/']],
                  ['pages-platform', ['/src/components/gitops/', '/src/components/cicd/', '/src/components/operators/', '/src/components/helm/']],
                  ['pages-aiml', ['/src/components/aiml/', '/src/components/aiagents/', '/src/components/llmd-benchmarks/']],
                  ['pages-misc', ['/src/components/alerts/', '/src/components/cost/', '/src/components/events/', '/src/components/logs/', '/src/components/deploy/', '/src/components/gpu/', '/src/components/arcade/', '/src/components/marketplace/', '/src/components/clusters/']],
                  // Split card components into domain-specific chunks (after card-registry rules, before dashboard)
                  ['cards-gpu', ['/src/components/cards/GPU', '/src/components/cards/ProactiveGPUNodeHealthMonitor']],
                  ['cards-gitops', ['/src/components/cards/ArgoCD', '/src/components/cards/GitOpsDrift', '/src/components/cards/flux_status/', '/src/components/cards/deploy/', '/src/components/cards/deploy-bundle', '/src/components/cards/cardRegistry.gitops']],
                  ['cards-observability', ['/src/components/cards/otel_status/', '/src/components/cards/jaeger_status/', '/src/components/cards/cortex_status/', '/src/components/cards/thanos_status/', '/src/components/cards/fluentd_status/', '/src/components/cards/longhorn_status/', '/src/components/cards/rook_status/', '/src/components/cards/cardRegistry.observability']],
                  ['cards-security', ['/src/components/cards/kyverno/', '/src/components/cards/opa/', '/src/components/cards/trivy/', '/src/components/cards/kubescape/', '/src/components/cards/spiffe_status/', '/src/components/cards/spire_status/', '/src/components/cards/keycloak_status/', '/src/components/cards/compliance/', '/src/components/cards/intoto_supply_chain/', '/src/components/cards/cardRegistry.security', '/src/components/cards/cardRegistry.compliance']],
                  // Split the largest cards-aiml subfolder (65 files) out to reduce the 328KB chunk.
                  // The llmd folder later grew past 300KB again (409KB, issue #25883) because the
                  // framer-motion modules its cards import had no second consumer to share them
                  // with, so rolldown inlined them here. Split it into the two independent card
                  // families it actually contains: monitoring (flow/KV-cache/EPP/PD/insights) and
                  // the benchmark dashboard. Both families import framer-motion, so the motion
                  // modules become shared by two chunks and materialize as motion-vendor instead
                  // of riding along with either family.
                  ['cards-aiml-llmd-monitor', [
                    '/src/components/cards/llmd/LLMdFlow', '/src/components/cards/llmd/KVCacheMonitor',
                    '/src/components/cards/llmd/EPPRouting', '/src/components/cards/llmd/EPPHealthCard',
                    '/src/components/cards/llmd/ModelEndpointHealthCard', '/src/components/cards/llmd/PDDisaggregation',
                    '/src/components/cards/llmd/LLMdAIInsights', '/src/components/cards/llmd/LLMdConfigurator',
                    '/src/components/cards/llmd/StackSelector', '/src/components/cards/llmd/shared/',
                    '/src/components/cards/llmd/epp-routing/', '/src/components/cards/llmd/monitor.ts',
                  ]],
                  ['cards-aiml-llmd-bench', [
                    '/src/components/cards/llmd/NightlyE2E', '/src/components/cards/llmd/nightlyE2E.constants',
                    '/src/components/cards/llmd/Benchmark', '/src/components/cards/llmd/ParetoFrontier',
                    '/src/components/cards/llmd/useParetoFrontierChartOption', '/src/components/cards/llmd/HardwareLeaderboard',
                    '/src/components/cards/llmd/LatencyBreakdown', '/src/components/cards/llmd/ThroughputComparison',
                    '/src/components/cards/llmd/PerformanceTimeline', '/src/components/cards/llmd/ResourceUtilization',
                    '/src/components/cards/llmd/bench.ts',
                  ]],
                  ['cards-aiml-llmd', ['/src/components/cards/llmd/']],
                  ['cards-aiml', ['/src/components/cards/kuberay_fleet/', '/src/components/cards/kserve_status/', '/src/components/cards/kagent/', '/src/components/cards/kagenti/', '/src/components/cards/cardRegistry.ai']],
                  ['cards-quantum', ['/src/components/cards/quantum/', '/src/components/cards/cardRegistry.quantum']],
                  ['cards-networking', ['/src/components/cards/cilium_status/', '/src/components/cards/linkerd_status/', '/src/components/cards/envoy_status/', '/src/components/cards/contour_status/', '/src/components/cards/cni_status/', '/src/components/cards/coredns_status/', '/src/components/cards/nats_status/', '/src/components/cards/grpc_status/']],
                  ['cards-platform', ['/src/components/cards/crossplane-status/', '/src/components/cards/knative_status/', '/src/components/cards/keda_status/', '/src/components/cards/dapr_status/', '/src/components/cards/kubevela_status/', '/src/components/cards/harbor_status/', '/src/components/cards/strimzi_status/', '/src/components/cards/volcano_status/', '/src/components/cards/openkruise_status/', '/src/components/cards/cardRegistry.platform']],
                  // Further split cards-misc into granular chunks to reduce 2.5M bundle
                  ['cards-storage', ['/src/components/cards/cubefs_status/', '/src/components/cards/dragonfly_status/', '/src/components/cards/fluid_status/', '/src/components/cards/tikv_status/', '/src/components/cards/vitess_status/', '/src/components/cards/trino_gateway/']],
                  ['cards-runtime', ['/src/components/cards/containerd_status/', '/src/components/cards/crio_status/', '/src/components/cards/flatcar_status/', '/src/components/cards/lima_status/', '/src/components/cards/wasmcloud_status/']],
                  ['cards-devops', ['/src/components/cards/buildpacks-status/', '/src/components/cards/chaos_mesh_status/', '/src/components/cards/cloud_custodian_status/', '/src/components/cards/cloudevents_status/', '/src/components/cards/console-missions/', '/src/components/cards/pipelines/']],
                  ['cards-monitoring', ['/src/components/cards/slo_compliance/', '/src/components/cards/workload-detection/', '/src/components/cards/workload-monitor/', '/src/components/cards/change_timeline/', '/src/components/cards/failover_timeline/']],
                  ['cards-data', ['/src/components/cards/artifact_hub_status/', '/src/components/cards/backstage_status/', '/src/components/cards/rss/', '/src/components/cards/weather/', '/src/components/cards/insights/']],
                  ['cards-security-extra', ['/src/components/cards/openfga_status/', '/src/components/cards/openfeature_status/', '/src/components/cards/tuf_status/']],
                  // Split cards-platform-extra (632K) into separate chunks by library
                  // Split the 3 heaviest Drasi files (~1.6K of 3.4K lines) out to reduce the 564KB chunk
                  ['cards-drasi-graph', ['/src/components/cards/drasi/DrasiReactiveGraph.tsx', '/src/components/cards/drasi/DrasiReactiveGraphSections.tsx', '/src/components/cards/drasi/DrasiModals.tsx']],
                  // Further split drasi to reduce remaining 564KB chunk
                  ['cards-drasi-topology', ['/src/components/cards/DrasiTopology', '/src/components/cards/drasi/DrasiTopology']],
                  ['cards-drasi-pipelines', ['/src/components/cards/DrasiPipelineHealth', '/src/components/cards/DrasiPipelines', '/src/components/cards/drasi/DrasiPipelineHealth', '/src/components/cards/drasi/DrasiPipelines']],
                  // Split the CodeMirror editor wrapper out of the drasi catch-all to reduce the 548KB chunk
                  // DrasiQueryEditor carries the cypher StreamLanguage + one-dark theme so they stay out of
                  // cards-drasi-config (381KB -> under 300KB, issue #25883).
                  ['cards-drasi-editor', ['/src/components/cards/drasi/CodeMirrorEditor.tsx', '/src/components/cards/drasi/LazyCodeMirror.tsx', '/src/components/cards/drasi/DrasiQueryEditor.tsx']],
                  // Split render-helper and data/type modules out of the drasi catch-all to reduce the 460KB chunk
                  ['cards-drasi-render', ['/src/components/cards/drasi/DrasiNodeCard.tsx', '/src/components/cards/drasi/DrasiFlowLine.tsx', '/src/components/cards/drasi/DrasiResultsTable.tsx', '/src/components/cards/drasi/DrasiStreamSamples.tsx', '/src/components/cards/drasi/DrasiReactiveGraph.geometry.ts', '/src/components/cards/drasi/DrasiReactiveGraph.state.ts']],
                  ['cards-drasi-data', ['/src/components/cards/drasi/DrasiDemoData.ts', '/src/components/cards/drasi/DrasiTypes.ts', '/src/components/cards/drasi/DrasiConstants.ts', '/src/components/cards/drasi/DrasiFlowUtils.ts', '/src/components/cards/drasi/DrasiReactiveGraph.utils.ts', '/src/components/cards/drasi/DrasiReactiveGraph.constants.ts']],
                  // Split config/connection modals and pipeline canvas out of the drasi catch-all to get it under 300KB
                  ['cards-drasi-config', ['/src/components/cards/drasi/DrasiConfigModals.tsx', '/src/components/cards/drasi/DrasiConnectionsModal.tsx', '/src/components/cards/drasi/DrasiPipelineCanvas.tsx', '/src/components/cards/drasi/DrasiModalShell.tsx']],
                  ['cards-drasi', ['/src/components/cards/drasi/', '/src/components/cards/DrasiPipelineHealth', '/src/components/cards/DrasiPipelines', '/src/components/cards/DrasiTopology']],
                  ['cards-karmada', ['/src/components/cards/karmada_status/', '/src/components/cards/openyurt_status/']],
                  ['cards-multitenancy', ['/src/components/cards/multi-tenancy/']],
                  ['cards-ui', ['/src/components/cards/gadget/', '/src/components/cards/card-wrapper/', '/src/components/cards/cluster-resource-tree/']],
                  ['cards-shared', ['/src/components/cards/shared/']],
                  // Split root-level card files (278 files → 1.3M cards-misc) into domain chunks
                  ['cards-root-gpu', ['/src/components/cards/GPU', '/src/components/cards/EPPHealth', '/src/components/cards/ProactiveGPUNodeHealthMonitor']],
                  ['cards-root-gitops', ['/src/components/cards/ArgoCD', '/src/components/cards/GitOpsDrift', '/src/components/cards/KustomizationStatus', '/src/components/cards/HelmHistory', '/src/components/cards/HelmReleaseStatus', '/src/components/cards/HelmValuesDiff']],
                  ['cards-root-security', ['/src/components/cards/AdmissionWebhooks', '/src/components/cards/ComplianceCards', '/src/components/cards/ComplianceDrift', '/src/components/cards/CrossClusterPolicyComparison', '/src/components/cards/DataCompliance', '/src/components/cards/EnterpriseComplianceCards', '/src/components/cards/FleetComplianceHeatmap', '/src/components/cards/ISO27001Audit', '/src/components/cards/KyvernoPolicies', '/src/components/cards/OPAPolicies', '/src/components/cards/RBACExplorer', '/src/components/cards/RecommendedPolicies', '/src/components/cards/RuntimeAttestationCard', '/src/components/cards/SecurityIssues', '/src/components/cards/TrestleScan']],
                  ['cards-root-aiml', ['/src/components/cards/AgenticDetectionRuns', '/src/components/cards/CardChat', '/src/components/cards/KagentAgentListCard', '/src/components/cards/KagentStatusCard', '/src/components/cards/KagentiStatusCard', '/src/components/cards/KubeBert', '/src/components/cards/Kubectl', '/src/components/cards/PredictiveHealth']],
                  ['cards-root-cluster', ['/src/components/cards/ClusterChangelog', '/src/components/cards/ClusterComparison', '/src/components/cards/ClusterCosts', '/src/components/cards/ClusterDropZone', '/src/components/cards/ClusterFocus', '/src/components/cards/ClusterGroups', '/src/components/cards/ClusterHealth', '/src/components/cards/ClusterLocations', '/src/components/cards/ClusterMetrics', '/src/components/cards/ClusterNetwork', '/src/components/cards/ProviderHealth', '/src/components/cards/AppStatus', '/src/components/cards/VClusterStatus', '/src/components/cards/OverlayComparison']],
                  ['cards-root-workloads', ['/src/components/cards/ComputeOverview', '/src/components/cards/DeploymentIssues', '/src/components/cards/DeploymentProgress', '/src/components/cards/DeploymentRiskScore', '/src/components/cards/DeploymentStatus', '/src/components/cards/NodeConditions', '/src/components/cards/NodeDebug', '/src/components/cards/PVCStatus', '/src/components/cards/PodHealthTrend', '/src/components/cards/PodIssues', '/src/components/cards/PodLogs', '/src/components/cards/ResourceCapacity', '/src/components/cards/ResourceMarshall', '/src/components/cards/ResourceTrend', '/src/components/cards/ResourceUsage', '/src/components/cards/StorageOverview', '/src/components/cards/TopPods', '/src/components/cards/UpgradeStatus', '/src/components/cards/WorkloadDeployment']],
                  ['cards-root-network', ['/src/components/cards/DNSHealth', '/src/components/cards/GatewayStatus', '/src/components/cards/NetworkOverview', '/src/components/cards/NetworkPolicyCoverage', '/src/components/cards/NetworkUtils', '/src/components/cards/ServiceExports', '/src/components/cards/ServiceImports', '/src/components/cards/ServiceStatus', '/src/components/cards/ServiceTopology']],
                  ['cards-root-platform', ['/src/components/cards/ACMM', '/src/components/cards/CRDHealth', '/src/components/cards/ChartVersions', '/src/components/cards/ControlPlaneHealth', '/src/components/cards/EtcdStatus', '/src/components/cards/HardwareHealth', '/src/components/cards/KubecostOverview', '/src/components/cards/MaintenanceWindows', '/src/components/cards/OpenCostOverview', '/src/components/cards/OperatorStatus', '/src/components/cards/OperatorSubscriptions']],
                  ['cards-root-events', ['/src/components/cards/ActiveAlerts', '/src/components/cards/AlertListItem', '/src/components/cards/AlertRules', '/src/components/cards/EventStream', '/src/components/cards/EventSummary', '/src/components/cards/EventsTimeline', '/src/components/cards/Namespace', '/src/components/cards/NotificationVerifyIndicator', '/src/components/cards/RecentEvents', '/src/components/cards/WarningEvents', '/src/components/cards/QuotaHeatmap']],
                  ['cards-root-games', ['/src/components/cards/Checkers', '/src/components/cards/ContainerTetris', '/src/components/cards/FlappyPod', '/src/components/cards/Game2048', '/src/components/cards/KubeChess', '/src/components/cards/KubeDoom', '/src/components/cards/KubeGalaga', '/src/components/cards/KubeKart', '/src/components/cards/KubeKong', '/src/components/cards/KubeMan', '/src/components/cards/KubePong', '/src/components/cards/KubeSnake', '/src/components/cards/Kubedle', '/src/components/cards/MatchGame', '/src/components/cards/MissileCommand', '/src/components/cards/NodeInvaders', '/src/components/cards/PodBrothers', '/src/components/cards/PodCrosser', '/src/components/cards/PodPitfall', '/src/components/cards/PodSweeper', '/src/components/cards/Solitaire', '/src/components/cards/SudokuGame', '/src/components/cards/MobileBrowser']],
                  ['cards-root-github', ['/src/components/cards/GitHubActivity', '/src/components/cards/IssueActivityChart', '/src/components/cards/QualityDashboard', '/src/components/cards/StockMarketTicker']],
                  ['cards-misc', ['/src/components/cards/']],
                  // Split drilldown into modal and views to reduce 468KB chunk
                  ['drilldown-modal', ['/src/components/drilldown/DrillDownModal']],
                  // Split drilldown-views (460K) into domain groups; shared .parts helpers get their own chunk
                  ['drilldown-parts', ['/src/components/drilldown/views/ServiceDrillDown.parts', '/src/components/drilldown/views/SecretDrillDown.parts', '/src/components/drilldown/views/DriftDrillDown.layout', '/src/components/drilldown/views/DriftDrillDown.overview', '/src/components/drilldown/views/DriftDrillDown.changes', '/src/components/drilldown/views/DriftDrillDown.ai', '/src/components/drilldown/views/ResourcesDrillDown.parts', '/src/components/drilldown/views/ComplianceDrillDown.parts', '/src/components/drilldown/views/ConfigMapDrillDown.parts']],
                  ['drilldown-k8s', ['/src/components/drilldown/views/PodDrillDown', '/src/components/drilldown/views/pod-drilldown/', '/src/components/drilldown/views/NodeDrillDown', '/src/components/drilldown/views/DeploymentDrillDown', '/src/components/drilldown/views/ReplicaSetDrillDown', '/src/components/drilldown/views/ServiceDrillDown', '/src/components/drilldown/views/PVCDrillDown', '/src/components/drilldown/views/NamespaceDrillDown', '/src/components/drilldown/views/ConfigMapDrillDown', '/src/components/drilldown/views/SecretDrillDown', '/src/components/drilldown/views/ServiceAccountDrillDown', '/src/components/drilldown/views/ResourcesDrillDown']],
                  ['drilldown-gitops', ['/src/components/drilldown/views/ArgoAppDrillDown', '/src/components/drilldown/views/KustomizationDrillDown', '/src/components/drilldown/views/DriftDrillDown', '/src/components/drilldown/views/HelmReleaseDrillDown', '/src/components/drilldown/views/BuildpackDrillDown', '/src/components/drilldown/views/CRDDrillDown', '/src/components/drilldown/views/OperatorDrillDown']],
                  ['drilldown-security', ['/src/components/drilldown/views/PolicyDrillDown', '/src/components/drilldown/views/AttestationDrillDown', '/src/components/drilldown/views/RBACDrillDown', '/src/components/drilldown/views/ComplianceDrillDown']],
                  ['drilldown-views', ['/src/components/drilldown/']],
                  // Split dashboard into separate chunks to reduce bundle size
                  ['dashboard-custom', ['/src/components/dashboard/CustomDashboard']],
                  ['dashboard-mini', ['/src/components/dashboard/MiniDashboard']],
                  ['dashboard-main', ['/src/components/dashboard/Dashboard.tsx']],
                  ['dashboard-unified', ['/src/lib/unified/dashboard/']],
                  ['dashboard-lib', ['/src/lib/dashboards/']],
                  // Dashboard dir (172 files, 1.9M source) had no catch-all and fell through
                  // into the 6.1M app-routes chunk. Split into domain sub-chunks.
                  ['dashboard-customizer', ['/src/components/dashboard/customizer/']],
                  ['dashboard-custom-grid', ['/src/components/dashboard/customDashboard/']],
                  ['dashboard-card-factory', ['/src/components/dashboard/CardFactory', '/src/components/dashboard/cardFactory', '/src/components/dashboard/StatBlockFactory', '/src/components/dashboard/statBlockFactoryModal', '/src/components/dashboard/useStatBlockFactoryModal']],
                  ['dashboard-add-card', ['/src/components/dashboard/AddCard', '/src/components/dashboard/addCardModal']],
                  ['dashboard-configure-card', ['/src/components/dashboard/ConfigureCard']],
                  ['dashboard-shared', ['/src/components/dashboard/shared/']],
                  ['dashboard-components', ['/src/components/dashboard/']],
                  // lib/unified/card tree (38 files, 446K source) had no catch-all.
                  ['unified-card-viz', ['/src/lib/unified/card/visualizations/']],
                  ['unified-card', ['/src/lib/unified/card/']],
                  ['unified-misc', ['/src/lib/unified/stats/', '/src/lib/unified/demo/', '/src/lib/unified/registerHooks']],
                  // Split layout-shell into smaller chunks to reduce 396KB chunk
                  ['layout-header', ['/src/components/layout/Header', '/src/components/layout/Sidebar.tsx']],
                  ['layout-sidebar-customizer', ['/src/components/layout/SidebarCustomizer', '/src/components/layout/sidebar-customizer/']],
                  ['layout-navbar', ['/src/components/layout/navbar/']],
                  ['layout-mission-chat', ['/src/components/layout/mission-sidebar/mission-chat/']],
                  // Further split mission-sidebar to reduce 320KB chunk
                  ['layout-mission-sidebar-dialogs', ['/src/components/layout/mission-sidebar/MissionSidebarDialogs', '/src/components/layout/mission-sidebar/MissionSidebarContainer.dialogs']],
                  ['layout-mission-sidebar-expanded', ['/src/components/layout/mission-sidebar/MissionSidebarExpanded', '/src/components/layout/mission-sidebar/MissionSidebarContainer.parts', '/src/components/layout/mission-sidebar/MissionSidebarDashboard']],
                  ['layout-mission-sidebar', ['/src/components/layout/mission-sidebar/']],
                  ['layout-components', ['/src/components/layout/']],
                  ['auth-core', ['/src/lib/auth']],
                  ['contexts-providers', ['/src/contexts/']],
                  ['hooks-data', ['/src/hooks/']],
                  ['lib-cache', ['/src/lib/cache/']],
                  ['lib-utils', ['/src/lib/utils', '/src/lib/cn.ts', '/src/lib/constants.ts']],
                  ['theme-system', ['/src/hooks/useTheme', '/src/hooks/useBranding']],
                  // Source dirs with no rule fell through into app-routes (5.6M). Give the
                  // largest unmatched components/lib/config trees their own chunks.
                  // Split mission-control out of feature-missions to reduce the 436KB chunk
                  ['feature-mission-control', ['/src/components/mission-control/']],
                  ['feature-missions', ['/src/components/missions/', '/src/lib/missions/']],
                  ['feature-stellar', ['/src/components/stellar/']],
                  ['feature-agent', ['/src/components/agent/', '/src/components/widgets/', '/src/components/modals/', '/src/lib/widgets/', '/src/lib/modals/']],
                  ['feature-feedback', ['/src/components/feedback/', '/src/components/rewards/', '/src/components/updates/', '/src/components/teams/']],
                  ['feature-onboarding', ['/src/components/setup/', '/src/components/landing/', '/src/components/onboarding/', '/src/components/enterprise/', '/src/components/acmm/', '/src/components/rbac/', '/src/components/widget/']],
                  // Keep the lazy login globe out of the eagerly shared UI chunk.
                  ['animation-globe', ['/src/components/animations/globe/']],
                  ['ui-primitives', ['/src/components/ui/', '/src/components/animations/', '/src/components/charts/']],
                  ['lib-cards', ['/src/lib/cards/', '/src/lib/dynamic-cards/']],
                  ['lib-demo', ['/src/lib/demo/']],
                  ['lib-themes', ['/src/lib/themes/']],
                  ['config-dashboards', ['/src/config/dashboards/']],
                  // More lib/ trees with no rule that fell through into the 1.1M app-routes chunk.
                  // MSW handlers are only reached via the dynamic import('./mocks/browser') in main.tsx.
                  ['msw-handlers', ['/src/mocks/browser', '/src/mocks/handlers']],
                  ['lib-acmm', ['/src/lib/acmm/']],
                  ['lib-llmd', ['/src/lib/llmd/']],
                  ['lib-insights', ['/src/lib/insights/', '/src/lib/runbooks/']],
                  // Pages are route-level lazy imports; app-pages is split per page below so
                  // each route only downloads its own page code (was a single 3.2M chunk).
                  ['app-pages', ['/src/pages/']],
                  // Split app shell to reduce massive 5.5M app-routes chunk
                  ['app-router', ['/src/components/router/', '/src/lib/router/']],
                  ['app-routes-lazy', ['/src/routes/lazyRoutes']],
                  ['app-routes-config', ['/src/routes/AppRoutes']],
                  ['app-routes', ['/src/App.tsx']],
                  ['app-shell', ['/src/hooks/usePersistedSettings']],
                  // Only i18n.ts + the eagerly-bundled English locale files share this
                  // chunk. Other languages are dynamically imported from i18n.ts
                  // (see ensureLanguageLoaded) and must NOT get this same manual
                  // chunk name, otherwise Rollup merges them all into one eager
                  // chunk and defeats the lazy-loading.
                  ['i18n-app', ['/src/lib/i18n.ts', '/src/locales/en/']],
                ] as const
                for (const [chunkName, needles] of sourceChunkRules) {
                  if (!needles.some(needle => id.includes(needle))) continue
                  if (chunkName === 'app-pages') return pageChunkName(id)
                  if (chunkName === 'cards-misc') return cardsMiscChunkName(id)
                  return chunkName
                }
                if (!id.includes('node_modules')) return null
                // React core (split scheduler separately to reduce main react bundle)
                if (id.includes('/scheduler/')) return 'react-scheduler-vendor'
                if (id.includes('/react-dom/client')) return 'react-dom-client-vendor'
                if (id.includes('/react-dom/')) return 'react-dom-vendor'
                if (id.includes('/react-router-dom/')) return 'react-router-dom-vendor'
                if (id.includes('/react-router/')) return 'react-router-vendor'
                if (id.includes('/react-reconciler/')) return 'react-reconciler-vendor'
                if (id.includes('/react/')) return 'react-vendor'
                // three.js ecosystem (split into smaller chunks to reduce three-core and three-drei)
                if (id.includes('/three-stdlib/')) return 'three-stdlib-vendor'
                if (id.includes('/@react-three/fiber/')) return 'three-fiber-vendor'
                // Split drei into sub-chunks to reduce 1012KB drei-core chunk
                if (id.includes('/@react-three/drei/') && id.includes('/core/shaders/')) return 'drei-shaders-vendor'
                if (id.includes('/@react-three/drei/') && id.includes('/core/Text3D')) return 'drei-text3d-vendor'
                if (id.includes('/@react-three/drei/') && id.includes('/core/environment/')) return 'drei-env-vendor'
                if (id.includes('/@react-three/drei/') && id.includes('/core/staging/')) return 'drei-staging-vendor'
                if (id.includes('/@react-three/drei/') && id.includes('/core/controls/')) return 'drei-controls-vendor'
                if (id.includes('/@react-three/drei/') && id.includes('/core/loaders/')) return 'drei-loaders-vendor'
                if (id.includes('/@react-three/drei/') && id.includes('/core/misc/')) return 'drei-misc-vendor'
                // Further split drei-core by additional subdirectories to reduce the 1012KB chunk
                if (id.includes('/@react-three/drei/') && id.includes('/core/materials/')) return 'drei-materials-vendor'
                if (id.includes('/@react-three/drei/') && id.includes('/core/abstractions/')) return 'drei-abstractions-vendor'
                if (id.includes('/@react-three/drei/') && id.includes('/core/gizmos/')) return 'drei-gizmos-vendor'
                if (id.includes('/@react-three/drei/') && id.includes('/core/shapes/')) return 'drei-shapes-vendor'
                if (id.includes('/@react-three/drei/') && id.includes('/core/cameras/')) return 'drei-cameras-vendor'
                if (id.includes('/@react-three/drei/') && id.includes('/core/helpers/')) return 'drei-helpers-core-vendor'
                if (id.includes('/@react-three/drei/') && id.includes('/core/portals/')) return 'drei-portals-vendor'
                if (id.includes('/@react-three/drei/') && id.includes('/core/')) return 'drei-core-vendor'
                if (id.includes('/@react-three/drei/') && id.includes('/web/')) return 'drei-web-vendor'
                if (id.includes('/@react-three/drei/')) return 'drei-helpers-vendor'
                if (id.includes('/@react-three/') || id.includes('/zustand/') || id.includes('/stats-gl/')) return 'three-react-vendor'
                // Split three.js core modules to reduce 708KB chunk
                if (id.includes('/three/build/three.module.js')) return 'three-core-vendor'
                if (id.includes('/three/src/math/')) return 'three-math-vendor'
                if (id.includes('/three/src/loaders/')) return 'three-loaders-vendor'
                if (id.includes('/three/')) return 'three-extras-vendor'
                // Chart libraries
                if (id.includes('/zrender/')) return 'zrender-vendor'
                if (id.includes('/echarts-for-react/')) return 'echarts-react-vendor'
                if (id.includes('/echarts/')) return 'echarts-vendor'
                if (id.includes('/framer-motion/')) return 'motion-vendor'
                // Terminal (split addons from core to reduce xterm-core 336KB chunk)
                if (id.includes('/@xterm/addon-fit/')) return 'xterm-addon-fit-vendor'
                if (id.includes('/@xterm/addon-web-links/')) return 'xterm-addon-links-vendor'
                if (id.includes('/@xterm/addon-')) return 'xterm-addon-vendor'
                // Further split xterm-core by internal modules to reduce 332KB chunk
                if (id.includes('/@xterm/xterm/') && id.includes('/common/')) return 'xterm-common-vendor'
                if (id.includes('/@xterm/xterm/') && id.includes('/browser/renderer/')) return 'xterm-renderer-vendor'
                if (id.includes('/@xterm/xterm/') && id.includes('/browser/')) return 'xterm-browser-vendor'
                if (id.includes('/@xterm/xterm/') && id.includes('/headless/')) return 'xterm-headless-vendor'
                if (id.includes('/@xterm/xterm/')) return 'xterm-core-vendor'
                if (id.includes('/@xterm/')) return 'xterm-vendor'
                // UI libraries
                if (id.includes('/lucide-react/')) return 'lucide-vendor'
                if (id.includes('/@dnd-kit/core/')) return 'dnd-core-vendor'
                if (id.includes('/@dnd-kit/sortable/')) return 'dnd-sortable-vendor'
                if (id.includes('/@dnd-kit/')) return 'dnd-vendor'
                if (
                  id.includes('/react-markdown/') ||
                  id.includes('/remark-') ||
                  id.includes('/rehype-') ||
                  id.includes('/micromark') ||
                  id.includes('/mdast-') ||
                  id.includes('/hast-') ||
                  id.includes('/unist-') ||
                  id.includes('/unified/') ||
                  id.includes('/bail/') ||
                  id.includes('/is-plain-obj/') ||
                  id.includes('/trough/') ||
                  id.includes('/vfile') ||
                  id.includes('/property-information') ||
                  id.includes('/zwitch') ||
                  id.includes('/stringify-entities') ||
                  id.includes('/ccount') ||
                  id.includes('/character-entities') ||
                  id.includes('/comma-separated-tokens') ||
                  id.includes('/space-separated-tokens') ||
                  id.includes('/decode-named-character-reference') ||
                  id.includes('/devlop') ||
                  id.includes('/estree-')
                ) return 'markdown-vendor'
                if (id.includes('/sucrase/')) return 'sucrase-vendor'
                if (id.includes('/@codemirror/legacy-modes/')) return 'codemirror-modes-vendor'
                if (id.includes('/@uiw/react-codemirror/')) return 'codemirror-react-vendor'
                if (id.includes('/@codemirror/') || id.includes('/codemirror/') || id.includes('/@lezer/')) return 'codemirror-core-vendor'
                if (id.includes('/i18next-browser-languagedetector/')) return 'i18n-detector-vendor'
                if (id.includes('/i18next') || id.includes('/react-i18next/')) return 'i18n-vendor'
                if (id.includes('/js-yaml/')) return 'yaml-vendor'
                if (id.includes('/dompurify/')) return 'sanitize-vendor'
                if (id.includes('/zod/')) return 'schema-vendor'
                if (id.includes('/@tanstack/react-virtual/')) return 'virtual-vendor'
                // Split date/time libraries
                if (id.includes('/date-fns/')) return 'date-vendor'
                if (id.includes('/dayjs/')) return 'dayjs-vendor'
                // Split utility libraries to reduce generic vendor chunk
                if (id.includes('/lodash/') || id.includes('/lodash-es/')) return 'lodash-vendor'
                if (id.includes('/axios/')) return 'axios-vendor'
                if (id.includes('/clsx/') || id.includes('/classnames/')) return 'classnames-vendor'
                if (id.includes('/uuid/')) return 'uuid-vendor'
                // Split state management
                if (id.includes('/jotai/')) return 'jotai-vendor'
                if (id.includes('/immer/')) return 'immer-vendor'
                // Split async utilities
                if (id.includes('/p-limit/') || id.includes('/p-queue/')) return 'async-vendor'
                // Split additional common large libraries to reduce generic vendor chunk
                if (id.includes('/@radix-ui/react-')) return 'radix-vendor'
                if (id.includes('/@radix-ui/')) return 'radix-primitives-vendor'
                if (id.includes('/@floating-ui/')) return 'floating-ui-vendor'
                if (id.includes('/@popperjs/')) return 'popper-vendor'
                if (id.includes('/react-virtualized/') || id.includes('/react-window/')) return 'virtualization-vendor'
                if (id.includes('/react-hook-form/')) return 'form-vendor'
                if (id.includes('/react-select/')) return 'select-vendor'
                if (id.includes('/monaco-editor/')) return 'monaco-vendor'
                if (id.includes('/prismjs/') || id.includes('/prism-react-renderer/')) return 'prism-vendor'
                if (id.includes('/highlight.js/')) return 'highlight-vendor'
                if (id.includes('/sql.js/') || id.includes('/@sqlite/')) return 'sqlite-vendor'
                if (id.includes('/kubernetes-client/') || id.includes('/@kubernetes/')) return 'k8s-client-vendor'
                // Split larger libraries that would otherwise dominate the generic
                // vendor chunk. Keep smaller utility packages in the shared `vendor`
                // catch-all so the `vendor-*.js` chunk (required by
                // check-vendor-safety.mjs) is always emitted with meaningful content.
                if (id.includes('/@opentelemetry/')) return 'otel-vendor'
                // Split @mswjs/interceptors out of msw-vendor to reduce the 408KB chunk
                if (id.includes('/@mswjs/interceptors/')) return 'msw-interceptors-vendor'
                // Further split msw-vendor (384KB) by browser vs node entry points
                if (id.includes('/msw/') && id.includes('/browser')) return 'msw-browser-vendor'
                if (id.includes('/msw/') && id.includes('/node')) return 'msw-node-vendor'
                if (id.includes('/msw/') || id.includes('/mswjs/')) return 'msw-vendor'
                if (id.includes('/@babel/') || id.includes('/babel-')) return 'babel-vendor'
                return 'vendor'
              },
            },
          ],
        },
      },
    },
    // Warn when any chunk exceeds 300 KB after minification, matching the
    // Auto-QA performance threshold so CI catches regressions early.
    chunkSizeWarningLimit: 300,
  },
  server: {
    port: 5174,
    strictPort: true, // Fail if port 5174 is already in use
    warmup: {
      // Pre-transform route and card modules on server start so navigation
      // doesn't pay the cold module-transform penalty.
      clientFiles: [
        // Route components (most-used routes first)
        './src/components/cluster-admin/ClusterAdmin.tsx',
        './src/components/dashboard/Dashboard.tsx',
        './src/components/dashboard/CustomDashboard.tsx',
        './src/components/clusters/Clusters.tsx',
        './src/components/events/Events.tsx',
        './src/components/workloads/Workloads.tsx',
        './src/components/compute/Compute.tsx',
        './src/components/nodes/Nodes.tsx',
        './src/components/deployments/Deployments.tsx',
        './src/components/pods/Pods.tsx',
        './src/components/services/Services.tsx',
        './src/components/storage/Storage.tsx',
        './src/components/network/Network.tsx',
        './src/components/security/Security.tsx',
        './src/components/gitops/GitOps.tsx',
        './src/components/alerts/Alerts.tsx',
        './src/components/cost/Cost.tsx',
        './src/components/compliance/Compliance.tsx',
        './src/components/operators/Operators.tsx',
        './src/components/helm/HelmReleases.tsx',
        './src/components/gpu/GPUReservations.tsx',
        './src/components/data-compliance/DataCompliance.tsx',
        './src/components/logs/Logs.tsx',
        './src/components/deploy/Deploy.tsx',
        './src/components/aiml/AIML.tsx',
        './src/components/aiagents/AIAgents.tsx',
        './src/components/cicd/CICD.tsx',
        './src/components/arcade/Arcade.tsx',
        './src/components/marketplace/Marketplace.tsx',
        './src/components/llmd-benchmarks/LLMdBenchmarks.tsx',
        './src/components/settings/Settings.tsx',
        './src/components/namespaces/NamespaceManager.tsx',
        // Card registries and bundles
        './src/components/cards/cardRegistry.ts',
        './src/components/cards/deploy-bundle.ts',
        './src/components/cards/llmd/monitor.ts',
        './src/components/cards/llmd/bench.ts',
        './src/components/cards/workload-detection/index.ts',
        './src/components/cards/workload-monitor/index.ts',
        './src/components/cards/kagenti/index.ts',
        './src/App.tsx',
      ],
    },
    proxy: (() => {
      // When the watchdog runs with TLS on port 8080, the backend listens
      // on BACKEND_LISTEN_PORT (default 8081) in plain HTTP. Proxy directly
      // to the backend to avoid "Client sent an HTTP request to an HTTPS server".
      const backendPort = process.env.BACKEND_LISTEN_PORT || '8081'
      const target = `http://localhost:${backendPort}`
      const wsTarget = `ws://localhost:${backendPort}`
      const opts = { target, changeOrigin: true }
      return {
        '/api': { ...opts },
        '/health': { ...opts },
        '/auth/github': { ...opts },
        '/auth/github/callback': { ...opts },
        '/auth/manifest/setup': { ...opts },
        '/auth/manifest/callback': { ...opts },
        '/auth/refresh': { ...opts },
        '/api/m': { ...opts },
        '/ws': { target: wsTarget, ws: true },
      }
    })(),
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    css: true,
    include: ['src/**/*.{test,spec}.{ts,tsx}', 'netlify/functions/**/__tests__/*.{test,spec}.{ts,tsx}', 'netlify/edge-functions/__tests__/*.{test,spec}.{ts,tsx}', 'harness/**/__tests__/*.{test,spec}.{ts,tsx}'],
    exclude: ['node_modules', 'e2e/**/*'],
    // Retry flaky tests up to 2 times in CI to reduce false-positive workflow failures (#11872)
    retry: process.env.CI ? 2 : 0,
    teardownTimeout: process.env.CI ? 120_000 : 10_000, // CI: increased from 60s to 120s for worker cleanup stability (#10436)
    // CI runners (2-core, 7GB) OOM with 600+ test files at full concurrency.
    // Use forks pool in CI so each test file runs in its own Node.js process;
    // heap is fully reclaimed between files, preventing the incremental V8
    // heap growth that caused OOM kills under the threads pool (#22354, #21169).
    // maxWorkers/minWorkers cap threads pool concurrency; poolOptions.forks.maxForks
    // caps forks pool concurrency. Both must be set to 1 so that neither pool
    // exceeds the single-worker budget in CI (#20007).
    pool: process.env.CI ? 'forks' : undefined,
    maxWorkers: process.env.CI ? 1 : undefined,
    minWorkers: process.env.CI ? 1 : undefined,
    poolOptions: process.env.CI ? {
      forks: { maxForks: 1, minForks: 1 },
      threads: { maxThreads: 1, minThreads: 1 },
    } : undefined,
    // isolate: true ensures each test file runs in its own subprocess with a clean global environment,
    // preventing vi.stubGlobal() cross-contamination between files (#20256).
    // Note: A prior attempt to disable isolate in CI to work around worker OOM crashes with hundreds of
    // split chunks (#21083) caused 1598 test failures (#21284) from cross-file mock/global leakage —
    // 143 test files use vi.stubGlobal, many at module scope, and vi.unstubAllGlobals() in setup.ts's
    // afterAll runs only once per worker (end of shard) when isolate is false, not once per file.
    // Restoring isolate:true unconditionally to keep the test suite green; the OOM issue must be
    // addressed via a different mechanism (chunk-splitting tuning or memory bump) rather than by
    // sacrificing test isolation.
    isolate: true,
    coverage: {
      provider: 'v8',
      // Disable coverage.all to prevent force-importing source files that trigger
      // mock validation errors in sharded runs. When all:true (Vitest default),
      // every file matching `include` is imported for coverage measurement — if a
      // test mocks lib/api without all exports, the force-import of a file that
      // uses authFetch throws "No export is defined on the mock". (#20382)
      // Note: Because all:false is set, sharded CI runs (coverage-hourly.yml) rely on
      // all 12 shards completing. If a shard fails or times out, missing shard artifacts
      // will cause an artificial drop in merged project coverage (#22273).
      all: false,
      reporter: ['text', 'json', 'json-summary', 'html'],
      include: [
        'src/hooks/**',
        'src/lib/**',
        'src/contexts/**',
        'src/services/**',
        'src/utils/**',
        'src/components/animations/**',
        'src/components/modals/**',
        'src/components/missions/**',
        'src/components/widgets/**',
        'src/components/updates/**',
        'src/components/charts/**',
        'src/components/dashboard/customizer/**',
        'src/components/dashboard/shared/cardCatalog.ts',
        'src/components/dashboard/shared/CardPreview.tsx',
        // First staged addition from `src/components/cards/**` (#23320's
        // follow-up list didn't cover this directory): a small, fully-tested
        // subdirectory, added narrowly rather than the whole (much larger,
        // partially-untested) `cards/**` tree to avoid a surprise gate drop.
        'src/components/cards/workload-import/**',
      ],
      exclude: [
        'node_modules/',
        'e2e/',
        'src/test/',
        '**/*.test.{ts,tsx}',
        '**/*.spec.{ts,tsx}',
        // Dev/QA harness pages: not user-facing production code; exclude from
        // coverage denominators so they don't skew the pages coverage ratio.
        'src/pages/*PerfTest.tsx',
        'src/pages/UnifiedCardTest.tsx',
        'src/pages/UnifiedDashboardTest.tsx',
        'src/pages/UnifiedStatsTest.tsx',
        '**/*.d.ts',
        '**/*.md',
        '**/demo*Data*.{ts,tsx}',
        '**/icons.{ts,tsx}',
        // Barrel re-export files: V8 cannot count ESM re-export bindings as
        // executable lines. These files contain only `export { } from` or
        // `export * from` statements with no executable logic — excluding them
        // prevents structurally-uncoverable lines from dragging down the metric.
        'src/lib/analytics.ts',
        'src/hooks/useMCP.ts',
        'src/hooks/useCachedKeda.ts',
        // lib/demo barrel re-exports: each of these is a thin `export { } from`
        // wrapper pointing at the card-level demoData. V8 cannot mark ESM
        // re-export bindings as covered even when tests import them — same issue
        // as src/lib/analytics.ts. Exclude to prevent 0% drag.
        'src/lib/demo/chaos_mesh.ts',
        'src/lib/demo/dapr.ts',
        'src/lib/demo/envoy.ts',
        'src/lib/demo/grpc.ts',
        'src/lib/demo/keda.ts',
        'src/lib/demo/kubevela.ts',
        'src/lib/demo/linkerd.ts',
        'src/lib/demo/openfeature.ts',
        'src/lib/demo/openfga.ts',
        'src/lib/demo/spiffe.ts',
        'src/lib/demo/strimzi.ts',
        'src/lib/demo/volcano.ts',
        'src/lib/demo/wasmcloud.ts',
        // Type-only files: pure TypeScript interfaces/types compile to no JS bytecode.
        'src/lib/cache/workerMessages.ts',
        'src/hooks/mcp/types.ts',
        // Dead code: not imported by any production module (app uses useMissions.tsx).
        'src/hooks/useMissions.provider.tsx',
      ],
      // Per-directory coverage floors are checked against merged shards by
      // scripts/check-merged-coverage.mjs in the Coverage Suite workflow.
      // Vitest thresholds here would instead evaluate each partial shard.
    },
  },
}))
