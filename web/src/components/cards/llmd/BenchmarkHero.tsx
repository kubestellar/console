/**
 * BenchmarkHero — Headline summary of latest benchmark results
 *
 * Shows model, hardware, framework, date, hero metrics (throughput, TTFT,
 * TPOT, request latency), delta indicators vs previous run, and a bottom
 * strip with total requests, failure rate, GPU util, and power draw.
 */
import { useMemo, useState, type CSSProperties } from 'react'
import { motion } from 'framer-motion'
import { Zap, Clock, Activity, Cpu, TrendingUp, TrendingDown, ArrowRight, CalendarDays } from 'lucide-react'
import { useCardLoadingState } from '../CardDataContext'
import { useCachedBenchmarkReports, resetBenchmarkStream } from '../../../hooks/useBenchmarkData'
import {
  generateBenchmarkReports,
  getHardwareShort,
  getModelShort,
  CONFIG_COLORS } from '../../../lib/llmd/benchmarkMockData'
import { useTranslation } from 'react-i18next'

const TIME_RANGE_OPTIONS = [
  { value: '30d', label: '30 days' },
  { value: '60d', label: '60 days' },
  { value: '90d', label: '90 days' },
  { value: '120d', label: '120 days' },
  { value: '0', label: 'All time' },
]

function fmtNum(n: number, decimals = 0): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`
  return n.toFixed(decimals)
}

/** Percent change from the baseline, or null when either run has no usable value to compare. */
function percentChange(value: number | undefined, baseline: number | undefined): number | null {
  if (value === undefined || !baseline) return null
  return (value / baseline - 1) * 100
}

function Delta({ value, invert = false }: { value: number; invert?: boolean }) {
  const positive = invert ? value < 0 : value > 0
  const color = positive ? 'text-green-400' : 'text-red-400'
  const Icon = positive ? TrendingUp : TrendingDown
  return (
    <span className={`inline-flex items-center gap-0.5 text-xs font-medium ${color}`}>
      <Icon size={11} />
      {Math.abs(value).toFixed(1)}%
    </span>
  )
}

function HeroMetric({
  label,
  value,
  unit,
  delta,
  color,
  icon: Icon,
  invertDelta = false,
  delay = 0 }: {
  label: string
  value: string
  unit: string
  delta: number | null
  color: string
  icon: typeof Zap
  invertDelta?: boolean
  delay?: number
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay }}
      className="flex-1 bg-secondary/60 border border-border/50 rounded-xl p-4 relative overflow-hidden group"
      style={{ '--metric-color': color } as CSSProperties}
    >
      <div
        className="absolute inset-0 opacity-[0.04] group-hover:opacity-[0.08] transition-opacity"
        style={{ background: 'radial-gradient(ellipse at 50% 0%, var(--metric-color), transparent 70%)' }}
      />
      <div className="relative">
        <div className="flex items-center gap-1.5 mb-2">
          <Icon size={13} className="text-(--metric-color)" />
          <span className="text-xs text-muted-foreground uppercase tracking-wider font-medium">{label}</span>
        </div>
        <div className="flex items-baseline gap-1.5">
          <span className="text-2xl font-bold text-white tracking-tight">{value}</span>
          <span className="text-xs text-muted-foreground">{unit}</span>
        </div>
        {delta !== null && (
          <div className="mt-1.5">
            <Delta value={delta} invert={invertDelta} />
          </div>
        )}
      </div>
    </motion.div>
  )
}

export function BenchmarkHero() {
  const { t } = useTranslation()
  const { data: liveReports, isDemoFallback, isFailed, consecutiveFailures, isLoading, isRefreshing, currentSince, lastRefresh } = useCachedBenchmarkReports()
  const effectiveReports = isDemoFallback ? generateBenchmarkReports() : (liveReports ?? [])
  const hasData = effectiveReports.length > 0
  useCardLoadingState({ isLoading: isLoading && !hasData, hasAnyData: hasData, isDemoData: isDemoFallback, isFailed, consecutiveFailures, isRefreshing, lastRefresh })

  const [customDays, setCustomDays] = useState('')
  const [showCustom, setShowCustom] = useState(false)

  const handleTimeRangeChange = (value: string) => {
    if (value === 'custom') {
      setShowCustom(true)
      return
    }
    setShowCustom(false)
    resetBenchmarkStream(value)
  }

  const handleCustomSubmit = () => {
    const days = parseInt(customDays, 10)
    if (days > 0) {
      setShowCustom(false)
      resetBenchmarkStream(`${days}d`)
    }
  }

  const { latest, prev, engine, gpuMetrics } = useMemo(() => {
    const reports = effectiveReports
    if (reports.length === 0) return { latest: null, prev: null, engine: null, gpuMetrics: [] }

    // Pick the best llm-d disaggregated result as "latest"
    const llmdReports = reports.filter(r =>
      r.scenario.stack.some(c => c.standardized.role === 'prefill')
    )
    const best = llmdReports.sort((a, b) => {
      const ta = a.results.request_performance.aggregate.throughput.output_token_rate?.mean ?? 0
      const tb = b.results.request_performance.aggregate.throughput.output_token_rate?.mean ?? 0
      return tb - ta
    })[0] ?? reports[0]

    if (!best) return { latest: null, prev: null, engine: null, gpuMetrics: [] }

    // Find a standalone baseline as "previous"
    const eng = best.scenario.stack.find(c => c.standardized.kind === 'inference_engine')
    const baseline = reports.find(r => {
      if (r === best) return false
      const e = r.scenario.stack.find(c => c.standardized.kind === 'inference_engine')
      return e?.standardized.model?.name === eng?.standardized.model?.name
        && e?.standardized.accelerator?.model === eng?.standardized.accelerator?.model
        && e?.standardized.tool === 'vllm'
    })

    const gpuM = best.results.observability?.metrics ?? []
    return { latest: best, prev: baseline, engine: eng, gpuMetrics: gpuM }
  }, [effectiveReports])

  if (!latest) return <div className="p-5 h-full flex items-center justify-center text-muted-foreground text-sm">No benchmark data available</div>

  const agg = latest.results.request_performance.aggregate
  const prevAgg = prev?.results.request_performance.aggregate

  const throughput = agg.throughput.output_token_rate?.mean ?? 0
  const ttft = (agg.latency.time_to_first_token?.p50 ?? 0) * 1000
  const tpot = (agg.latency.time_per_output_token?.p50 ?? 0) * 1000
  const reqLat = (agg.latency.request_latency?.p50 ?? 0) * 1000

  const hw = getHardwareShort(engine?.standardized.accelerator?.model ?? '')
  const model = getModelShort(engine?.standardized.model?.name ?? '')
  const roles = latest.scenario.stack.map(c => c.standardized.role).filter(Boolean)
  const eid = latest.run.eid ?? ''
  const roleStrings = roles as string[]
  const hasPrefill = roleStrings.includes('prefill')
  const hasReplica = roleStrings.includes('replica')
  const config = hasReplica || eid.includes('standalone')
    ? 'standalone'
    : hasPrefill || eid.includes('modelservice')
      ? 'disaggregated'
      : 'scheduling'

  const gpuUtil = gpuMetrics.find(m => m.name.includes('gpu_util'))?.samples?.[0]?.value ?? 0
  const gpuPower = gpuMetrics.find(m => m.name.includes('gpu_power'))?.samples?.[0]?.value ?? 0

  return (
    <div className="p-5 min-h-full flex flex-col gap-4">
      {/* Top row: Run info + time range filter */}
      <div className="flex flex-wrap items-center justify-between gap-y-2 flex-shrink-0 min-w-0">
        <div
          className="flex items-center gap-3 min-w-0"
          style={{ '--config-color': CONFIG_COLORS[config] } as CSSProperties}
        >
          <motion.div
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            className="p-2 rounded-xl shrink-0 bg-(--config-color)/20"
          >
            <Zap size={20} className="text-(--config-color)" />
          </motion.div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-white font-semibold text-lg truncate">{model}</span>
              <ArrowRight size={14} className="text-muted-foreground shrink-0" />
              <span className="text-foreground font-medium">{hw}</span>
              <span className="text-xs px-2 py-0.5 rounded-full font-medium whitespace-nowrap bg-(--config-color)/20 text-(--config-color)">
                {config}
              </span>
            </div>
            <div className="text-xs text-muted-foreground mt-0.5 truncate">
              {engine?.standardized.tool} {engine?.standardized.tool_version?.split(':').pop()} &middot;{' '}
              {new Date(latest.run.time.start).toLocaleDateString()} &middot;{' '}
              {latest.run.time.duration.replace('PT', '').replace('S', 's')}
            </div>
          </div>
        </div>
        {/* Time range filter */}
        <div className="flex items-center gap-2">
          <CalendarDays size={13} className="text-muted-foreground" />
          <select
            value={TIME_RANGE_OPTIONS.some(o => o.value === currentSince) ? currentSince : 'custom'}
            onChange={e => handleTimeRangeChange(e.target.value)}
            className="bg-secondary border border-border rounded-lg px-2.5 py-1 text-xs text-white appearance-none cursor-pointer hover:border-border transition-colors"
          >
            {TIME_RANGE_OPTIONS.map(opt => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
            <option value="custom">{t('selectors.custom')}</option>
          </select>
          {showCustom && (
            <div className="flex items-center gap-1">
              <input
                type="number"
                min={1}
                max={365}
                placeholder="days"
                value={customDays}
                onChange={e => setCustomDays(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleCustomSubmit()}
                className="bg-secondary border border-border rounded px-2 py-1 text-xs text-white w-16"
                autoFocus
              />
              <button
                onClick={handleCustomSubmit}
                className="px-2 py-1 bg-blue-500/20 text-blue-400 rounded text-xs hover:bg-blue-500/30 transition-colors"
              >
                Go
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Hero metrics row */}
      <div className="grid grid-cols-2 @md:grid-cols-4 gap-3 flex-1 shrink-0">
        <HeroMetric
          label="Output Throughput"
          value={fmtNum(throughput)}
          unit="tok/s"
          delta={percentChange(agg.throughput.output_token_rate?.mean, prevAgg?.throughput.output_token_rate?.mean)}
          color="#3b82f6" // ai-quality-ignore: chart/SVG color, raw value required
          icon={Zap}
          delay={0.1}
        />
        <HeroMetric
          label="TTFT (p50)"
          value={fmtNum(ttft, 1)}
          unit="ms"
          delta={percentChange(agg.latency.time_to_first_token?.p50, prevAgg?.latency.time_to_first_token?.p50)}
          color="#f59e0b" // ai-quality-ignore: chart/SVG color, raw value required
          icon={Clock}
          invertDelta
          delay={0.2}
        />
        <HeroMetric
          label="TPOT (p50)"
          value={fmtNum(tpot, 2)}
          unit="ms/tok"
          delta={percentChange(agg.latency.time_per_output_token?.p50, prevAgg?.latency.time_per_output_token?.p50)}
          color="#8b5cf6" // ai-quality-ignore: chart/SVG color, raw value required
          icon={Activity}
          invertDelta
          delay={0.3}
        />
        <HeroMetric
          label="Req Latency (p50)"
          value={fmtNum(reqLat, 0)}
          unit="ms"
          delta={percentChange(agg.latency.request_latency?.p50, prevAgg?.latency.request_latency?.p50)}
          color="#10b981" // ai-quality-ignore: chart/SVG color, raw value required
          icon={Clock}
          invertDelta
          delay={0.4}
        />
      </div>

      {/* Bottom strip */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1 px-1 text-xs text-muted-foreground flex-shrink-0">
        <div className="flex items-center gap-1.5">
          <span className="text-muted-foreground">Requests:</span>
          <span className="text-white font-mono">{agg.requests.total.toLocaleString()}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-muted-foreground">Failures:</span>
          <span className={`font-mono ${agg.requests.failures > 0 ? 'text-red-400' : 'text-green-400'}`}>
            {agg.requests.failures === 0 ? '0' : agg.requests.failures}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <Cpu size={11} className="text-muted-foreground" />
          <span className="text-muted-foreground">GPU Util:</span>
          <span className="text-white font-mono">{gpuUtil.toFixed(0)}%</span>
        </div>
        <div className="flex items-center gap-1.5">
          <Zap size={11} className="text-muted-foreground" />
          <span className="text-muted-foreground">Power:</span>
          <span className="text-white font-mono">{gpuPower.toFixed(0)}W</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-muted-foreground">GPUs:</span>
          <span className="text-white font-mono">{engine?.standardized.accelerator?.count ?? 1}x {hw}</span>
        </div>
      </div>
    </div>
  )
}

export default BenchmarkHero
