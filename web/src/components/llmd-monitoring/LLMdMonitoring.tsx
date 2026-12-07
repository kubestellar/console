import { DashboardPage } from '../../lib/dashboards/DashboardPage'
import { getDefaultCards } from '../../config/dashboards'
import { StackProvider } from '../../contexts/StackContext'
import { StackSelector } from '../cards/llmd/StackSelector'

const MONITORING_CARDS_KEY = 'kubestellar-llmd-monitoring-cards'
const DEFAULT_MONITORING_CARDS = getDefaultCards('llm-d-monitoring')

export function LLMdMonitoring() {
  return (
    <StackProvider>
      <DashboardPage
        title="llm-d Monitoring"
        subtitle="EPP health, model endpoint status, and autoscaler overview"
        icon="Activity"
        storageKey={MONITORING_CARDS_KEY}
        defaultCards={DEFAULT_MONITORING_CARDS}
        statsType="clusters"
        headerExtra={<StackSelector />}
      />
    </StackProvider>
  )
}
