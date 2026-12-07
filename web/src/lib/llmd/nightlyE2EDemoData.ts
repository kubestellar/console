/**
 * Demo data for the Nightly E2E Status card.
 *
 * Generates realistic workflow run history for all 15 monitored nightly E2E
 * guide workflows so the card renders correctly without a GitHub token.
 */

import { MS_PER_MINUTE, MS_PER_HOUR, MS_PER_DAY } from '../constants/time'

export interface NightlyWorkflowConfig {
  repo: string
  workflowFile: string
  guide: string
  acronym: string
  platform: 'OCP' | 'GKE' | 'CKS'
  model: string
  gpuType: string
  gpuCount: number
  llmdImages?: Record<string, string>
  otherImages?: Record<string, string>
}

export interface NightlyRun {
  id: number
  status: 'completed' | 'in_progress' | 'queued'
  conclusion: 'success' | 'failure' | 'cancelled' | 'skipped' | 'startup_failure' | null
  createdAt: string
  updatedAt: string
  htmlUrl: string
  runNumber: number
  failureReason?: 'gpu_unavailable' | 'test_failure' | ''
  model: string
  gpuType: string
  gpuCount: number
  event: string
  llmdImages?: Record<string, string>   // per-run resolved images (from workflow artifact)
  otherImages?: Record<string, string>  // per-run non-llm-d images
}

export interface NightlyGuideStatus {
  guide: string
  acronym: string
  platform: 'OCP' | 'GKE' | 'CKS'
  repo: string
  workflowFile: string
  runs: NightlyRun[]
  passRate: number
  trend: 'up' | 'down' | 'steady'
  latestConclusion: string | null
  model: string
  gpuType: string
  gpuCount: number
  llmdImages?: Record<string, string>  // llm-d component → tag
  otherImages?: Record<string, string> // non-llm-d containers → tag
}

// Component image maps per guide type (shared across platforms)
const IMG_CUDA_DEV = { 'llm-d-cuda-dev': 'latest' }
const IMG_PD = { 'llm-d-cuda-dev': 'latest', 'llm-d-routing-sidecar': 'v0.5.0' }
const IMG_PPC = { 'llm-d-cuda-dev': 'latest', 'llm-d-uds-tokenizer': 'v0.5.1-rc1' }
const IMG_WEP = { 'llm-d-cuda-dev': 'latest', 'llm-d-routing-sidecar': 'v0.5.0' }
const IMG_WVA = { 'llm-d-cuda-dev': 'latest', 'llm-d-workload-variant-autoscaler': 'nightly' }

export const NIGHTLY_WORKFLOWS: NightlyWorkflowConfig[] = [
  // GKE — vLLM variant of each guide family on the GKE GPU pool (H100 nodes)
  { repo: 'llm-d/llm-d', workflowFile: 'nightly-e2e-optimized-baseline-gke-acc-gpu-vllm-x.yaml', guide: 'Optimized Baseline', acronym: 'IS', platform: 'GKE', model: 'Qwen/Qwen3-32B', gpuType: 'H100', gpuCount: 4, llmdImages: IMG_CUDA_DEV },
  { repo: 'llm-d/llm-d', workflowFile: 'nightly-e2e-pd-disaggregation-gke-acc-gpu-vllm-x.yaml', guide: 'PD Disaggregation', acronym: 'PD', platform: 'GKE', model: 'openai/gpt-oss-120b', gpuType: 'H200', gpuCount: 5, llmdImages: IMG_PD },
  { repo: 'llm-d/llm-d', workflowFile: 'nightly-e2e-wide-ep-gke-acc-gpu-vllm-x.yaml', guide: 'Wide EP', acronym: 'WEP', platform: 'GKE', model: 'deepseek-ai/DeepSeek-R1-0528', gpuType: 'H200', gpuCount: 32, llmdImages: IMG_WEP },
  { repo: 'llm-d/llm-d', workflowFile: 'nightly-e2e-precise-prefix-cache-routing-gke-acc-gpu-vllm-x.yaml', guide: 'Precise Prefix Cache', acronym: 'PPC', platform: 'GKE', model: 'Qwen/Qwen3-32B', gpuType: 'H100', gpuCount: 4, llmdImages: IMG_PPC },
  { repo: 'llm-d/llm-d', workflowFile: 'nightly-e2e-predicted-latency-routing-gke-acc-gpu-vllm-x.yaml', guide: 'Predicted Latency Routing', acronym: 'PLR', platform: 'GKE', model: 'Qwen/Qwen3-32B', gpuType: 'H100', gpuCount: 4, llmdImages: IMG_CUDA_DEV },
  { repo: 'llm-d/llm-d', workflowFile: 'nightly-e2e-workload-autoscaling-keda-epp-gke-acc-gpu-vllm-x.yaml', guide: 'Workload Autoscaling', acronym: 'WA', platform: 'GKE', model: 'Qwen/Qwen3-32B', gpuType: 'H100', gpuCount: 4, llmdImages: IMG_WVA },
  { repo: 'llm-d/llm-d', workflowFile: 'nightly-e2e-flow-control-gke-acc-gpu-vllm-x.yaml', guide: 'Flow Control', acronym: 'FC', platform: 'GKE', model: 'Qwen/Qwen3-32B', gpuType: 'H100', gpuCount: 4, llmdImages: IMG_CUDA_DEV },
  { repo: 'llm-d/llm-d', workflowFile: 'nightly-e2e-pod-snapshot-gke-acc-gpu-vllm-x.yaml', guide: 'Pod Snapshot', acronym: 'PS', platform: 'GKE', model: 'Qwen/Qwen3-32B', gpuType: 'H100', gpuCount: 4, llmdImages: IMG_CUDA_DEV },
  { repo: 'llm-d/llm-d', workflowFile: 'nightly-e2e-multimodal-serving-aggregation-gke-acc-gpu-vllm-x.yaml', guide: 'Multimodal Serving', acronym: 'MM', platform: 'GKE', model: 'Qwen/Qwen3-VL-32B-Instruct', gpuType: 'H200', gpuCount: 16, llmdImages: IMG_CUDA_DEV },
  // OCP — the only OCP nightly workflow left upstream
  { repo: 'llm-d/llm-d', workflowFile: 'nightly-e2e-tiered-prefix-cache-cpu-offloading-ocp.yaml', guide: 'Tiered Prefix Cache', acronym: 'TPC', platform: 'OCP', model: 'Qwen3-32B', gpuType: 'H100', gpuCount: 2, llmdImages: IMG_CUDA_DEV },
  // CKS — vLLM variant of each guide family on the CKS (CoreWeave) GPU cluster
  { repo: 'llm-d/llm-d', workflowFile: 'nightly-e2e-optimized-baseline-cks-acc-gpu-vllm-x.yaml', guide: 'Optimized Baseline', acronym: 'IS', platform: 'CKS', model: 'Qwen/Qwen3-32B', gpuType: 'H200', gpuCount: 4, llmdImages: IMG_CUDA_DEV },
  { repo: 'llm-d/llm-d', workflowFile: 'nightly-e2e-pd-disaggregation-cks-acc-gpu-vllm-x.yaml', guide: 'PD Disaggregation', acronym: 'PD', platform: 'CKS', model: 'openai/gpt-oss-120b', gpuType: 'H200', gpuCount: 5, llmdImages: IMG_PD },
  { repo: 'llm-d/llm-d', workflowFile: 'nightly-e2e-wide-ep-cks-acc-gpu-vllm-x.yaml', guide: 'Wide EP', acronym: 'WEP', platform: 'CKS', model: 'deepseek-ai/DeepSeek-R1-0528', gpuType: 'H200', gpuCount: 32, llmdImages: IMG_WEP },
  { repo: 'llm-d/llm-d', workflowFile: 'nightly-e2e-precise-prefix-cache-routing-cks-acc-gpu-vllm-x.yaml', guide: 'Precise Prefix Cache', acronym: 'PPC', platform: 'CKS', model: 'Qwen/Qwen3-32B', gpuType: 'H200', gpuCount: 4, llmdImages: IMG_PPC },
  { repo: 'llm-d/llm-d', workflowFile: 'nightly-e2e-tiered-prefix-cache-cks-cpu-gpu-vllm-native.yaml', guide: 'Tiered Prefix Cache', acronym: 'TPC', platform: 'CKS', model: 'Qwen/Qwen3-32B', gpuType: 'H200', gpuCount: 4, llmdImages: IMG_CUDA_DEV },
]

// Seeded patterns per guide for deterministic demo data
const DEMO_PATTERNS: Record<string, ('success' | 'failure' | 'in_progress')[]> = {
  // GKE — patterns mirror the real fleet's observed run history
  'Optimized Baseline-GKE': ['success', 'success', 'success', 'success', 'success', 'success', 'success'],
  'PD Disaggregation-GKE': ['success', 'success', 'success', 'success', 'success', 'success', 'success'],
  'Wide EP-GKE': ['failure', 'success', 'success', 'success', 'success', 'success', 'success'],
  'Precise Prefix Cache-GKE': ['success', 'success', 'success', 'success', 'success', 'success', 'success'],
  'Predicted Latency Routing-GKE': ['success', 'success', 'success', 'success', 'success', 'success', 'success'],
  'Workload Autoscaling-GKE': ['success', 'success', 'success', 'success', 'success', 'success', 'success'],
  'Flow Control-GKE': ['success', 'success', 'success', 'success', 'success', 'success', 'in_progress'],
  'Pod Snapshot-GKE': ['failure', 'success', 'success', 'success', 'success', 'success', 'success'],
  'Multimodal Serving-GKE': ['success', 'success', 'success', 'success', 'success', 'success', 'success'],
  // OCP — the fleet's single remaining OCP workflow
  'Tiered Prefix Cache-OCP': ['success', 'success', 'success', 'failure', 'success', 'success', 'success'],
  // CKS
  'Optimized Baseline-CKS': ['success', 'success', 'success', 'success', 'success', 'success', 'success'],
  'PD Disaggregation-CKS': ['success', 'success', 'success', 'success', 'success', 'success', 'success'],
  'Wide EP-CKS': ['failure', 'success', 'success', 'success', 'success', 'success', 'success'],
  'Precise Prefix Cache-CKS': ['success', 'success', 'success', 'success', 'success', 'success', 'success'],
  'Tiered Prefix Cache-CKS': ['success', 'success', 'success', 'success', 'success', 'success', 'success'],
}

function computeTrend(runs: NightlyRun[]): 'up' | 'down' | 'steady' {
  if (runs.length < 4) return 'steady'
  const recent = runs.slice(0, 3)
  const older = runs.slice(3)
  const recentPass = recent.filter(r => r.conclusion === 'success').length / recent.length
  const olderPass = older.filter(r => r.conclusion === 'success').length / older.length
  if (recentPass > olderPass + 0.1) return 'up'
  if (recentPass < olderPass - 0.1) return 'down'
  return 'steady'
}

function computePassRate(runs: NightlyRun[]): number {
  const completed = runs.filter(r => r.status === 'completed')
  if (completed.length === 0) return 0
  return Math.round((completed.filter(r => r.conclusion === 'success').length / completed.length) * 100)
}

export function generateDemoNightlyData(): NightlyGuideStatus[] {
  const now = Date.now()
  const NIGHTLY_START_OFFSET_MS = 2 * MS_PER_HOUR
  const MIN_DURATION_MINUTES = 30
  const DURATION_RANGE_MINUTES = 30

  return NIGHTLY_WORKFLOWS.map((wf, wfIdx) => {
    const key = `${wf.guide}-${wf.platform}`
    const pattern = DEMO_PATTERNS[key] ?? ['success', 'success', 'success', 'success', 'success', 'success', 'success']

    const runs: NightlyRun[] = pattern.map((result, i) => {
      const createdAt = new Date(now - (i * MS_PER_DAY) - NIGHTLY_START_OFFSET_MS)
      const duration = result === 'in_progress' ? 0 : (MIN_DURATION_MINUTES + Math.random() * DURATION_RANGE_MINUTES) * MS_PER_MINUTE
      const updatedAt = result === 'in_progress' ? new Date() : new Date(createdAt.getTime() + duration)

      return {
        id: 10000 + wfIdx * 100 + i,
        status: result === 'in_progress' ? 'in_progress' : 'completed',
        conclusion: result === 'in_progress' ? null : result,
        createdAt: createdAt.toISOString(),
        updatedAt: updatedAt.toISOString(),
        htmlUrl: `https://github.com/${wf.repo}/actions/workflows/${wf.workflowFile}`,
        runNumber: 100 - i,
        model: wf.model,
        gpuType: wf.gpuType,
        gpuCount: wf.gpuCount,
        event: 'schedule',
      }
    })

    return {
      guide: wf.guide,
      acronym: wf.acronym,
      platform: wf.platform,
      repo: wf.repo,
      workflowFile: wf.workflowFile,
      runs,
      passRate: computePassRate(runs),
      trend: computeTrend(runs),
      latestConclusion: runs[0]?.conclusion ?? runs[0]?.status ?? null,
      model: wf.model,
      gpuType: wf.gpuType,
      gpuCount: wf.gpuCount,
      llmdImages: wf.llmdImages,
      otherImages: wf.otherImages,
    }
  })
}
