import { Copy, FileCode } from 'lucide-react'
import { Button } from '../../ui/Button'
import { BaseModal } from '../../../lib/modals'
import { copyToClipboard } from '../../../lib/clipboard'
import type { Policy } from './types'

interface OPAYamlEditorModalProps {
  isOpen: boolean
  onClose: () => void
  clusterName: string
  editingPolicy: Policy | null
  yamlContent: string
  onChange: (value: string) => void
  onApply: () => void
}

export function OPAYamlEditorModal({ isOpen, onClose, clusterName, editingPolicy, yamlContent, onChange, onApply }: OPAYamlEditorModalProps) {
  return (
    <BaseModal isOpen={isOpen} onClose={onClose} size="lg">
      <BaseModal.Header
        title={editingPolicy ? `Edit: ${editingPolicy.name}` : 'Create Policy'}
        description="Edit the YAML and apply to cluster"
        icon={FileCode}
        onClose={onClose}
        showBack={false}
      />
      <BaseModal.Content className="overflow-visible">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-y-2 text-xs">
            <span className="text-muted-foreground">YAML will be applied to: <span className="text-foreground">{clusterName}</span></span>
            <button
              onClick={() => copyToClipboard(yamlContent)}
              className="flex items-center gap-1 text-muted-foreground hover:text-foreground transition-colors"
            >
              <Copy className="w-3 h-3" />
              Copy
            </button>
          </div>
          <textarea
            value={yamlContent}
            onChange={(e) => onChange(e.target.value)}
            className="w-full h-[60vh] p-3 bg-secondary/50 border border-border rounded-lg font-mono text-sm text-foreground resize-none focus:outline-hidden focus:ring-1 focus:ring-purple-500/50"
            placeholder="# Paste or write your ConstraintTemplate and Constraint YAML here..."
            spellCheck={false}
          />
        </div>
      </BaseModal.Content>
      <BaseModal.Footer>
        <Button variant="ghost" size="lg" onClick={onClose}>
          Cancel
        </Button>
        <div className="flex-1" />
        <button
          onClick={onApply}
          disabled={!yamlContent.trim() || yamlContent.startsWith('# Loading')}
          className="px-4 py-2 bg-purple-500 text-white rounded-lg hover:bg-purple-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          Apply
        </button>
      </BaseModal.Footer>
    </BaseModal>
  )
}
