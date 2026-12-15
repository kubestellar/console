/**
 * Technical Acronym Component
 *
 * Provides tooltips for technical abbreviations and Kubernetes terminology
 * using the existing PortalTooltip component.
 */
import { Suspense, ReactNode } from 'react'
import { safeLazy } from '../../lib/safeLazy'

// PortalTooltip statically imports framer-motion (motion, AnimatePresence),
// and this module is reached eagerly from the Clusters landing page
// (StatsOverview imports wrapAbbreviations). Deferring it behind safeLazy
// keeps the framer-motion/motion-dom module set (~260 modules) out of the
// app-routes entry chunk (issue #25883); tooltips render through Suspense
// the same way the login page defers its globe animation.
const PortalTooltip = safeLazy(() => import('../cards/llmd/shared/PortalTooltip'), 'PortalTooltip')

// Comprehensive mapping of technical abbreviations used in the console
export const TECHNICAL_ACRONYMS: Record<string, { full: string; desc: string }> = {
  // Compute Resources
  CPU: { 
    full: 'Central Processing Unit', 
    desc: 'The primary processor that executes instructions and manages workloads' 
  },
  GPU: { 
    full: 'Graphics Processing Unit', 
    desc: 'Hardware accelerator used for parallel processing, AI/ML workloads, and graphics' 
  },
  
  // Storage
  PVC: { 
    full: 'Persistent Volume Claim', 
    desc: 'Request for storage by a pod, bound to a Persistent Volume' 
  },
  PV: { 
    full: 'Persistent Volume', 
    desc: 'Cluster-level storage resource provisioned by an administrator or dynamically' 
  },
  
  // Security & Access Control
  RBAC: { 
    full: 'Role-Based Access Control', 
    desc: 'Authorization mechanism that regulates access to resources based on roles' 
  },
  CRD: { 
    full: 'Custom Resource Definition', 
    desc: 'Extension of Kubernetes API that defines custom resource types' 
  },
  
  // Kubernetes Resources
  ConfigMap: { 
    full: 'Configuration Map', 
    desc: 'Stores configuration data as key-value pairs for pods to consume' 
  },
  ConfigMaps: { 
    full: 'Configuration Maps', 
    desc: 'Store configuration data as key-value pairs for pods to consume' 
  },
  Secret: { 
    full: 'Kubernetes Secret', 
    desc: 'Stores sensitive data like passwords, tokens, or keys with encryption at rest' 
  },
  Secrets: { 
    full: 'Kubernetes Secrets', 
    desc: 'Store sensitive data like passwords, tokens, or keys with encryption at rest' 
  },
  
  // Pod Status & Errors
  OOMKilled: { 
    full: 'Out Of Memory Killed', 
    desc: 'Container was terminated because it exceeded its memory limit' 
  },
  CrashLoopBackOff: { 
    full: 'Crash Loop Back Off', 
    desc: 'Pod is repeatedly crashing and Kubernetes is backing off restart attempts' 
  },
  
  // Plural compute resources
  CPUs: {
    full: 'Central Processing Units',
    desc: 'The primary processors that execute instructions and manage workloads'
  },
  GPUs: {
    full: 'Graphics Processing Units',
    desc: 'Hardware accelerators used for parallel processing, AI/ML workloads, and graphics'
  },

  // Accelerator types
  TPU: {
    full: 'Tensor Processing Unit',
    desc: 'Google-designed hardware accelerator optimized for machine learning and neural network computations'
  },
  TPUs: {
    full: 'Tensor Processing Units',
    desc: 'Google-designed hardware accelerators optimized for machine learning and neural network computations'
  },
  AIU: {
    full: 'AI Accelerator Unit',
    desc: 'Purpose-built processor for accelerating artificial intelligence and deep learning workloads'
  },
  AIUs: {
    full: 'AI Accelerator Units',
    desc: 'Purpose-built processors for accelerating artificial intelligence and deep learning workloads'
  },
  XPU: {
    full: 'Cross-architecture Processing Unit',
    desc: 'Heterogeneous accelerator supporting multiple compute paradigms (CPU, GPU, FPGA, and more)'
  },
  XPUs: {
    full: 'Cross-architecture Processing Units',
    desc: 'Heterogeneous accelerators supporting multiple compute paradigms (CPU, GPU, FPGA, and more)'
  },

  // GPU memory
  VRAM: {
    full: 'Video RAM',
    desc: 'Dedicated GPU memory used to store frame buffers, textures, and model weights during inference'
  },

  // GPU partitioning
  MIG: {
    full: 'Multi-Instance GPU',
    desc: 'NVIDIA technology that partitions a single GPU into multiple isolated instances for shared workloads'
  },

  // GPU compute API
  CUDA: {
    full: 'Compute Unified Device Architecture',
    desc: 'NVIDIA parallel computing platform and API for GPU-accelerated applications'
  },

  // Multi-Cluster Services
  MCS: { 
    full: 'Multi-Cluster Services', 
    desc: 'Kubernetes API for service discovery and connectivity across clusters' 
  },
  
  // Operators & Lifecycle
  OLM: { 
    full: 'Operator Lifecycle Manager', 
    desc: 'Manages installation, updates, and lifecycle of Kubernetes operators' 
  },
  
  // Autoscaling
  HPA: {
    full: 'Horizontal Pod Autoscaler',
    desc: 'Automatically scales the number of pods based on CPU utilization or custom metrics'
  },
  
  // Metrics & Monitoring
  MTTR: {
    full: 'Mean Time To Recovery',
    desc: 'Average time taken to recover from a failure or incident'
  },
}

// Convenience component for displaying technical acronyms with tooltips
interface TechnicalAcronymProps {
  term: string
  className?: string
  children?: ReactNode
}

export function TechnicalAcronym({ term, className = '', children }: TechnicalAcronymProps) {
  const def = TECHNICAL_ACRONYMS[term]
  
  // If no definition exists, render without tooltip
  if (!def) {
    return <span className={className}>{children || term}</span>
  }

  return (
    <Suspense fallback={<span className={className}>{children || term}</span>}>
      <PortalTooltip
        className={className}
        content={
          <>
            <span className="font-semibold text-white">{def.full}</span>
            <br />
            <span className="text-muted-foreground">{def.desc}</span>
          </>
        }
      >
        {children || term}
      </PortalTooltip>
    </Suspense>
  )
}

// Status indicator tooltips
export const STATUS_TOOLTIPS: Record<string, string> = {
  healthy: 'All checks passing, resource is functioning normally',
  error: 'Critical failure detected, immediate attention required',
  warning: 'Non-critical issue detected, may require attention',
  critical: 'Severe error state, service may be unavailable',
  pending: 'Resource is being created or waiting for conditions to be met',
  loading: 'Status is being determined',
  unknown: 'Status cannot be determined',
  unreachable: 'Resource or cluster is not responding',
}

// Helper to wrap technical abbreviations in a string with tooltip components
export function wrapAbbreviations(text: string): ReactNode {
  // Order matters - longer terms first to avoid partial matches
  const abbreviations = [
    'ConfigMaps', 'ConfigMap', 'CrashLoopBackOff', 'OOMKilled',
    'RBAC', 'CRD', 'PVC', 'HPA', 'MTTR',
    'GPUs', 'GPU', 'CPUs', 'CPU',
    'TPUs', 'TPU', 'AIUs', 'AIU', 'XPUs', 'XPU',
    'VRAM', 'CUDA', 'MIG', 'OLM', 'MCS', 'Secrets', 'Secret',
  ]
  const pattern = new RegExp(`\\b(${abbreviations.join('|')})\\b`, 'g')
  const parts: ReactNode[] = []
  let lastIndex = 0
  for (const match of text.matchAll(pattern)) {
    if (match.index !== undefined && match.index > lastIndex) {
      parts.push(text.substring(lastIndex, match.index))
    }
    if (match.index !== undefined) {
      parts.push(
        <TechnicalAcronym key={`${match.index}-${match[0]}`} term={match[0]}>
          {match[0]}
        </TechnicalAcronym>
      )
      lastIndex = match.index + match[0].length
    }
  }
  if (lastIndex < text.length) {
    parts.push(text.substring(lastIndex))
  }
  return parts.length > 0 ? parts : text
}

export default TechnicalAcronym
