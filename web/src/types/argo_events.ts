export interface ArgoEventsEventSource {
    name: string
    namespace: string
    status: string
    cluster?: string
}

export interface ArgoEventsSensor {
    name: string
    namespace: string
    status: string
    triggers: number
    cluster?: string
}

export interface ArgoEventsEventBus {
    name: string
    namespace: string
    status: string
    cluster?: string
}

export interface ArgoEventsStatus {
    status: 'Healthy' | 'Degraded' | 'Unhealthy' | 'NotInstalled'
    eventSources: ArgoEventsEventSource[]
    sensors: ArgoEventsSensor[]
    eventBuses: ArgoEventsEventBus[]
    triggersCount: number
}
