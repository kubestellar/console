/**
 * Velero Backup Status Card Configuration
 *
 * Velero is a CNCF incubating backup and disaster-recovery tool. This
 * card surfaces Backup CR phases with completion timestamps and failure
 * counts, plus BackupStorageLocation health, so operators can spot
 * failed backups and unavailable storage substrates.
 */

import type { UnifiedCardConfig } from '../../lib/unified/types'

export const veleroBackupConfig: UnifiedCardConfig = {
  type: 'velero_backup',
  title: 'Velero Backup',
  category: 'cluster-health',
  description: 'Velero backup phases, completion timestamps, failure reasons, and BackupStorageLocation health.',
  icon: 'ShieldCheck',
  iconColor: 'text-green-400',
  defaultWidth: 6,
  defaultHeight: 4,
  dataSource: { type: 'hook', hook: 'useCachedVeleroBackupStatus' },
  isDemoData: false,
  isLive: true,
  content: {
    type: 'custom',
    componentName: 'VeleroBackup',
  },
  emptyState: {
    icon: 'ShieldCheck',
    title: 'Velero not detected',
    message: 'No Velero Backup or BackupStorageLocation CRDs found on connected clusters. Install Velero to monitor backup health.',
    variant: 'info',
  },
  loadingState: {
    type: 'custom',
  },
}

export default veleroBackupConfig
