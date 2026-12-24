import { useMemo } from 'react'
import type { CardColumnConfig, CardAIActionsConfig } from '../../types'
import { renderCell } from '../renderers'
import { CardAIActions } from '../../../cards/CardComponents'

/** One list item row of the ListVisualization: the configured columns
 *  (primary-column emphasis, per-column width/align), the optional row
 *  number, and the hover-revealed AI Diagnose/Repair actions derived
 *  from the item via the aiActions mapping config.
 *
 *  Extracted from ListVisualization.tsx so the row is a presentational
 *  seam the parent renders per item, the same shape the sibling
 *  charts/*Renderer.tsx files give ChartVisualization (#26439). */
export interface ListItemProps {
  item: Record<string, unknown>
  columns: CardColumnConfig[]
  primaryColumn?: CardColumnConfig
  rowNumber?: number
  isClickable: boolean
  onClick: () => void
  aiActions?: CardAIActionsConfig
}

export function ListItem({
  item,
  columns,
  primaryColumn,
  rowNumber,
  isClickable,
  onClick,
  aiActions }: ListItemProps) {
  // Build AI resource context from item using the mapping config
  const aiResource = useMemo(() => {
    if (!aiActions) return null

    const { resourceMapping, issuesField, contextFields, showRepair } = aiActions
    const { kind, nameField, namespaceField, clusterField, statusField } = resourceMapping

    // Kind can be a static value or a field reference (starts with $)
    const resolvedKind = kind.startsWith('$')
      ? String(item[kind.slice(1)] ?? '')
      : kind

    const resource = {
      kind: resolvedKind,
      name: String(item[nameField] ?? ''),
      namespace: namespaceField ? String(item[namespaceField] ?? '') : undefined,
      cluster: clusterField ? String(item[clusterField] ?? '') : undefined,
      status: statusField ? String(item[statusField] ?? '') : undefined }

    // Extract issues if configured
    let issues: Array<{ name: string; message: string }> = []
    if (issuesField) {
      const rawIssues = item[issuesField]
      if (Array.isArray(rawIssues)) {
        issues = rawIssues.map((issue) => {
          if (typeof issue === 'string') {
            return { name: resource.status || 'Issue', message: issue }
          }
          if (typeof issue === 'object' && issue !== null) {
            return {
              name: String((issue as Record<string, unknown>).name ?? 'Issue'),
              message: String((issue as Record<string, unknown>).message ?? '') }
          }
          return { name: 'Issue', message: String(issue) }
        })
      }
    }

    // Extract additional context fields
    const additionalContext: Record<string, unknown> = {}
    if (contextFields) {
      for (const field of contextFields) {
        additionalContext[field] = item[field]
      }
    }

    return { resource, issues, additionalContext, showRepair: showRepair !== false }
  }, [item, aiActions])

  return (
    <div
      className={`flex items-center gap-3 px-3 py-2 group ${
          isClickable
            ? 'cursor-pointer hover:bg-secondary/50 transition-colors'
            : ''
        }`}
      onClick={isClickable ? onClick : undefined}
      {...(isClickable ? {
        role: 'button' as const,
        tabIndex: 0,
        onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick?.() } },
      } : {})}
    >
      {/* Row number */}
      {rowNumber !== undefined && (
        <span className="text-xs text-muted-foreground w-6 text-right shrink-0">
          {rowNumber}
        </span>
      )}

      {/* Columns */}
      {columns.map((column, colIndex) => {
        const value = item[column.field]
        const isPrimary = column === primaryColumn

        return (
          <div
            key={column.field}
            className={`
              ${column.width ? '' : 'flex-1'}
              ${column.align === 'center' ? 'text-center' : ''}
              ${column.align === 'right' ? 'text-right' : ''}
              ${isPrimary ? 'font-medium text-foreground' : 'text-muted-foreground'}
              ${colIndex === 0 && !rowNumber ? 'flex-1' : ''}
              truncate
            `}
            style={
              column.width
                ? {
                    width: typeof column.width === 'number' ? `${column.width}px` : column.width,
                    flexShrink: 0 }
                : undefined
            }
          >
            {renderCell(value, item, column)}
          </div>
        )
      })}

      {/* AI Actions (Diagnose/Repair) */}
      {aiResource && (
        <CardAIActions
          resource={aiResource.resource}
          issues={aiResource.issues}
          additionalContext={aiResource.additionalContext}
          showRepair={aiResource.showRepair}
          className="opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
        />
      )}
    </div>
  )
}
