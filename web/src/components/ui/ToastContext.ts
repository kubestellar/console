import { createContext, useContext } from 'react'

export type ToastType = 'success' | 'error' | 'warning' | 'info'

export interface Toast {
  id: string
  message: string
  type: ToastType
}

export interface ToastContextValue {
  showToast: (message: string, type?: ToastType) => void
}

/**
 * Context for the toast system. Extracted from Toast.tsx (#26510) so the
 * provider file keeps exporting only components (react-refresh/
 * only-export-components) while tests can inject a toast spy via the
 * exported context.
 */
export const ToastContext = createContext<ToastContextValue | null>(null)

/** Used without a provider. One shared object, so effects that depend on showToast don't run on every render. */
const NO_TOASTS: ToastContextValue = { showToast: () => undefined }

export function useToast(): ToastContextValue {
  return useContext(ToastContext) ?? NO_TOASTS
}
