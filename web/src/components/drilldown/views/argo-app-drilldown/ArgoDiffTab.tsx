import { Check, Copy, GitCommit, Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../ui/Button'
import type { ArgoDiffTabProps } from './types'

export function ArgoDiffTab({ diffOutput, diffLoading, copiedField, onCopy }: ArgoDiffTabProps) {
  const { t } = useTranslation()

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-medium text-foreground">{t('drilldown.argoApp.applicationManifest')}</h4>
        {diffOutput && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onCopy('diff', diffOutput)}
            icon={copiedField === 'diff' ? (
              <Check className="w-3 h-3 text-green-400" aria-hidden="true" />
            ) : (
              <Copy className="w-3 h-3" aria-hidden="true" />
            )}
          >
            {t('drilldown.argoApp.copyButton')}
          </Button>
        )}
      </div>
      {diffLoading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
        </div>
      ) : diffOutput ? (
        <pre className="p-4 rounded-lg bg-card border border-border overflow-x-auto text-xs font-mono text-foreground max-h-[500px]">
          {diffOutput}
        </pre>
      ) : (
        <div className="text-center py-12 text-muted-foreground">
          <GitCommit className="w-12 h-12 mx-auto mb-3 opacity-50" />
          <p>{t('drilldown.argoApp.noManifest')}</p>
        </div>
      )}
    </div>
  )
}
