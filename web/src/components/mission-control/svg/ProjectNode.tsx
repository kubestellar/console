/**
 * ProjectNode — Circle node in the Flight Plan SVG representing a CNCF project.
 * GitHub avatar icon, full label, status indicator. Tooltip rendered by parent as HTML overlay.
 */

import { useState, useRef, useEffect } from 'react'
import { motion } from 'framer-motion'
import {
  AMBER_500,
  EMERALD_300,
  EMERALD_900,
  GREEN_400,
  GREEN_500,
  GREEN_500_BRIGHT,
  INDIGO_500,
  RED_500,
  SLATE_200,
  SLATE_500,
  SLATE_600,
  SLATE_900,
  WHITE,
} from '../../../lib/theme/chartColors'
import { CNCF_CATEGORY_GRADIENTS } from '../../../lib/cncf-constants'

const POINTER_CURSOR_STYLE = { cursor: 'pointer' } as const

/**
 * Static project icons served from /icons/cncf/ — avoids all CORS/CSP/proxy
 * issues by bundling avatars as static assets in web/public/.
 */
const STATIC_ICON_PROJECTS = new Set([
  'prometheus', 'grafana', 'falco', 'kyverno', 'cert-manager',
  'istio', 'helm', 'cilium', 'argocd', 'trivy', 'linkerd', 'flux',
])

function getAvatarUrl(name: string): string {
  const key = name.toLowerCase()
  if (STATIC_ICON_PROJECTS.has(key)) return `/icons/cncf/${key}.png`
  // Aliases
  if (key === 'argo-cd' || key === 'argo') return '/icons/cncf/argocd.png'
  if (key === 'falcosecurity') return '/icons/cncf/falco.png'
  if (key === 'fluxcd') return '/icons/cncf/flux.png'
  if (key === 'aquasecurity') return '/icons/cncf/trivy.png'
  // Fallback — will trigger letter fallback via onError
  return `/icons/cncf/${key}.png`
}

type NodeStatus = 'pending' | 'running' | 'completed' | 'failed'

const STATUS_COLORS: Record<NodeStatus, string> = {
  pending: SLATE_500,
  running: AMBER_500,
  completed: GREEN_500_BRIGHT,
  failed: RED_500,
}

/** Project-name length under which the hover/completed label shows it verbatim. */
const PROJECT_NAME_DIRECT_LABEL_MAX = 16

export interface ProjectNodeProps {
  id: string
  name: string
  displayName: string
  category: string
  cx: number
  cy: number
  radius?: number
  index: number
  status?: NodeStatus
  isRequired?: boolean
  /** Whether this project is already installed on the cluster */
  installed?: boolean
  reason?: string
  dependencies?: string[]
  kbPath?: string
  maturity?: string
  priority?: string
  overlay?: string
  /** Whether this node is highlighted (connected edge/project hovered) */
  glow?: boolean
  /** Whether something else is glowing and this node should fade */
  dimmed?: boolean
  /** Set when the project was imported from Kubara Platform Catalog (#8484) */
  kubaraChart?: { repoPath: string; valuesUrl?: string }
  onHover?: (info: ProjectHoverInfo | null) => void
  onDragStart?: (name: string) => void
  onDragEnd?: () => void
}

export interface ProjectHoverInfo {
  name: string
  displayName: string
  category: string
  status: NodeStatus
  isRequired: boolean
  installed: boolean
  reason?: string
  dependencies: string[]
  kbPath?: string
  maturity?: string
  priority?: string
  cx: number
  cy: number
  radius: number
  /** Kubara chart reference — used to generate install steps when no KB entry exists (#11881) */
  kubaraChart?: { repoPath: string; valuesUrl?: string }
}

/** Categories relevant to each overlay mode */
const OVERLAY_CATEGORIES: Record<string, Set<string>> = {
  compute: new Set(['Orchestration', 'Serverless', 'Runtime']),
  storage: new Set(['Storage', 'Streaming']),
  network: new Set(['Networking', 'Service Mesh']),
  security: new Set(['Security', 'Identity & Encryption', 'Policy Enforcement', 'Runtime Security', 'Vulnerability Scanning', 'Secrets Management']),
}

export function ProjectNode({
  id,
  name,
  displayName,
  category,
  cx,
  cy,
  radius = 12,
  index,
  status = 'pending',
  isRequired = false,
  installed = false,
  reason,
  dependencies = [],
  kbPath,
  maturity,
  priority,
  overlay = 'architecture',
  glow = false,
  dimmed = false,
  kubaraChart,
  onHover,
  onDragStart: _onDragStart,
  onDragEnd: _onDragEnd,
}: ProjectNodeProps) {
  const [imgFailed, setImgFailed] = useState(false)
  const gradientColors = (CNCF_CATEGORY_GRADIENTS as Record<string, [string, string]>)[category]
  const primaryColor = gradientColors?.[0] ?? INDIGO_500
  const statusColor = STATUS_COLORS[status]
  const iconSize = radius * 1.4


  const isRelevant =
    overlay === 'architecture' ||
    OVERLAY_CATEGORIES[overlay]?.has(category) ||
    false
  const overlayDim = overlay === 'architecture' ? 1 : isRelevant ? 1 : 0.25

  // Wire up native HTML5 drag events via ref — framer-motion's drag API
  // conflicts with React DragEvent types, so we attach listeners directly (#5531)
  const dragRef = useRef<SVGGElement>(null)
  useEffect(() => {
    const el = dragRef.current
    if (!el || !_onDragStart) return
    el.setAttribute('draggable', 'true')
    el.style.cursor = 'grab'
    const handleDragStart = (e: DragEvent) => {
      e.dataTransfer?.setData('text/plain', name)
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
      _onDragStart(name)
    }
    const handleDragEnd = () => _onDragEnd?.()
    el.addEventListener('dragstart', handleDragStart)
    el.addEventListener('dragend', handleDragEnd)
    return () => {
      el.removeEventListener('dragstart', handleDragStart)
      el.removeEventListener('dragend', handleDragEnd)
    }
  }, [name, _onDragStart, _onDragEnd])

  // issue 6744 — Memoized hover info so focus/blur/keydown handlers can share a stable payload
  const hoverInfo = {
    name, displayName, category, status, isRequired, installed,
    reason, dependencies, kbPath, maturity, priority,
    cx, cy, radius, kubaraChart,
  }

  return (
    <motion.g
      ref={dragRef}
      data-testid={`mission-control-project-${name}`}
      initial={{ scale: 0, opacity: 0 }}
      animate={{ scale: 1, opacity: dimmed ? 0.15 : glow ? 1 : overlayDim }}
      transition={{
        scale: { type: 'spring', stiffness: 400, damping: 25, delay: 0.3 + index * 0.08 },
        opacity: { duration: 0.1 },
      }}
      style={{ transformOrigin: `${cx}px ${cy}px`, pointerEvents: 'all' as const }}
      /* issue 6744 — SVG nodes must opt in to keyboard focus explicitly. tabIndex=0
         makes the group focusable; role=button + aria-label expose it to AT;
         Enter/Space surfaces the same hover payload mouse users see. */
      tabIndex={0}
      role="button"
      aria-label={`${displayName} — ${category}${installed ? ', installed' : ''}${isRequired ? ', required' : ''}`}
      onFocus={() => onHover?.(hoverInfo)}
      onBlur={() => onHover?.(null)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onHover?.(hoverInfo)
        }
      }}
      onMouseEnter={() => onHover?.(hoverInfo)}
      onMouseLeave={() => onHover?.(null)}
    >
      {/* Invisible hit target — ensures mouse events fire even when dimmed */}
      <circle
        cx={cx}
        cy={cy}
        r={radius + 4}
        fill="transparent"
        stroke="none"
        style={POINTER_CURSOR_STYLE}
      />

      {/* Outer ring — solid green=installed, dashed slate=needs deploy, brighter when glowing */}
      <circle
        cx={cx}
        cy={cy}
        r={radius + 3}
        fill="none"
        stroke={glow ? (installed ? GREEN_400 : SLATE_200) : installed ? GREEN_500_BRIGHT : SLATE_500}
        strokeWidth={glow ? (installed ? 2 : 1.2) : installed ? 1.5 : 0.6}
        strokeOpacity={glow ? 1 : installed ? 0.6 : 0.3}
        strokeDasharray={installed ? 'none' : '3 2'}
      />

      {/* Running pulse */}
      {status === 'running' && (
        <circle cx={cx} cy={cy} r={radius + 3} fill="none" stroke={statusColor} strokeWidth={1}>
          <animate attributeName="r" values={`${radius + 3};${radius + 8};${radius + 3}`} dur="1.5s" repeatCount="indefinite" />
          <animate attributeName="opacity" values="0.6;0;0.6" dur="1.5s" repeatCount="indefinite" />
        </circle>
      )}

      {/* Node circle background — green border for installed, subtle slate for uninstalled */}
      <circle
        cx={cx}
        cy={cy}
        r={radius}
        fill={`url(#${id}-node-bg)`}
        stroke={glow ? (installed ? GREEN_400 : WHITE) : SLATE_600}
        strokeWidth={glow ? 1.2 : 1}
        strokeOpacity={glow ? 0.7 : 0.4}
        cursor="pointer"
      />

      {/* Project icon via foreignObject — GitHub avatar or fallback letter */}
      <foreignObject
        x={cx - iconSize / 2}
        y={cy - iconSize / 2}
        width={iconSize}
        height={iconSize}
      >
        <div
          style={{
            width: iconSize,
            height: iconSize,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: '50%',
            overflow: 'hidden',
            cursor: 'pointer',
          }}
        >
          {!imgFailed ? (
            <img
              src={getAvatarUrl(name)}
              alt={`${displayName} project icon`}
              style={{
                width: iconSize,
                height: iconSize,
                borderRadius: '50%',
                objectFit: 'cover',
              }}
              onError={() => setImgFailed(true)}
              loading="lazy"
            />
          ) : (
            // ai-quality-ignore: node label color reads the --cncf-* theme tokens
            <span style={{
              color: primaryColor,
              fontSize: radius * 0.8,
              fontWeight: 700,
              fontFamily: 'system-ui, sans-serif',
              cursor: 'pointer',
            }}>
              {name.charAt(0).toUpperCase()}
            </span>
          )}
        </div>
      </foreignObject>







      {/* Completed checkmark */}
      {status === 'completed' && (
        <motion.path
          d={`M${cx + radius - 5} ${cy - radius + 2} l2 2 l3 -3`}
          fill="none"
          stroke={WHITE}
          strokeWidth={1}
          strokeLinecap="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 0.3 }}
        />
      )}

      {/* Kubara badge — small "K✓" indicator at bottom-right of node (#8484) */}
      {kubaraChart && (
        <g>
          <circle
            cx={cx + radius - 1}
            cy={cy + radius - 1}
            r={4}
            fill={EMERALD_900}
            stroke={GREEN_500}
            strokeWidth={0.5}
          />
          <text
            x={cx + radius - 1}
            y={cy + radius + 0.5}
            textAnchor="middle"
            fill={EMERALD_300}
            fontSize={4}
            fontWeight="bold"
            fontFamily="system-ui, sans-serif"
          >
            K
          </text>
        </g>
      )}

      {/* Name label — shown on hover (glow) or when completed so project names are always visible */}
      {(glow || status === 'completed') && (() => {
        const shortName = name.length <= PROJECT_NAME_DIRECT_LABEL_MAX ? name : name.replace(/-/g, ' ')
        const labelW = shortName.length * 3 + 6
        const labelY = cy - radius - 8
        return (
          <motion.g
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.08 }}
          >
            <rect
              x={cx - labelW / 2}
              y={labelY - 4.5}
              width={labelW}
              height={8.5}
              rx={2.5}
              fill={SLATE_900}
              fillOpacity={0.9}
              stroke={installed ? GREEN_500_BRIGHT : WHITE}
              strokeWidth={0.3}
              strokeOpacity={0.5}
            />
            <text
              x={cx}
              y={labelY + 1}
              textAnchor="middle"
              fill={SLATE_200}
              fontSize={4.2}
              fontFamily="system-ui, sans-serif"
              fontWeight="600"
            >
              {shortName}
            </text>
          </motion.g>
        )
      })()}
    </motion.g>
  )
}
