import { useState, useRef, useEffect } from 'react'
import {
  ExternalLink, Cpu, Layers, AlertCircle, Play, Pause, RefreshCw,
  ChevronDown, Server, Activity, Network, Box
} from 'lucide-react'
import { CardClusterFilter, CardSearchInput } from '../../../lib/cards/CardComponents'
import { Skeleton } from '../../ui/Skeleton'
import { CardControls } from '../../ui/CardControls'
import { RefreshIndicator } from '../../ui/RefreshIndicator'
import { StatusBadge } from '../../ui/StatusBadge'
import { Pagination } from '../../ui/Pagination'
import { useCardData, commonComparators } from '../../../lib/cards/cardHooks'
import type { SortDirection } from '../../../lib/cards/cardHooks'
import { useCachedLLMdServers, useCachedGPUNodes } from '../../../hooks/useCachedData'
import type { LLMdServer, LLMdComponentType } from '../../../hooks/useLLMd'
import { useLLMdClusters } from './shared'
import { useClusters } from '../../../hooks/useMCP'
import { useTranslation } from 'react-i18next'
import { useCardLoadingState } from '../CardDataContext'

interface LLMInferenceProps {
  config?: Record<string, unknown>
}

type LLMdSortByOption = 'name' | 'status' | 'namespace' | 'type' | 'component'

const LLMD_SORT_OPTIONS = [
  { value: 'status' as const, label: 'Status' },
  { value: 'name' as const, label: 'Name' },
  { value: 'namespace' as const, label: 'Namespace' },
  { value: 'type' as const, label: 'Type' },
  { value: 'component' as const, label: 'Component' },
]

const COMPONENT_FILTERS: { value: LLMdComponentType | 'all' | 'autoscale', label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'model', label: 'Models' },
  { value: 'epp', label: 'EPP' },
  { value: 'gateway', label: 'Gateway' },
  { value: 'prometheus', label: 'Prometheus' },
  { value: 'autoscale', label: 'Auto-scale' },
]

export function LLMInference({ config: _config }: LLMInferenceProps) {
  const { t } = useTranslation('cards')
  // Dynamically discover LLM-d clusters instead of using static list
  const { deduplicatedClusters } = useClusters()
  const { nodes: gpuNodes } = useCachedGPUNodes()
  const gpuClusterNames = new Set(gpuNodes.map(n => n.cluster))
  const llmdClusters = useLLMdClusters(deduplicatedClusters, gpuClusterNames)

  const { servers, isLoading, isRefreshing, lastRefresh, refetch, isFailed, consecutiveFailures, isDemoFallback, error } = useCachedLLMdServers(llmdClusters)

  // Report loading state to CardWrapper for skeleton/refresh behavior
  const hasData = servers.length > 0
  useCardLoadingState({
    isLoading: isLoading && !hasData,
    isRefreshing,
    hasAnyData: hasData,
    isDemoData: isDemoFallback,
    isFailed,
    consecutiveFailures })

  // Card-specific component filter (not handled by useCardData)
  const [componentFilter, setComponentFilter] = useState<LLMdComponentType | 'all' | 'autoscale'>('all')
  const [showComponentFilter, setShowComponentFilter] = useState(false)
  const componentFilterRef = useRef<HTMLDivElement>(null)

  // Close component filter dropdown on click outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (componentFilterRef.current && !componentFilterRef.current.contains(event.target as Node)) {
        setShowComponentFilter(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  // Pre-filter by component type before passing to useCardData
  const componentFiltered = (() => {
    if (componentFilter === 'all') return servers
    if (componentFilter === 'autoscale') return servers.filter(s => s.hasAutoscaler)
    return servers.filter(s => s.componentType === componentFilter)
  })()

  const statusOrder: Record<string, number> = { running: 0, scaling: 1, stopped: 2, error: 3 }
  const componentOrder: Record<string, number> = { model: 0, epp: 1, gateway: 2, prometheus: 3, autoscaler: 4, other: 5 }

  const {
    items, allFilteredItems, totalItems, currentPage, totalPages, goToPage, needsPagination,
    itemsPerPage, setItemsPerPage, filters, sorting,
    containerRef,
    containerStyle } = useCardData<LLMdServer, LLMdSortByOption>(componentFiltered, {
    filter: {
      searchFields: ['name', 'namespace', 'cluster', 'status', 'componentType', 'type'] as (keyof LLMdServer)[],
      clusterField: 'cluster' as keyof LLMdServer,
      customPredicate: (s, q) => !!(s.model && s.model.toLowerCase().includes(q)),
      storageKey: 'llm-inference' },
    sort: {
      defaultField: 'status' as LLMdSortByOption,
      defaultDirection: 'asc' as SortDirection,
      comparators: {
        status: commonComparators.statusOrder<LLMdServer>('status', statusOrder),
        name: commonComparators.string<LLMdServer>('name'),
        namespace: commonComparators.string<LLMdServer>('namespace'),
        component: commonComparators.statusOrder<LLMdServer>('componentType', componentOrder),
        type: commonComparators.string<LLMdServer>('type') } },
    defaultLimit: 5 })

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'running':
        return <StatusBadge color="green" icon={<Play className="w-2.5 h-2.5" />}>Running</StatusBadge>
      case 'scaling':
        return <StatusBadge color="blue" icon={<RefreshCw className="w-2.5 h-2.5 animate-spin" />}>Scaling</StatusBadge>
      case 'stopped':
        return <StatusBadge color="gray" icon={<Pause className="w-2.5 h-2.5" />}>Stopped</StatusBadge>
      default:
        return <StatusBadge color="gray">{status}</StatusBadge>
    }
  }

  const getTypeBadge = (type: LLMdServer['type']) => {
    const colors: Record<string, string> = {
      'vllm': 'bg-purple-500/20 text-purple-400',
      'tgi': 'bg-blue-500/20 text-blue-400',
      'llm-d': 'bg-cyan-500/20 text-cyan-400',
      'triton': 'bg-green-500/20 text-green-400',
      'unknown': 'bg-gray-500/20 dark:bg-gray-400/20 text-muted-foreground' }
    return colors[type] || 'bg-gray-500/20 dark:bg-gray-400/20 text-muted-foreground'
  }

  const getTypeLabel = (type: LLMdServer['type']) => {
    const labels: Record<string, string> = {
      'vllm': 'vLLM',
      'tgi': 'TGI',
      'llm-d': 'llm-d',
      'triton': 'Triton',
      'unknown': 'Unknown' }
    return labels[type] || type
  }

  const getComponentBadge = (componentType: LLMdComponentType) => {
    const config: Record<LLMdComponentType, { bg: string, text: string, label: string }> = {
      'model': { bg: 'bg-purple-500/20', text: 'text-purple-400', label: 'Model' },
      'epp': { bg: 'bg-cyan-500/20', text: 'text-cyan-400', label: 'EPP' },
      'gateway': { bg: 'bg-blue-500/20', text: 'text-blue-400', label: 'Gateway' },
      'prometheus': { bg: 'bg-orange-500/20', text: 'text-orange-400', label: 'Prometheus' },
      'autoscaler': { bg: 'bg-yellow-500/20', text: 'text-yellow-400', label: 'Autoscaler' },
      'other': { bg: 'bg-gray-500/20 dark:bg-gray-400/20', text: 'text-muted-foreground', label: 'Other' } }
    return config[componentType] || config['other']
  }

  if (isLoading && !hasData) {
    return (
      <div className="space-y-3">
        <Skeleton variant="text" width={120} height={20} />
        <Skeleton variant="rounded" height={50} />
        <Skeleton variant="rounded" height={50} />
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col min-h-card">
      {/* Header controls — @container responsive */}
      <div className="flex flex-wrap @lg:flex-nowrap items-center justify-between gap-y-2 mb-4">
        <div className="flex items-center gap-2 @xs:flex-wrap">
          <RefreshIndicator
            isRefreshing={isRefreshing}
            lastUpdated={lastRefresh ? new Date(lastRefresh) : null}
            size="sm"
            showLabel={true}
            staleThresholdMinutes={5}
          />
          {filters.localClusterFilter.length > 0 && (
            <span className="flex items-center gap-1 text-xs text-muted-foreground bg-secondary/50 px-1.5 py-0.5 rounded">
              <Server className="w-3 h-3" />
              {filters.localClusterFilter.length}/{filters.availableClusters.length}
            </span>
          )}
          {componentFilter !== 'all' && (
            <span className="flex items-center gap-1 text-xs text-muted-foreground bg-secondary/50 px-1.5 py-0.5 rounded">
              <Box className="w-3 h-3" />
              {COMPONENT_FILTERS.find(f => f.value === componentFilter)?.label}
            </span>
          )}
          <StatusBadge color="purple">
            {allFilteredItems.filter(s => s.status === 'running').length} running
          </StatusBadge>
        </div>
        <div className="flex items-center gap-2 @xs:flex-wrap">
          {/* Component type filter */}
          <div ref={componentFilterRef} className="relative">
            <button
              onClick={() => setShowComponentFilter(!showComponentFilter)}
              className={`flex items-center gap-1 px-2 py-1 text-xs rounded-lg border transition-colors ${
                componentFilter !== 'all'
                  ? 'bg-cyan-500/20 border-cyan-500/30 text-cyan-400'
                  : 'bg-secondary border-border text-muted-foreground hover:text-foreground'
              }`}
              title="Filter by component type"
            >
              <Box className="w-3 h-3" />
              <ChevronDown className="w-3 h-3" />
            </button>
            {showComponentFilter && (
              <div className="absolute top-full right-0 mt-1 w-40 rounded-lg bg-card border border-border shadow-lg z-50"
                onKeyDown={(e) => {
                  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
                  e.preventDefault()
                  const items = e.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled])')
                  const idx = Array.from(items).indexOf(document.activeElement as HTMLElement)
                  if (e.key === 'ArrowDown') items[Math.min(idx + 1, items.length - 1)]?.focus()
                  else items[Math.max(idx - 1, 0)]?.focus()
                }}>
                <div className="p-1">
                  {COMPONENT_FILTERS.map(opt => (
                    <button
                      key={opt.value}
                      onClick={() => {
                        setComponentFilter(opt.value)
                        setShowComponentFilter(false)
                      }}
                      className={`w-full px-2 py-1.5 text-xs text-left rounded transition-colors ${
                        componentFilter === opt.value
                          ? 'bg-cyan-500/20 text-cyan-400'
                          : 'hover:bg-secondary text-foreground'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
          {/* Cluster filter */}
          <CardClusterFilter
            availableClusters={filters.availableClusters}
            selectedClusters={filters.localClusterFilter}
            onToggle={filters.toggleClusterFilter}
            onClear={filters.clearClusterFilter}
            isOpen={filters.showClusterFilter}
            setIsOpen={filters.setShowClusterFilter}
            containerRef={filters.clusterFilterRef}
            minClusters={1}
          />
          <CardControls
            limit={itemsPerPage}
            onLimitChange={setItemsPerPage}
            sortBy={sorting.sortBy}
            sortOptions={LLMD_SORT_OPTIONS}
            onSortChange={sorting.setSortBy}
            sortDirection={sorting.sortDirection}
            onSortDirectionChange={sorting.setSortDirection}
          />
        </div>
      </div>

      {/* Search input */}
      <CardSearchInput
        value={filters.search}
        onChange={filters.setSearch}
        placeholder="Search servers..."
        className="mb-2"
      />

      {/* Integration notice */}
      <div className="flex items-start gap-2 p-2 rounded-lg bg-purple-500/10 border border-purple-500/20 text-xs mb-4">
        <AlertCircle className="w-4 h-4 text-purple-400 shrink-0 mt-0.5" />
        <div>
          <p className="text-purple-400 font-medium">llm-d Inference Detection</p>
          <p className="text-muted-foreground">
            Auto-detects vLLM, TGI, LLM-d, and Triton inference servers.{' '}
            <a href="https://docs.vllm.ai/en/latest/getting_started/installation.html" target="_blank" rel="noopener noreferrer" className="text-purple-400 hover:underline inline-block py-2">
              vLLM docs <ExternalLink className="w-3 h-3 inline" />
            </a>
          </p>
        </div>
      </div>

      {/* Server list */}
      <div ref={containerRef} className="flex-1 overflow-y-auto space-y-2" style={containerStyle}>
        {items.length === 0 && hasData ? (
          <div className="flex items-center justify-center h-32 text-sm text-muted-foreground">
            {t('llmInference.noMatchingServers')}
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-32 text-muted-foreground">
            <Cpu className="w-8 h-8 mb-2 opacity-50" />
            <p className="text-sm">{error ? `Error: ${error}` : 'No inference servers found'}</p>
            <p className="text-xs">
              {isFailed ? `Failed after ${consecutiveFailures} attempts` : `Scanning ${llmdClusters.length} cluster${llmdClusters.length !== 1 ? 's' : ''}`}
            </p>
            {servers.length === 0 && !isLoading && !error && (
              <button onClick={() => refetch()} className="mt-2 text-xs text-purple-400 hover:underline">
                Retry
              </button>
            )}
          </div>
        ) : items.map((server) => {
          const compBadge = getComponentBadge(server.componentType)
          return (
            <div key={server.id} className="p-3 rounded-lg bg-secondary/30 hover:bg-secondary/50 transition-colors">
              <div className="flex flex-wrap items-center justify-between gap-y-2 mb-1">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-sm font-medium text-foreground truncate" title={server.name}>{server.name}</span>
                  {/* Component type badge */}
                  <span className={`text-xs px-1.5 py-0.5 rounded shrink-0 ${compBadge.bg} ${compBadge.text}`}>
                    {compBadge.label}
                  </span>
                  {/* Server type badge (vLLM, TGI, etc.) for model components */}
                  {server.componentType === 'model' && server.type !== 'unknown' && (
                    <span className={`text-xs px-1.5 py-0.5 rounded shrink-0 ${getTypeBadge(server.type)}`}>
                      {getTypeLabel(server.type)}
                    </span>
                  )}
                  {/* Autoscaler badge */}
                  {server.hasAutoscaler && (
                    <StatusBadge color="orange" className="shrink-0" title={server.autoscalerType === 'va' ? 'VariantAutoscaling' : server.autoscalerType === 'both' ? 'HPA + VariantAutoscaling' : 'HorizontalPodAutoscaler'}>
                      {server.autoscalerType === 'va' ? 'VA' : server.autoscalerType === 'both' ? 'HPA+VA' : 'HPA'}
                    </StatusBadge>
                  )}
                </div>
                {getStatusBadge(server.status)}
              </div>
              <div className="flex items-center gap-2 text-xs mb-2">
                <span className="px-1.5 py-0.5 rounded bg-secondary text-muted-foreground">{server.namespace}</span>
                <span className="text-muted-foreground/60">on {server.cluster}</span>
                {/* Gateway status indicator */}
                {server.gatewayStatus && (
                  <span
                    className={`flex items-center gap-1 px-1.5 py-0.5 rounded ${
                      server.gatewayStatus === 'running'
                        ? 'bg-blue-500/20 text-blue-400'
                        : 'bg-gray-500/20 dark:bg-gray-400/20 text-muted-foreground'
                    }`}
                    title={`Gateway (${server.gatewayType || 'envoy'}): ${server.gatewayStatus}`}
                  >
                    <Network className="w-3 h-3" />
                    {server.gatewayType === 'istio' ? 'Istio' : server.gatewayType === 'kgateway' ? 'KGateway' : 'GW'}
                  </span>
                )}
                {/* Prometheus status indicator */}
                {server.prometheusStatus && (
                  <span
                    className={`flex items-center gap-1 px-1.5 py-0.5 rounded ${
                      server.prometheusStatus === 'running'
                        ? 'bg-orange-500/20 text-orange-400'
                        : 'bg-gray-500/20 dark:bg-gray-400/20 text-muted-foreground'
                    }`}
                    title={`Prometheus: ${server.prometheusStatus}`}
                  >
                    <Activity className="w-3 h-3" />
                    Prom
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-y-2 text-xs text-muted-foreground">
                <div className="flex items-center gap-3">
                  {server.componentType === 'model' && (
                    <span className="flex items-center gap-1"><Layers className="w-3 h-3" /> {server.model}</span>
                  )}
                  {server.gpu && server.gpuCount && (
                    <span className="flex items-center gap-1"><Cpu className="w-3 h-3" /> {server.gpuCount}x {server.gpu}</span>
                  )}
                </div>
                <span className="text-muted-foreground/60">{server.readyReplicas}/{server.replicas} replicas</span>
              </div>
            </div>
          )
        })}
      </div>

      {/* Pagination */}
      {needsPagination && itemsPerPage !== 'unlimited' && (
        <div className="pt-2 border-t border-border/50 mt-2">
          <Pagination
            currentPage={currentPage}
            totalPages={totalPages}
            totalItems={totalItems}
            itemsPerPage={typeof itemsPerPage === 'number' ? itemsPerPage : 100}
            onPageChange={goToPage}
            showItemsPerPage={false}
          />
        </div>
      )}
    </div>
  )
}
