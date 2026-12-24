import { CheckCircle, XCircle, RefreshCw, AlertTriangle } from 'lucide-react'
import type { ArgoApplicationSet } from '../../hooks/useArgoCD'
import { commonComparators } from '../../lib/cards/cardHooks'

export interface ArgoCDApplicationSetsProps {
  config?: {
    cluster?: string
  }
}

export type SortByOption = 'status' | 'name' | 'namespace' | 'appCount'

export const SORT_OPTIONS_KEYS: ReadonlyArray<{ value: SortByOption; label: string }> = [
  { value: 'status', label: 'Status' },
  { value: 'name', label: 'Name' },
  { value: 'namespace', label: 'Namespace' },
  { value: 'appCount', label: 'App Count' },
]

export const statusConfig: Record<string, { icon: typeof CheckCircle; color: string; bg: string }> = {
  Healthy: { icon: CheckCircle, color: 'text-green-400', bg: 'bg-green-500/20' },
  Progressing: { icon: RefreshCw, color: 'text-blue-400', bg: 'bg-blue-500/20' },
  Error: { icon: XCircle, color: 'text-red-400', bg: 'bg-red-500/20' },
  Unknown: { icon: AlertTriangle, color: 'text-muted-foreground', bg: 'bg-gray-500/20 dark:bg-gray-400/20' } }

export const statusOrder: Record<string, number> = { Error: 0, Unknown: 1, Progressing: 2, Healthy: 3 }

export const APPSET_SORT_COMPARATORS = {
  status: (a: ArgoApplicationSet, b: ArgoApplicationSet) => (statusOrder[a.status] ?? 5) - (statusOrder[b.status] ?? 5),
  name: commonComparators.string<ArgoApplicationSet>('name'),
  namespace: commonComparators.string<ArgoApplicationSet>('namespace'),
  appCount: (a: ArgoApplicationSet, b: ArgoApplicationSet) => b.appCount - a.appCount }
