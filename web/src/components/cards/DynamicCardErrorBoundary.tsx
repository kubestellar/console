import { Component, type ReactNode, type ErrorInfo } from 'react'
import { AlertTriangle, RefreshCw, RotateCcw } from 'lucide-react'
import { Button } from '../ui/Button'
import { emitError, markErrorReported } from '../../lib/analytics'
import { isChunkLoadError } from '../../lib/chunkErrors'

// Maximum number of retry attempts before disabling the retry button
const MAX_RETRY_ATTEMPTS = 3

interface Props {
  cardId: string
  children: ReactNode
  fallbackTitle?: string
  fallbackMessage?: string
  fallbackRetryLabel?: (retriesLeft: number) => string
  fallbackReloadMessage?: string
  fallbackResetLabel?: string
  onReset?: () => void
  onError?: (error: Error, errorInfo: ErrorInfo) => void
}

interface State {
  hasError: boolean
  error: Error | null
  retryCount: number
  pendingRetry: boolean
}

/**
 * Error boundary for dynamic cards.
 * Catches render crashes and shows a recovery UI instead
 * of crashing neighboring cards.
 * Retry attempts are capped at MAX_RETRY_ATTEMPTS to prevent
 * flooding the console with errors from deterministic render bugs.
 * retryCount only increments when an error occurs after a retry attempt,
 * so successful retries do not consume the limit.
 */
export class DynamicCardErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props)
    this.state = { hasError: false, error: null, retryCount: 0, pendingRetry: false }
  }

  static getDerivedStateFromError(error: Error): Partial<State> | null {
    // Let chunk load errors propagate to the global ChunkErrorBoundary,
    // which auto-reloads the page to pick up fresh chunk references.
    if (isChunkLoadError(error)) {
      return null
    }
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    // Re-throw chunk load errors so ChunkErrorBoundary handles them
    if (isChunkLoadError(error)) {
      throw error
    }

    console.error(`[DynamicCard:${this.props.cardId}] Render error:`, error, errorInfo)
    // Mark as reported so the global window 'error' handler skips it (prevents double-counting)
    markErrorReported(error.message)
    // Pass the Error + componentStack so emitError can derive error_type
    // for the new GA4 custom dimensions added in #9861. cardId already
    // serves as the component_name dimension here.
    emitError('card_render', `[${this.props.cardId}] ${error.message}`, this.props.cardId, {
      error,
      componentStack: errorInfo.componentStack ?? undefined,
    })
    this.props.onError?.(error, errorInfo)
    // Only increment retryCount when the error happens during a retry attempt,
    // so successful retries do not consume the retry budget.
    this.setState((prev) => ({
      retryCount: prev.pendingRetry ? prev.retryCount + 1 : prev.retryCount,
      pendingRetry: false,
    }))
  }

  handleRetry = () => {
    this.setState({ hasError: false, error: null, pendingRetry: true })
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null, retryCount: 0, pendingRetry: false })
    this.props.onReset?.()
  }

  render() {
    if (this.state.hasError) {
      const retriesExhausted = this.state.retryCount >= MAX_RETRY_ATTEMPTS
      const retriesLeft = MAX_RETRY_ATTEMPTS - this.state.retryCount
      const hasResetHandler = Boolean(this.props.onReset)
      return (
        <div
          role="alert"
          className="h-full flex flex-col items-center justify-center p-4 text-center"
        >
          <AlertTriangle className="w-8 h-8 text-red-400 mb-2" aria-hidden="true" />
          <p className="text-sm font-medium text-red-400 mb-1">
            {this.props.fallbackTitle || 'Card Render Error'}
          </p>
          <p className="text-xs text-muted-foreground mb-3 max-w-xs">
            {this.props.fallbackMessage || this.state.error?.message || 'An unexpected error occurred while rendering this card.'}
          </p>
          {retriesExhausted ? (
            <div className="flex flex-col items-center gap-2">
              <p className="text-xs text-muted-foreground">
                {this.props.fallbackReloadMessage || 'Reload the page to try again.'}
              </p>
              {hasResetHandler && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={this.handleReset}
                  icon={<RefreshCw className="w-3 h-3" aria-hidden="true" />}
                >
                  {this.props.fallbackResetLabel || 'Reset Card'}
                </Button>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={this.handleRetry}
                icon={<RotateCcw className="w-3 h-3" aria-hidden="true" />}
              >
                {this.props.fallbackRetryLabel?.(retriesLeft) || `Retry (${retriesLeft} left)`}
              </Button>
              {hasResetHandler && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={this.handleReset}
                  icon={<RefreshCw className="w-3 h-3" aria-hidden="true" />}
                >
                  {this.props.fallbackResetLabel || 'Reset Card'}
                </Button>
              )}
            </div>
          )}
        </div>
      )
    }

    return this.props.children
  }
}
