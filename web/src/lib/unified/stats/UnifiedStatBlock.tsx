/**
 * UnifiedStatBlock - Single stat block component
 *
 * Renders a stat from configuration, automatically resolving values
 * from the provided data source.
 */

import {
  Server, CheckCircle2, XCircle, WifiOff, Box, Cpu, MemoryStick, HardDrive, Zap, Layers,
  FolderOpen, AlertCircle, AlertTriangle, AlertOctagon, Package, Ship, Settings, Clock,
  MoreHorizontal, Database, Workflow, Globe, Network, ArrowRightLeft, CircleDot,
  ShieldAlert, ShieldOff, User, Info, Percent, ClipboardList, Sparkles, Activity,
  List, DollarSign, FlaskConical, FolderTree, Bell, RefreshCw, ArrowUpCircle,
  Newspaper, FileCode, Lock, Unlock, UserCheck, FileText, Calendar, CreditCard,
  Heart, Shield, ShieldCheck } from 'lucide-react'
import type { UnifiedStatBlockProps } from '../types'
import type { StatBlockAction } from '../stat.types'
import { resolveStatValue } from './valueResolvers'
import { useIsModeSwitching } from '../demo'
import { clickableCardKeyboardProps } from '../../cards/clickableCardKeyboardProps'

/** Tailwind shadow class for demo-mode glow using semantic warning color */
const DEMO_GLOW_SHADOW = 'shadow-[0_0_12px_hsl(var(--warning)/0.15)]'

// Icon mapping for dynamic rendering
const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  Server, CheckCircle2, XCircle, WifiOff, Box, Cpu, MemoryStick, HardDrive, Zap, Layers,
  FolderOpen, AlertCircle, AlertTriangle, AlertOctagon, Package, Ship, Settings, Clock,
  MoreHorizontal, Database, Workflow, Globe, Network, ArrowRightLeft, CircleDot,
  ShieldAlert, ShieldOff, User, Info, Percent, ClipboardList, Sparkles, Activity,
  List, DollarSign, FlaskConical, FolderTree, Bell, RefreshCw, ArrowUpCircle,
  Newspaper, FileCode, Lock, Unlock, UserCheck, FileText, Calendar, CreditCard,
  Heart, Shield, ShieldCheck }

// Color mapping for icons
const ICON_COLORS: Record<string, string> = {
  purple: 'text-purple-400',
  green: 'text-green-400',
  orange: 'text-orange-400',
  yellow: 'text-yellow-400',
  cyan: 'text-cyan-400',
  blue: 'text-blue-400',
  red: 'text-red-400',
  gray: 'text-muted-foreground',
  indigo: 'text-blue-400' }

// Value color mapping based on stat ID
const VALUE_COLORS: Record<string, string> = {
  healthy: 'text-green-400',
  passing: 'text-green-400',
  deployed: 'text-green-400',
  bound: 'text-green-400',
  normal: 'text-blue-400',
  unhealthy: 'text-red-400',
  warning: 'text-yellow-400',
  warnings: 'text-yellow-400',
  pending: 'text-yellow-400',
  unreachable: 'text-yellow-400',
  critical: 'text-red-400',
  failed: 'text-red-400',
  failing: 'text-red-400',
  errors: 'text-red-400',
  issues: 'text-red-400',
  high: 'text-red-400',
  medium: 'text-yellow-400',
  low: 'text-blue-400',
  privileged: 'text-red-400',
  root: 'text-orange-400' }

/**
 * UnifiedStatBlock - Renders a single stat from config
 */
export function UnifiedStatBlock({
  config,
  data,
  getValue,
  isLoading = false }: UnifiedStatBlockProps) {
  // Check if mode is switching (show pulse during transition)
  const isModeSwitching = useIsModeSwitching()
  const showPulse = isLoading || isModeSwitching

  // Resolve the value (placeholder when loading)
  const resolvedValue = (() => {
    if (showPulse) {
      return { value: '-' }
    }
    if (getValue) {
      return getValue()
    }
    const resolved = resolveStatValue(config.valueSource, data, config.format)
    return {
      value: resolved.value,
      sublabel: config.sublabelField ? resolved.sublabel : undefined,
      isDemo: resolved.isDemo,
      isClickable: !!config.onClick }
  })()

  // Get components
  const IconComponent = ICONS[config.icon] || Server
  const iconColor = ICON_COLORS[config.color] || 'text-foreground'
  const valueColor = VALUE_COLORS[config.id] || 'text-foreground'

  // Determine clickable state
  const isClickable = !showPulse && resolvedValue.isClickable !== false && !!config.onClick
  const isDemo = resolvedValue.isDemo === true
  const hasData = resolvedValue.value !== undefined && resolvedValue.value !== '-'

  // Always render the same DOM structure — pulse animation instead of DOM swap
  return (
    <div
      className={`
        relative glass p-4 rounded-lg transition-colors
        ${showPulse ? 'animate-pulse' : ''}
        ${isClickable ? 'cursor-pointer hover:bg-secondary/50' : ''}
        ${isDemo ? `border border-yellow-500/30 bg-yellow-500/5 ${DEMO_GLOW_SHADOW}` : ''}
      `}
      onClick={() => {
        if (isClickable && config.onClick) {
          handleStatClick(config.onClick)
        }
      }}
      {...(isClickable && config.onClick
        ? clickableCardKeyboardProps(() => handleStatClick(config.onClick as StatBlockAction))
        : {})}
      title={config.tooltip}
    >
      {/* Refresh indicator during loading */}
      {showPulse && (
        <div className="absolute top-2 right-2">
          <RefreshCw className="w-3 h-3 text-muted-foreground/40 animate-spin" />
        </div>
      )}

      {/* Demo indicator */}
      {isDemo && (
        <span className="absolute -top-1 -right-1" title="Demo data">
          <FlaskConical className="w-3.5 h-3.5 text-yellow-400/70" />
        </span>
      )}

      {/* Header with icon and name */}
      <div className="flex items-center gap-2 mb-2">
        <IconComponent className={`w-5 h-5 shrink-0 ${showPulse ? 'text-muted-foreground/30' : iconColor}`} />
        <span className="text-sm text-muted-foreground truncate">{config.name}</span>
      </div>

      {/* Value */}
      <div className={`text-3xl font-bold ${showPulse ? 'text-muted-foreground/20' : hasData ? valueColor : 'text-muted-foreground'}`}>
        {hasData ? resolvedValue.value : '-'}
      </div>

      {/* Sublabel */}
      {resolvedValue.sublabel && (
        <div className="text-xs text-muted-foreground">{resolvedValue.sublabel}</div>
      )}
    </div>
  )
}

/**
 * Handle stat click action
 */
function handleStatClick(action: NonNullable<UnifiedStatBlockProps['config']['onClick']>) {
  switch (action.type) {
    case 'drill':
      // Dispatch drill-down event
      window.dispatchEvent(
        new CustomEvent('stat-drill', {
          detail: { target: action.target, params: action.params } })
      )
      break

    case 'filter':
      // Dispatch filter event
      window.dispatchEvent(
        new CustomEvent('stat-filter', {
          detail: { field: action.target, params: action.params } })
      )
      break

    case 'navigate':
      // Navigate to route
      window.location.hash = action.target
      break

    case 'callback':
      // Dispatch callback event
      window.dispatchEvent(
        new CustomEvent('stat-callback', {
          detail: { name: action.target, params: action.params } })
      )
      break
  }
}

export default UnifiedStatBlock
