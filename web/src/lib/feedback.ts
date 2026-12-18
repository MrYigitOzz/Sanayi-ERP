import { createContext } from 'react'

export type Act = (work: () => Promise<any>, success?: string | ((result: any) => string | undefined)) => Promise<boolean>
export type ConfirmRequest = { title: string; body: string; confirmLabel: string; run: () => Promise<void> }
export type FeedbackContextValue = {
  error: string
  notice: string
  clear: () => void
  clearError: () => void
  registerModal: () => () => void
}

export const FeedbackContext = createContext<FeedbackContextValue>({
  error: '',
  notice: '',
  clear: () => undefined,
  clearError: () => undefined,
  registerModal: () => () => undefined,
})
