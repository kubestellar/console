export interface VMSingle {
    name: string
    namespace: string
    status: string
    replicas: number
    storage?: string
    cluster?: string
}

export interface VMCluster {
    name: string
    namespace: string
    status: string
    replicas: number
    selects: number
    storages: number
    inserts: number
    cluster?: string
}

export interface VMAlert {
    name: string
    namespace: string
    status: string
    replicas: number
    cluster?: string
}

export interface VictoriaMetricsStatus {
    status: 'Healthy' | 'Degraded' | 'Unhealthy' | 'NotInstalled'
    singles: VMSingle[]
    clusters: VMCluster[]
    alerts: VMAlert[]
    replicas: number
}
