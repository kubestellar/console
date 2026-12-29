export interface KubeEdgePod {
    name: string
    status: string
    version: string
    cluster?: string
}

export interface KubeEdgeNode {
    name: string
    status: string
    isEdge: boolean
    cluster?: string
}

export interface KubeEdgeDevice {
    name: string
    namespace: string
    status: string
    cluster?: string
}

export interface KubeEdgeStatus {
    status: 'Healthy' | 'Degraded' | 'Unhealthy' | 'NotInstalled'
    cloudcorePods: KubeEdgePod[]
    nodes: KubeEdgeNode[]
    devices: KubeEdgeDevice[]
    deviceModels: number
}
