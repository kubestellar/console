export interface Metal3Host {
    name: string
    namespace: string
    provisioningState: string
    bmcPowered: string
    online: boolean
    cluster?: string
}

export interface Metal3Status {
    status: 'Healthy' | 'Degraded' | 'Unhealthy' | 'NotInstalled'
    hosts: Metal3Host[]
}
