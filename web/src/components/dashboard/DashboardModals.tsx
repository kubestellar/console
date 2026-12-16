import { Suspense } from 'react'
import { safeLazy } from '../../lib/safeLazy'
import { DeployConfirmDialog } from '../deploy/DeployConfirmDialog'
import type { DashboardState } from './DashboardState'

/**
 * Dashboard modals container component.
 * Health status indicators are managed by DashboardHealthIndicator in the parent DashboardView.
 * This component coordinates modal state for card configuration, customization, and deployment.
 */

const DashboardCustomizer = safeLazy(() => import('./customizer/DashboardCustomizer'), 'DashboardCustomizer')
const ConfigureCardModal = safeLazy(() => import('./ConfigureCardModal'), 'ConfigureCardModal')
// Lazy-load the widget-export modal (issue #25883): it was the last modal here
// still statically imported, and its import graph (the modal content tree plus
// lib/widgets' registry and code-generator template stack, ~20 modules) landed
// in the eagerly loaded app-routes chunk via Dashboard -> DashboardView ->
// this file. CardWrapper.tsx already lazy-loads the same modal this way.
const WidgetExportModal = safeLazy(() => import('../widgets/WidgetExportModal'), 'WidgetExportModal')

type DashboardModalsProps = Pick<DashboardState,
  'addCardSearch' |
  'canRedo' |
  'canUndo' |
  'dashboard' |
  'handleAddCards' |
  'handleApplyTemplate' |
  'handleCardConfigured' |
  'handleCloseConfigureCard' |
  'handleCloseCustomizer' |
  'handleCloseWidgetExport' |
  'handleConfirmDeploy' |
  'handleCreateCardFromAI' |
  'handleExportDashboard' |
  'handleSetPendingDeploy' |
  'isAddCardModalOpen' |
  'isConfigureCardOpen' |
  'isCustomized' |
  'isWidgetExportOpen' |
  'localCards' |
  'pendingDeploy' |
  'redo' |
  'reset' |
  'selectedCard' |
  'studioInitialSection' |
  'studioWidgetCardType' |
  'undo'>

export function DashboardModals({
  addCardSearch,
  canRedo,
  canUndo,
  dashboard,
  handleAddCards,
  handleApplyTemplate,
  handleCardConfigured,
  handleCloseConfigureCard,
  handleCloseCustomizer,
  handleCloseWidgetExport,
  handleConfirmDeploy,
  handleCreateCardFromAI,
  handleExportDashboard,
  handleSetPendingDeploy,
  isAddCardModalOpen,
  isConfigureCardOpen,
  isCustomized,
  isWidgetExportOpen,
  localCards,
  pendingDeploy,
  redo,
  reset,
  selectedCard,
  studioInitialSection,
  studioWidgetCardType,
  undo,
}: DashboardModalsProps) {
  const currentCardTypes = localCards.map(card => {
    if (card.card_type === 'dynamic_card' && card.config?.dynamicCardId) {
      return `dynamic_card::${card.config.dynamicCardId as string}`
    }
    return card.card_type
  })

  return (
    <>
      <Suspense fallback={null}>
        <DashboardCustomizer
          isOpen={isAddCardModalOpen}
          onClose={handleCloseCustomizer}
          dashboardName={dashboard?.name || 'Main Dashboard'}
          onAddCards={handleAddCards}
          existingCardTypes={currentCardTypes}
          initialSection={studioInitialSection}
          initialWidgetCardType={studioWidgetCardType}
          initialSearch={addCardSearch}
          onApplyTemplate={handleApplyTemplate}
          onExport={handleExportDashboard}
          onReset={() => reset('replace')}
          isCustomized={isCustomized}
          onUndo={undo}
          onRedo={redo}
          canUndo={canUndo}
          canRedo={canRedo}
        />
      </Suspense>

      <Suspense fallback={null}>
        <ConfigureCardModal
          isOpen={isConfigureCardOpen}
          card={selectedCard}
          onClose={handleCloseConfigureCard}
          onSave={handleCardConfigured}
          onCreateCard={handleCreateCardFromAI}
        />
      </Suspense>

      <Suspense fallback={null}>
        <WidgetExportModal
          isOpen={isWidgetExportOpen}
          onClose={handleCloseWidgetExport}
        />
      </Suspense>

      <DeployConfirmDialog
        isOpen={pendingDeploy !== null}
        onClose={() => handleSetPendingDeploy(null)}
        onConfirm={handleConfirmDeploy}
        workloadName={pendingDeploy?.workloadName ?? ''}
        namespace={pendingDeploy?.namespace ?? ''}
        sourceCluster={pendingDeploy?.sourceCluster ?? ''}
        targetClusters={pendingDeploy?.targetClusters ?? []}
        groupName={pendingDeploy?.groupName}
      />
    </>
  )
}
