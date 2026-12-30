export interface KarpenterPool {
    name: string
    status: string
    nodeClaims: number
    disruptionBudget?: string
    cluster?: string
}

export interface KarpenterClaim {
    name: string
    nodeName?: string
    status: string
    pool?: string
    zone?: string
    instanceType?: string
    cluster?: string
}

export interface KarpenterStatus {
    status: 'Healthy' | 'Degraded' | 'Unhealthy' | 'NotInstalled'
    nodePools: KarpenterPool[]
    nodeClaims: KarpenterClaim[]
    pendingCount: number
    launchedCount: number
}
