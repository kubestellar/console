export interface NotaryPod {
    name: string
    namespace: string
    status: string
    ready: string
    component?: string
    cluster?: string
}

export interface NotaryStatus {
    status: 'Healthy' | 'Degraded' | 'Unhealthy' | 'NotInstalled'
    pods: NotaryPod[]
    signerCount: number
}
