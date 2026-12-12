export interface KubeflowRun {
    name: string
    namespace: string
    status: string
    cluster?: string
}

export interface KubeflowNotebook {
    name: string
    namespace: string
    status: string
    cluster?: string
}

export interface KubeflowStatus {
    status: 'Healthy' | 'Degraded' | 'Unhealthy' | 'NotInstalled'
    runs: KubeflowRun[]
    notebooks: KubeflowNotebook[]
    experiments: number
}
