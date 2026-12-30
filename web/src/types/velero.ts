export interface VeleroBackup {
    name: string
    namespace: string
    phase: string
    completedAt?: string
    createdAt?: string
    errors: number
    warnings: number
    expiration?: string
    location?: string
    cluster?: string
}

export interface VeleroBSL {
    name: string
    namespace: string
    phase: string
    lastSynced?: string
    cluster?: string
}

export interface VeleroBackupStatus {
    status: 'Healthy' | 'Degraded' | 'Unhealthy' | 'NotInstalled'
    backups: VeleroBackup[]
    locations: VeleroBSL[]
    completedCount: number
    failedCount: number
    lastCompletedAt?: string
    lastError?: string
}
