export interface ArgoRolloutsRollout {
    name: string
    namespace: string
    status: string
    strategy: string
    currentStep: number
    totalSteps: number
    cluster?: string
}

export interface ArgoRolloutsAnalysis {
    name: string
    namespace: string
    status: string
    cluster?: string
}

export interface ArgoRolloutsStatus {
    status: 'Healthy' | 'Degraded' | 'Unhealthy' | 'NotInstalled'
    rollouts: ArgoRolloutsRollout[]
    analysisRuns: ArgoRolloutsAnalysis[]
    experiments: number
}
