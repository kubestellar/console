import { ChevronRight, ChevronDown, Network, HardDrive, AlertTriangle, XCircle } from 'lucide-react'
import { StatusBadge } from '../../../ui/StatusBadge'
import { useTranslation } from 'react-i18next'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { Service, PodIssue, Deployment, PVC } from '../../../../hooks/useMCP'
import type { TreeLens, ClusterResourceTreeProps } from './types'
import { TREE_MAX_VISIBLE_POD_ISSUES, TREE_MAX_VISIBLE_PVCS, TREE_MAX_VISIBLE_SERVICES } from './types'

/**
 * Keyboard activation + focus wiring for the clickable div rows and section
 * headers this tree renders (#25614/#25618): without it the rows cannot be
 * focused via Tab or activated via Enter/Space.
 */
export function treeRowKeyboardProps(onActivate: () => void, ariaExpanded?: boolean) {
  return {
    role: 'button' as const,
    tabIndex: 0,
    'aria-expanded': ariaExpanded,
    onKeyDown: (e: ReactKeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        onActivate()
      }
    },
  }
}

interface DeploymentIssuesBranchProps {
  activeLens: TreeLens
  issueCounts: ClusterResourceTreeProps['issueCounts']
  expandedSections: Set<string>
  toggleSection: (section: string) => void
  unhealthyDeployments: Deployment[]
  effectiveClusterName: string
  drillToNamespace: ClusterResourceTreeProps['drillToNamespace']
}

export function DeploymentIssuesBranch({ activeLens, issueCounts, expandedSections, toggleSection, unhealthyDeployments, effectiveClusterName, drillToNamespace }: DeploymentIssuesBranchProps) {
  if (!(activeLens === 'issues' && issueCounts.deployments > 0)) return null

  return (
    <div>
      <div
        onClick={() => toggleSection('deployment-issues')}
        {...treeRowKeyboardProps(() => toggleSection('deployment-issues'), expandedSections.has('deployment-issues'))}
        className="flex items-center gap-2 p-2 rounded-lg hover:bg-secondary/50 cursor-pointer"
      >
        {expandedSections.has('deployment-issues') ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
        <AlertTriangle className="w-4 h-4 text-orange-400" />
        <span className="text-sm font-medium text-foreground">Deployment Issues</span>
        <StatusBadge color="orange" size="xs" rounded="full">
          {issueCounts.deployments}
        </StatusBadge>
      </div>

      {expandedSections.has('deployment-issues') && (
        <div className="ml-6 border-l-2 border-orange-500/30 pl-4 mt-1 space-y-1">
          {unhealthyDeployments.map((dep, i) => (
            <div
              key={i}
              onClick={() => drillToNamespace(effectiveClusterName, dep.namespace)}
              {...treeRowKeyboardProps(() => drillToNamespace(effectiveClusterName, dep.namespace))}
              className="flex items-center gap-2 p-2 rounded-lg hover:bg-secondary/50 cursor-pointer group"
            >
              <XCircle className="w-3 h-3 text-orange-400" />
              <span className="text-sm text-foreground">{dep.name}</span>
              <span className="text-xs text-muted-foreground">{dep.namespace}</span>
              <span className="text-xs text-orange-400">{dep.readyReplicas}/{dep.replicas}</span>
              <ChevronRight className="w-3 h-3 text-muted-foreground opacity-0 group-hover:opacity-100 ml-auto" />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

interface PodIssuesBranchProps {
  activeLens: TreeLens
  issueCounts: ClusterResourceTreeProps['issueCounts']
  expandedSections: Set<string>
  toggleSection: (section: string) => void
  podIssues: PodIssue[]
  effectiveClusterName: string
  drillToPod: ClusterResourceTreeProps['drillToPod']
}

export function PodIssuesBranch({ activeLens, issueCounts, expandedSections, toggleSection, podIssues, effectiveClusterName, drillToPod }: PodIssuesBranchProps) {
  if (!(activeLens === 'issues' && issueCounts.pods > 0)) return null

  return (
    <div>
      <div
        onClick={() => toggleSection('pod-issues')}
        {...treeRowKeyboardProps(() => toggleSection('pod-issues'), expandedSections.has('pod-issues'))}
        className="flex items-center gap-2 p-2 rounded-lg hover:bg-secondary/50 cursor-pointer"
      >
        {expandedSections.has('pod-issues') ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
        <AlertTriangle className="w-4 h-4 text-red-400" />
        <span className="text-sm font-medium text-foreground">Pod Issues</span>
        <StatusBadge color="red" size="xs" rounded="full">
          {issueCounts.pods}
        </StatusBadge>
      </div>

      {expandedSections.has('pod-issues') && (
        <div className="ml-6 border-l-2 border-red-500/30 pl-4 mt-1 space-y-1">
          {podIssues.slice(0, TREE_MAX_VISIBLE_POD_ISSUES).map((issue, i) => (
            <div
              key={i}
              onClick={() => drillToPod(effectiveClusterName, issue.namespace, issue.name, { ...issue })}
              {...treeRowKeyboardProps(() => drillToPod(effectiveClusterName, issue.namespace, issue.name, { ...issue }))}
              className="flex items-center gap-2 p-2 rounded-lg hover:bg-secondary/50 cursor-pointer group"
            >
              <XCircle className="w-3 h-3 text-red-400" />
              <span className="text-sm text-foreground">{issue.name}</span>
              <span className="text-xs text-muted-foreground">{issue.namespace}</span>
              <span className="text-xs text-red-400">{issue.status}</span>
              <ChevronRight className="w-3 h-3 text-muted-foreground opacity-0 group-hover:opacity-100 ml-auto" />
            </div>
          ))}
          {podIssues.length > TREE_MAX_VISIBLE_POD_ISSUES && (
            <div className="text-xs text-muted-foreground p-2">
              +{podIssues.length - TREE_MAX_VISIBLE_POD_ISSUES} more pod issues...
            </div>
          )}
        </div>
      )}
    </div>
  )
}

interface StorageBranchProps {
  activeLens: TreeLens
  issueCounts: ClusterResourceTreeProps['issueCounts']
  expandedSections: Set<string>
  toggleSection: (section: string) => void
  filteredPVCs: PVC[]
  effectiveClusterName: string
  drillToNamespace: ClusterResourceTreeProps['drillToNamespace']
}

export function StorageBranch({ activeLens, issueCounts, expandedSections, toggleSection, filteredPVCs, effectiveClusterName, drillToNamespace }: StorageBranchProps) {
  const { t } = useTranslation()

  if (!((activeLens === 'storage' || (activeLens === 'all' && filteredPVCs.length > 0)) && filteredPVCs.length > 0)) return null

  return (
    <div>
      <div
        onClick={() => toggleSection('storage')}
        {...treeRowKeyboardProps(() => toggleSection('storage'), expandedSections.has('storage'))}
        className="flex items-center gap-2 p-2 rounded-lg hover:bg-secondary/50 cursor-pointer"
      >
        {expandedSections.has('storage') ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
        <HardDrive className="w-4 h-4 text-green-400" />
        <span className="text-sm font-medium text-foreground">{t('common.pvcs')}</span>
        <span className="text-xs text-muted-foreground">({filteredPVCs.length})</span>
        {issueCounts.pvcs > 0 && (
          <StatusBadge color="yellow" size="xs" rounded="full" className="ml-1">
            {issueCounts.pvcs} pending
          </StatusBadge>
        )}
      </div>

      {expandedSections.has('storage') && (
        <div className="ml-6 border-l-2 border-green-500/30 pl-4 mt-1 space-y-1">
          {filteredPVCs.slice(0, TREE_MAX_VISIBLE_PVCS).map((pvc, i) => (
            <div
              key={i}
              onClick={() => drillToNamespace(effectiveClusterName, pvc.namespace)}
              {...treeRowKeyboardProps(() => drillToNamespace(effectiveClusterName, pvc.namespace))}
              className="flex items-center gap-2 p-2 rounded-lg hover:bg-secondary/50 cursor-pointer group"
            >
              <div className={`w-2 h-2 rounded-full ${pvc.status === 'Bound' ? 'bg-green-400' : 'bg-yellow-400'}`} />
              <span className="text-sm text-foreground">{pvc.name}</span>
              <span className="text-xs text-muted-foreground">{pvc.namespace}</span>
              <span className={`text-xs ${pvc.status === 'Bound' ? 'text-green-400' : 'text-yellow-400'}`}>
                {pvc.status}
              </span>
              {pvc.capacity && <span className="text-xs text-muted-foreground">{pvc.capacity}</span>}
              <ChevronRight className="w-3 h-3 text-muted-foreground opacity-0 group-hover:opacity-100 ml-auto" />
            </div>
          ))}
          {filteredPVCs.length > TREE_MAX_VISIBLE_PVCS && (
            <div className="text-xs text-muted-foreground p-2">
              +{filteredPVCs.length - TREE_MAX_VISIBLE_PVCS} more PVCs...
            </div>
          )}
        </div>
      )}
    </div>
  )
}

interface NetworkBranchProps {
  activeLens: TreeLens
  expandedSections: Set<string>
  toggleSection: (section: string) => void
  filteredServices: Service[]
  effectiveClusterName: string
  drillToNamespace: ClusterResourceTreeProps['drillToNamespace']
}

export function NetworkBranch({ activeLens, expandedSections, toggleSection, filteredServices, effectiveClusterName, drillToNamespace }: NetworkBranchProps) {
  const { t } = useTranslation()

  if (!(activeLens === 'network' && filteredServices.length > 0)) return null

  return (
    <div>
      <div
        onClick={() => toggleSection('network')}
        {...treeRowKeyboardProps(() => toggleSection('network'), expandedSections.has('network'))}
        className="flex items-center gap-2 p-2 rounded-lg hover:bg-secondary/50 cursor-pointer"
      >
        {expandedSections.has('network') ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
        <Network className="w-4 h-4 text-blue-400" />
        <span className="text-sm font-medium text-foreground">{t('common.services')}</span>
        <span className="text-xs text-muted-foreground">({filteredServices.length})</span>
      </div>

      {expandedSections.has('network') && (
        <div className="ml-6 border-l-2 border-blue-500/30 pl-4 mt-1 space-y-1">
          {filteredServices.slice(0, TREE_MAX_VISIBLE_SERVICES).map((svc, i) => (
            <div
              key={i}
              onClick={() => drillToNamespace(effectiveClusterName, svc.namespace)}
              {...treeRowKeyboardProps(() => drillToNamespace(effectiveClusterName, svc.namespace))}
              className="flex items-center gap-2 p-2 rounded-lg hover:bg-secondary/50 cursor-pointer group"
            >
              <Network className="w-3 h-3 text-blue-400" />
              <span className="text-sm text-foreground">{svc.name}</span>
              <span className="text-xs text-muted-foreground">{svc.namespace}</span>
              <StatusBadge color="blue" size="xs">{svc.type}</StatusBadge>
              <ChevronRight className="w-3 h-3 text-muted-foreground opacity-0 group-hover:opacity-100 ml-auto" />
            </div>
          ))}
          {filteredServices.length > TREE_MAX_VISIBLE_SERVICES && (
            <div className="text-xs text-muted-foreground p-2">
              +{filteredServices.length - TREE_MAX_VISIBLE_SERVICES} more services...
            </div>
          )}
        </div>
      )}
    </div>
  )
}
