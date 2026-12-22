import { AlertCircle, Server } from 'lucide-react'
import { useCallback, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useClusters, useServices } from '../../hooks/useMCP'
import { useIngresses } from '../../hooks/mcp/networking'
import { ROUTES } from '../../config/routes'
import { useGlobalFilters } from '../../hooks/useGlobalFilters'
import { useDrillDownActions } from '../../hooks/useDrillDown'
import { StatBlockValue } from '../ui/StatsOverview'
import { DashboardPage } from '../../lib/dashboards/DashboardPage'
import { getDefaultCards } from '../../config/dashboards'
import { RotatingTip } from '../ui/RotatingTip'

const SERVICES_CARDS_KEY = 'kubestellar-services-cards'
const SERVICES_EMPTY_STATE = {
  title: 'Services Dashboard',
  description: 'Add cards to monitor Kubernetes services, endpoints, and network connectivity across your clusters.',
}
const SERVICES_NO_CLUSTERS_EMPTY_STATE = {
  title: 'No services yet',
  description: 'Connect a Kubernetes cluster to start monitoring services, endpoints, and network connectivity.',
}
const SERVICES_CONNECT_CLUSTER_ACTION = {
  label: 'Connect a cluster',
  icon: Server,
}

// Default cards for the services dashboard
const DEFAULT_SERVICES_CARDS = getDefaultCards('services')

export function Services() {
  const navigate = useNavigate()
  const { deduplicatedClusters: clusters, isLoading, isRefreshing: dataRefreshing, lastUpdated, refetch, error: clustersError } = useClusters()
  const { services, error: servicesError } = useServices()
  const { ingresses } = useIngresses()
  const error = clustersError || servicesError

  const { drillToAllServices, drillToAllClusters } = useDrillDownActions()
  const { selectedClusters: globalSelectedClusters, isAllClustersSelected } = useGlobalFilters()

  // Filter clusters based on global selection
  const filteredClusters = useMemo(() => (clusters || []).filter(c =>
    isAllClustersSelected || globalSelectedClusters.includes(c.name)
  ), [clusters, globalSelectedClusters, isAllClustersSelected])
  const reachableClusters = useMemo(
    () => filteredClusters.filter(c => c.reachable !== false),
    [filteredClusters],
  )

  // Filter services by selected clusters
  const filteredServices = useMemo(() => (services || []).filter(s =>
    isAllClustersSelected || globalSelectedClusters.includes(s.cluster || '')
  ), [globalSelectedClusters, isAllClustersSelected, services])
  const filteredIngresses = useMemo(() => (ingresses || []).filter(ingress =>
    isAllClustersSelected || globalSelectedClusters.includes(ingress.cluster || '')
  ), [globalSelectedClusters, ingresses, isAllClustersSelected])

  // Calculate service stats
  const totalServices = filteredServices.length
  const loadBalancers = useMemo(
    () => filteredServices.filter(s => s.type === 'LoadBalancer').length,
    [filteredServices],
  )
  const nodePortServices = useMemo(
    () => filteredServices.filter(s => s.type === 'NodePort').length,
    [filteredServices],
  )
  const clusterIPServices = useMemo(
    () => filteredServices.filter(s => s.type === 'ClusterIP').length,
    [filteredServices],
  )
  // Issue #6150: "Endpoints" stat must reflect the actual number of
  // ready backend addresses (pods) across all services, not the number
  // of services. Each service's `endpoints` field is the sum of ready
  // addresses from its core/v1 Endpoints object as populated by the
  // backend. Services with no matching pods contribute 0.
  const totalEndpoints = useMemo(() => filteredServices.reduce(
    (sum, svc) => sum + (svc.endpoints ?? 0),
    0,
  ), [filteredServices])

  // Stats value getter
  const getDashboardStatValue = useCallback((blockId: string): StatBlockValue => {
    switch (blockId) {
      case 'clusters':
        return { value: reachableClusters.length, sublabel: 'clusters', onClick: () => drillToAllClusters(), isClickable: reachableClusters.length > 0 }
      case 'healthy':
        return { value: reachableClusters.length, sublabel: 'with services', onClick: () => drillToAllClusters(), isClickable: reachableClusters.length > 0 }
      case 'services':
        return {
          value: totalServices,
          sublabel: 'total services',
          onClick: () => drillToAllServices(),
          isClickable: totalServices > 0,
          // #26316: the live canary's services core route asserts this
          // stat against the kubectl groundtruth (services-total), the
          // same sr-only hook the nodes/deployments pages carry.
          groundtruthFields: {
            'services-total': totalServices,
          },
        }
      case 'loadbalancers':
        return { value: loadBalancers, sublabel: 'load balancers', onClick: () => drillToAllServices('loadbalancer'), isClickable: loadBalancers > 0 }
      case 'nodeport':
        return { value: nodePortServices, sublabel: 'NodePort', onClick: () => drillToAllServices('nodeport'), isClickable: nodePortServices > 0 }
      case 'clusterip':
        return { value: clusterIPServices, sublabel: 'ClusterIP', onClick: () => drillToAllServices('clusterip'), isClickable: clusterIPServices > 0 }
      case 'ingresses':
        return { value: filteredIngresses.length, sublabel: 'ingresses', isClickable: false }
      case 'endpoints':
        return { value: totalEndpoints, sublabel: 'endpoints', onClick: () => drillToAllServices(), isClickable: totalEndpoints > 0 }
      default:
        return { value: 0 }
    }
  }, [
    clusterIPServices,
    drillToAllClusters,
    drillToAllServices,
    filteredIngresses.length,
    loadBalancers,
    nodePortServices,
    reachableClusters.length,
    totalEndpoints,
    totalServices,
  ])

  const handleConnectCluster = useCallback(() => {
    navigate(ROUTES.CLUSTERS)
  }, [navigate])
  const secondaryAction = useMemo(() => (
    reachableClusters.length === 0
      ? {
          ...SERVICES_CONNECT_CLUSTER_ACTION,
          onClick: handleConnectCluster,
        }
      : undefined
  ), [handleConnectCluster, reachableClusters.length])
  const emptyStateConfig = useMemo(() => (
    reachableClusters.length === 0
      ? {
          ...SERVICES_NO_CLUSTERS_EMPTY_STATE,
          secondaryAction,
        }
      : SERVICES_EMPTY_STATE
  ), [reachableClusters.length, secondaryAction])

  return (
    <DashboardPage
      title="Services"
      subtitle="Monitor Kubernetes services and network connectivity"
      icon="Network"
      rightExtra={<RotatingTip page="services" />}
      storageKey={SERVICES_CARDS_KEY}
      defaultCards={DEFAULT_SERVICES_CARDS}
      statsType="network"
      getStatValue={getDashboardStatValue}
      onRefresh={refetch}
      isLoading={isLoading}
      isRefreshing={dataRefreshing}
      lastUpdated={lastUpdated}
      hasData={reachableClusters.length > 0}
      emptyState={emptyStateConfig}
    >
      {/* Error Display */}
      {error && (
        <div className="mb-4 p-4 rounded-lg bg-red-500/10 border border-red-500/20 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="text-sm font-medium text-red-400">Error loading service data</p>
            <p className="text-xs text-muted-foreground mt-1">{error}</p>
          </div>
        </div>
      )}
    </DashboardPage>
  )
}
