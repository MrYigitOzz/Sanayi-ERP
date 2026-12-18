import { useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { FeedbackContext, type ConfirmRequest } from '../lib/feedback'
import { statusLabels } from '../lib/labels'
import { writeClipboard } from '../lib/clipboard'

/** Generic presentation primitives shared by every page and modal. */

export function FieldLabel({ children, required = false, optional }: { children: ReactNode; required?: boolean; optional?: string }) {
  return <span className="field-label-line">{children}{required && <span className="required-mark" aria-hidden="true">*</span>}{optional && <span className="optional">{optional}</span>}</span>
}
export function PageHeading({ eyebrow, title, description, action }: { eyebrow: string; title: string; description: string; action?: ReactNode }) {
  return <div className="page-heading"><div><div className="eyebrow text-eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>{action && <div className="heading-action">{action}</div>}</div>
}
export function StatCard({ label, value, delta, icon, tone = 'blue' }: { label: string; value: string | number; delta?: string; icon: string; tone?: string }) {
  return <div className="stat-card"><div className="stat-top"><span>{label}</span><div className={`stat-icon ${tone}`}>{icon}</div></div><strong>{value}</strong><div className="stat-bottom">{delta && <span className="stat-delta">{delta}</span>}<span>Bu ay</span></div></div>
}
export function StatusBadge({ value, stockWaiting = false }: { value: string; stockWaiting?: boolean }) { return <span className="status-stack"><span className={`status-badge status-${value.toLowerCase()}`}><i />{statusLabels[value] || value}</span>{stockWaiting && <span className="stock-hold-badge">Stok bekliyor</span>}</span> }
export function StepperInput({ name, label, step, min = 0, initial = 0 }: { name: string; label: string; step: number; min?: number; initial?: number }) {
  const [value, setValue] = useState(String(initial))
  const change = (direction: number) => setValue(current => String(Math.max(min, (Number(current) || 0) + direction * step)))
  return <span className="number-stepper"><input name={name} aria-label={label} required type="number" min={min} step="any" value={value} onChange={e => setValue(e.target.value)} /><span><button type="button" aria-label={`${label} artır`} onClick={() => change(1)}>▲</button><button type="button" aria-label={`${label} azalt`} onClick={() => change(-1)}>▼</button></span></span>
}
export function Empty({ title, body }: { title: string; body: string }) { return <div className="empty"><div className="empty-icon">▤</div><b>{title}</b><p>{body}</p></div> }
export function CopyButton({ value, label, copiedLabel = 'Kopyalandı ✓', className = 'button button-light' }: { value: string; label: string; copiedLabel?: string; className?: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'error'>('idle')
  const timer = useRef<number | null>(null)
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current) }, [])
  return <button type="button" className={className} onClick={async () => {
    const copied = await writeClipboard(value)
    setState(copied ? 'copied' : 'error')
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setState('idle'), 2400)
  }}>{state === 'copied' ? copiedLabel : state === 'error' ? 'Kopyalanamadı' : label}</button>
}
export function ConfirmModal({ request, close }: { request: ConfirmRequest; close: () => void }) {
  const [busy, setBusy] = useState(false)
  return <Modal title={request.title} close={busy ? () => undefined : close}>
    <div className="confirm-dialog">
      <span className="confirm-icon">!</span>
      <p>{request.body}</p>
      <div className="modal-actions">
        <button type="button" className="button button-light" onClick={close} disabled={busy}>Vazgeç</button>
        <button type="button" className="button button-danger" disabled={busy} onClick={async () => {
          setBusy(true)
          try { await request.run() } finally { setBusy(false); close() }
        }}>{busy ? 'İşleniyor…' : request.confirmLabel}</button>
      </div>
    </div>
  </Modal>
}
export function LoadAlert({ message, busy, retry }: { message: string; busy: boolean; retry: () => void }) {
  if (!message && !busy) return null
  return <div className={`load-alert ${message ? 'has-error' : ''}`} role={message ? 'alert' : 'status'}>
    <span>{message || 'Veriler yükleniyor…'}</span>
    {message && <button type="button" className="button button-light button-small" disabled={busy} onClick={retry}>{busy ? 'Yenileniyor…' : 'Yeniden dene'}</button>}
  </div>
}
export function ModalFeedback() {
  const { error, notice, clear } = useContext(FeedbackContext)
  if (!error && !notice) return null
  return <div className={`modal-feedback ${error ? 'modal-feedback-error' : 'modal-feedback-success'}`} role={error ? 'alert' : 'status'}>
    <span>{error ? '!' : '✓'}</span>
    <p>{error || notice}</p>
    <button type="button" aria-label="Bildirimi kapat" onClick={clear}>×</button>
  </div>
}
export function Modal({ title, close, children, wide = false, insetFeedback = false }: { title: string; close: () => void; children: ReactNode; wide?: boolean; insetFeedback?: boolean }) {
  const { registerModal, clearError } = useContext(FeedbackContext)
  useEffect(() => {
    const unregister = registerModal()
    return () => { unregister(); clearError() }
  }, [registerModal, clearError])
  return <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) close() }}><div className={`modal ${wide ? 'modal-wide' : ''}${insetFeedback ? ' modal-inset-feedback' : ''}`} role="dialog" aria-modal="true" aria-label={title}><div className="modal-head"><div><span className="modal-eyebrow">SERVİS360</span><h3>{title}</h3></div><button className="icon-button" aria-label="Pencereyi kapat" onClick={close}>×</button></div><ModalFeedback />{children}</div></div>
}
export function DetailSection({ title, subtitle, icon, badge, defaultOpen = false, children, className = '' }: { title: string; subtitle?: string; icon?: ReactNode; badge?: ReactNode; defaultOpen?: boolean; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(defaultOpen)
  useEffect(() => setOpen(defaultOpen), [defaultOpen])
  return <details className={`detail-section ${className}`.trim()} open={open} onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>
      {icon && <span className="detail-section-icon" aria-hidden="true">{icon}</span>}
      <span className="detail-section-title"><b>{title}</b>{subtitle && <small>{subtitle}</small>}</span>
      {badge !== undefined && badge !== null && <span className="detail-section-badge">{badge}</span>}
      <span className="detail-section-chevron" aria-hidden="true">⌄</span>
    </summary>
    <div className="detail-section-body">{children}</div>
  </details>
}
