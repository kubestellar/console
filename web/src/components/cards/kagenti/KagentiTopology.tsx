import { useMemo } from 'react'
import { Bot, Wrench } from 'lucide-react'
import { useKagentiAgents, useKagentiTools, type KagentiAgent, type KagentiTool } from '../../../hooks/mcp/kagenti'
import { useCardLoadingState } from '../CardDataContext'
import { useTranslation } from 'react-i18next'

const SVG_FONT_STYLE = { fontFamily: 'var(--font-family)' } as const

const MAX_NODE_LABEL_DISPLAY = 16
const TRUNCATED_NODE_LABEL = 14

const FRAMEWORK_COLORS: Record<string, string> = {
  langgraph: '#60a5fa', // ai-quality-ignore: chart/SVG color, raw value required
  crewai: '#34d399', // ai-quality-ignore: chart/SVG color, raw value required
  ag2: '#fb923c', // ai-quality-ignore: chart/SVG color, raw value required
  generic: '#9ca3af', // ai-quality-ignore: chart/SVG color, raw value required
}
/** Tool node stroke — design-system muted foreground token (SVG resolves the CSS variable live, so it follows theme switches) */
const TOOL_NODE_COLOR = 'hsl(var(--muted-foreground))'

interface TopoNode {
  id: string
  label: string
  type: 'agent' | 'tool'
  cluster: string
  color: string
  x: number
  y: number
}

interface TopoEdge {
  from: string
  to: string
}

export function KagentiTopology({ config }: { config?: Record<string, unknown> }) {
  const { t } = useTranslation('cards')
  const cluster = config?.cluster as string | undefined
  const { data: agents, isLoading: agentsLoading, isRefreshing: agentsRefreshing, isDemoFallback: agentsDemo } = useKagentiAgents({ cluster })
  const { data: tools, isLoading: toolsLoading, isRefreshing: toolsRefreshing, isDemoFallback: toolsDemo } = useKagentiTools({ cluster })

  const hasData = agents.length > 0 || tools.length > 0
  useCardLoadingState({
    isLoading: (agentsLoading || toolsLoading) && !hasData,
    isRefreshing: agentsRefreshing || toolsRefreshing,
    hasAnyData: hasData,
    isDemoData: agentsDemo || toolsDemo,
  })

  const { nodes, edges } = useMemo(() => {
    const nodesMap: TopoNode[] = []
    const edgesArr: TopoEdge[] = []

    // Group by cluster
    const clusterSet = new Set([...agents.map((a: KagentiAgent) => a.cluster), ...tools.map((t: KagentiTool) => t.cluster)])
    const clusters = Array.from(clusterSet)

    let yOffset = 40
    clusters.forEach(cl => {
      const clAgents = agents.filter((a: KagentiAgent) => a.cluster === cl)
      const clTools = tools.filter((t: KagentiTool) => t.cluster === cl)

      // Layout agents on the left, tools on the right
      const leftX = 80
      const rightX = 320
      const rowHeight = 50

      clAgents.forEach((agent: KagentiAgent, i: number) => {
        const id = `agent-${cl}-${agent.name}`
        nodesMap.push({
          id,
          label: agent.name,
          type: 'agent',
          cluster: cl,
          color: FRAMEWORK_COLORS[agent.framework] || FRAMEWORK_COLORS.generic,
          x: leftX,
          y: yOffset + i * rowHeight,
        })

        // Connect each agent to co-located tools (simplified topology)
        clTools.forEach((tool: KagentiTool) => {
          edgesArr.push({ from: id, to: `tool-${cl}-${tool.name}` })
        })
      })

      clTools.forEach((tool: KagentiTool, i: number) => {
        nodesMap.push({
          id: `tool-${cl}-${tool.name}`,
          label: tool.toolPrefix || tool.name,
          type: 'tool',
          cluster: cl,
          color: TOOL_NODE_COLOR,
          x: rightX,
          y: yOffset + i * rowHeight,
        })
      })

      yOffset += Math.max(clAgents.length, clTools.length) * rowHeight + 30
    })

    return { nodes: nodesMap, edges: edgesArr }
  }, [agents, tools])

  if (agentsLoading || toolsLoading) {
    return (
      <div className="h-full flex flex-col min-h-card p-4 animate-pulse">
        <div className="flex-1 bg-secondary rounded-lg" />
      </div>
    )
  }

  if (nodes.length === 0) {
    return (
      <div className="h-full flex flex-col min-h-card items-center justify-center text-muted-foreground text-xs">
        {t('kagentiTopology.noAgentsOrTools')}
      </div>
    )
  }

  const svgHeight = Math.max(200, nodes.reduce((max, n) => Math.max(max, n.y + 40), 0))

  return (
    <div className="h-full flex flex-col min-h-card">
      {/* Legend */}
      <div className="flex items-center gap-4 px-3 pt-2 pb-1 text-xs text-muted-foreground">
        <div className="flex items-center gap-1">
          <div className="w-2.5 h-2.5 rounded-full border-2 border-blue-400" />
          <span>{t('kagentiTopology.agent')}</span>
        </div>
        <div className="flex items-center gap-1">
          <div className="w-2.5 h-2.5 rounded bg-muted-foreground/50" />
          <span>{t('kagentiTopology.mcpTool')}</span>
        </div>
        <div className="flex items-center gap-1">
          <div className="w-6 h-0 border-t border-dashed border-muted-foreground/50" />
          <span>{t('kagentiTopology.connection')}</span>
        </div>
      </div>

      {/* SVG graph */}
      <div className="flex-1 overflow-auto px-2 pb-2">
        <svg width="100%" height={svgHeight} viewBox={`0 0 420 ${svgHeight}`} className="w-full" style={SVG_FONT_STYLE}>
          {/* Edges */}
          {edges.map((edge, i) => {
            const from = nodes.find(n => n.id === edge.from)
            const to = nodes.find(n => n.id === edge.to)
            if (!from || !to) return null
            return (
              <line
                key={i}
                x1={from.x + 12}
                y1={from.y}
                x2={to.x - 12}
                y2={to.y}
                stroke="#4b5563" // ai-quality-ignore: chart/SVG color, raw value required
                strokeWidth={1}
                strokeDasharray="4 4"
                opacity={0.5}
              />
            )
          })}

          {/* Nodes */}
          {nodes.map(node => (
            <g key={node.id}>
              {node.type === 'agent' ? (
                <>
                  <circle cx={node.x} cy={node.y} r={14} fill={node.color} opacity={0.15} />
                  <circle cx={node.x} cy={node.y} r={10} fill="none" stroke={node.color} strokeWidth={2} />
                  <Bot x={node.x - 5} y={node.y - 5} width={10} height={10} className="text-white" />
                </>
              ) : (
                <>
                  <rect x={node.x - 12} y={node.y - 12} width={24} height={24} rx={4} fill={node.color} opacity={0.15} />
                  <rect x={node.x - 9} y={node.y - 9} width={18} height={18} rx={3} fill="none" stroke={node.color} strokeWidth={1.5} />
                  <Wrench x={node.x - 5} y={node.y - 5} width={10} height={10} className="text-muted-foreground" />
                </>
              )}
              <text
                x={node.type === 'agent' ? node.x - 60 : node.x + 20}
                y={node.y + 4}
                fill="currentColor"
                fontSize={14}
                textAnchor={node.type === 'agent' ? 'end' : 'start'}
                className="select-none text-muted-foreground"
              >
                {node.label.length > MAX_NODE_LABEL_DISPLAY ? node.label.slice(0, TRUNCATED_NODE_LABEL) + '...' : node.label}
              </text>
            </g>
          ))}
        </svg>
      </div>
    </div>
  )
}
