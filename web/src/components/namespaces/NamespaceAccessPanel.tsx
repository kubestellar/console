import { useEffect, useState, useCallback } from 'react'
import { AlertCircle, Shield, Trash2, UserPlus, Loader2, RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { api, authFetch } from '../../lib/api'
import { useToast } from '../ui/Toast'
import { LOCAL_AGENT_HTTP_URL } from '../../lib/constants'
import { Button } from '../ui/Button'
import { ClusterBadge } from '../ui/ClusterBadge'
import { ConfirmDialog } from '../../lib/modals/ConfirmDialog'
import type { NamespaceDetails, NamespaceAccessEntry } from './types'

interface NamespaceAccessPanelProps {
  namespace: NamespaceDetails | null
  isAdmin: boolean
  onGrantAccess: () => void
}

interface AccessFetchState {
  entries: NamespaceAccessEntry[]
  loading: boolean
  error: string | null
}

interface RevokeState {
  bindingName: string | null
  error: string | null
  scopeKey: string
}

export function NamespaceAccessPanel({
  namespace,
  isAdmin,
  onGrantAccess
}: NamespaceAccessPanelProps) {
  const { t } = useTranslation()
  const { showToast } = useToast()
  const [accessState, setAccessState] = useState<AccessFetchState>({
    entries: [],
    loading: false,
    error: null,
  })
  const [revokeState, setRevokeState] = useState<RevokeState>({
    bindingName: null,
    error: null,
    scopeKey: '',
  })
  const [pendingRevokeEntry, setPendingRevokeEntry] = useState<NamespaceAccessEntry | null>(null)

  const fetchAccess = useCallback(async (ns: NamespaceDetails, signal?: AbortSignal) => {
    setAccessState(prev => ({ ...prev, loading: true, error: null }))
    try {
      const response = await api.get<{ bindings: NamespaceAccessEntry[] }>(
        `/api/namespaces/${encodeURIComponent(ns.name)}/access?cluster=${encodeURIComponent(ns.cluster)}`,
        { signal },
      )
      setAccessState({
        entries: response.data?.bindings || [],
        loading: false,
        error: null,
      })
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') return
      console.error('Failed to fetch access:', err)
      const message = err instanceof Error && err.message?.includes('403')
        ? t('namespaces.adminAccessRequired', 'Admin access required to view namespace details')
        : t('namespaces.fetchAccessFailed', 'Failed to fetch namespace access')
      setAccessState({ entries: [], loading: false, error: message })
      showToast(message, 'error')
    }
  }, [showToast, t])

  const handleRevokeAccess = (binding: NamespaceAccessEntry) => {
    if (!isAdmin || !namespace) return
    setPendingRevokeEntry(binding)
  }

  const executeRevokeAccess = async (binding: NamespaceAccessEntry) => {
    if (!namespace) return

    const scopeKey = `${namespace.cluster}/${namespace.name}`
    setRevokeState({ bindingName: binding.bindingName, error: null, scopeKey })
    try {
      const params = new URLSearchParams({
        cluster: namespace.cluster,
        namespace: namespace.name,
        name: binding.bindingName,
      })
      const res = await authFetch(`${LOCAL_AGENT_HTTP_URL}/rolebindings?${params}`, {
        method: 'DELETE',
      })
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({ error: 'unknown error' }))
        throw new Error(errorData.error || t('namespaces.revokeAccessFailed'))
      }
      setRevokeState({ bindingName: null, error: null, scopeKey })
      await fetchAccess(namespace)
    } catch (err: unknown) {
      console.error('Failed to revoke access:', err)
      const message = err instanceof Error && err.message.trim()
        ? err.message
        : t('namespaces.revokeAccessFailed', 'Failed to revoke access')
      setRevokeState({ bindingName: null, error: message, scopeKey })
      showToast(t('namespaces.revokeAccessFailed', 'Failed to revoke access'), 'error')
    }
  }

  useEffect(() => {
    if (namespace && isAdmin) {
      const controller = new AbortController()
      void fetchAccess(namespace, controller.signal)
      return () => controller.abort()
    }
  }, [namespace, fetchAccess, isAdmin])

  if (!namespace) return null

  const currentScopeKey = `${namespace.cluster}/${namespace.name}`
  const activeRevokeError = revokeState.scopeKey === currentScopeKey ? revokeState.error : null
  const accessEntries = accessState.entries || []

  return (
    <div className="w-96 glass rounded-xl p-4 overflow-y-auto">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="text-lg font-medium text-foreground">{namespace.name}</h3>
          <p className="text-sm text-muted-foreground">{t('namespaces.accessManagement', 'Access Management')}</p>
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={onGrantAccess}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-500/20 text-blue-400 hover:bg-blue-500/30 transition-colors text-sm"
          >
            <UserPlus className="w-4 h-4" aria-hidden="true" />
            {t('namespaces.grantAccess', 'Grant Access')}
          </button>
        )}
      </div>

      <ClusterBadge cluster={namespace.cluster} size="sm" className="mb-4" />

      {activeRevokeError && (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2 p-3 rounded-lg bg-red-500/10 border border-red-500/20 text-xs text-red-400"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{activeRevokeError}</span>
        </div>
      )}

      {!isAdmin ? (
        <div className="text-center py-8 text-muted-foreground">
          <Shield className="w-8 h-8 mx-auto mb-2 opacity-50" aria-hidden="true" />
          <div className="text-sm">{t('namespaces.adminRequiredForAccess', 'Admin access required to view role bindings')}</div>
        </div>
      ) : accessState.loading ? (
        <div className="flex items-center justify-center h-20">
          <div className="spinner w-6 h-6" />
        </div>
      ) : accessState.error ? (
        <div
          role="alert"
          className="p-4 rounded-lg bg-red-500/10 border border-red-500/20 text-center space-y-3"
        >
          <AlertCircle className="w-6 h-6 text-red-400 mx-auto" aria-hidden="true" />
          <p className="text-sm text-red-400">{accessState.error}</p>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            icon={<RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}
            onClick={() => void fetchAccess(namespace)}
          >
            {t('common.retry', 'Retry')}
          </Button>
        </div>
      ) : accessEntries.length === 0 ? (
        <div className="text-center py-8 text-muted-foreground">
          <Shield className="w-8 h-8 mx-auto mb-2 opacity-50" aria-hidden="true" />
          <div className="text-sm">{t('namespaces.noRoleBindings', 'No role bindings found')}</div>
        </div>
      ) : (
        <div className="space-y-2">
          {accessEntries.map((entry, idx) => (
            <div
              key={`${entry.bindingName}-${idx}`}
              className="flex items-center justify-between p-3 rounded-lg bg-secondary/50"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium text-foreground">{entry.subjectName}</span>
                  <span className="text-xs px-1.5 py-0.5 rounded bg-secondary text-muted-foreground">
                    {entry.subjectKind}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Role: {entry.roleName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleRevokeAccess(entry)}
                disabled={revokeState.bindingName === entry.bindingName}
                className="p-1.5 rounded text-muted-foreground hover:text-red-400 hover:bg-red-500/10 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                title={t('namespaces.revokeAccess', 'Revoke access')}
              >
                {revokeState.bindingName === entry.bindingName
                  ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  : <Trash2 className="w-4 h-4" aria-hidden="true" />}
              </button>
            </div>
          ))}
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(pendingRevokeEntry)}
        onClose={() => setPendingRevokeEntry(null)}
        onConfirm={() => {
          if (pendingRevokeEntry) {
            void executeRevokeAccess(pendingRevokeEntry)
            setPendingRevokeEntry(null)
          }
        }}
        title={t('namespaces.revokeAccess', 'Revoke access')}
        message={
          pendingRevokeEntry
            ? t('namespaces.confirmRevokeAccess', { subject: pendingRevokeEntry.subjectName })
            : ''
        }
        confirmLabel={t('common.revoke', 'Revoke')}
        cancelLabel={t('common.cancel', 'Cancel')}
        variant="danger"
      />
    </div>
  )
}
