import { Check, X } from 'lucide-react'
import type { TestResultState } from './notificationSettings.types'
import { cn } from '../../../lib/cn'

/**
 * Shared banner for a notification channel's test result (#25715).
 *
 * All four notification settings sections (Slack, Email, PagerDuty,
 * OpsGenie) rendered this banner inline with copy-pasted class strings
 * that had already drifted apart (Slack and Email carried a duplicated
 * `border border-...` pair from the base class; PagerDuty and OpsGenie
 * did not). The color contract is the design-system status pattern the
 * rest of the console already uses: bg-*-500/10 with border-*-500/20
 * for the container, text-status-* for the icon and message.
 */
export function NotificationTestResultBanner({ testResult }: { testResult: TestResultState }) {
  return (
    <div
      role="status"
      className={cn(
        'flex items-start gap-2 p-3 rounded-lg border',
        testResult.success
          ? 'bg-green-500/10 border-green-500/20'
          : 'bg-red-500/10 border-red-500/20'
      )}
    >
      {testResult.success ? (
        <Check className="w-4 h-4 text-status-success shrink-0 mt-0.5" />
      ) : (
        <X className="w-4 h-4 text-status-error shrink-0 mt-0.5" />
      )}
      <p className={cn('text-sm', testResult.success ? 'text-status-success' : 'text-status-error')}>
        {testResult.message}
      </p>
    </div>
  )
}
