import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { date, money } from '../lib/format'
import type { Session } from '../lib/types'

/**
 * Shown to a shop once its trial has ended (or the subscription is past due / read-only).
 * The checkout endpoint is the same one the billing screen uses; when no payment provider
 * is connected the operator can activate the subscription manually from the platform.
 */
export function PaymentRequiredPage({ session, onContinue }: { session: Session; onContinue: () => void }) {
  const [billing, setBilling] = useState<any>(null)
  const [error, setError] = useState('')
  const [billingError, setBillingError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let alive = true
    void api<any>('/billing').then(value => { if (alive) setBilling(value) })
      .catch((e: any) => {
        if (!alive) return
        setBillingError(e?.status === 403
          ? 'Fatura ayrıntıları bu hesap için görüntülenemiyor. Ödeme için işletme sahibi veya muhasebe hesabıyla giriş yapın.'
          : e instanceof Error ? e.message : 'Abonelik bilgisi yüklenemedi.')
      })
    return () => { alive = false }
  }, [])
  const openInvoices = (billing?.invoices || []).filter((invoice: any) => invoice.status !== 'Paid' && invoice.status !== 'Void')
  const pay = async (invoice: any) => {
    setBusy(true); setError(''); setNotice('')
    try {
      const result: any = await api(`/billing/invoices/${invoice.id}/checkout`, { method: 'POST' })
      if (result?.checkoutUrl) window.location.assign(result.checkoutUrl)
      else setNotice('Ödeme bağlantısı oluşturulamadı. İşletme yöneticinizle iletişime geçin.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ödeme başlatılamadı.')
    } finally { setBusy(false) }
  }
  return <div className="payment-screen">
    <div className="payment-card">
      <div className="payment-icon">₺</div>
      <span className="eyebrow text-eyebrow">ABONELİK ÖDEMESİ</span>
      <h1>Ödeme gerekiyor</h1>
      <p>{session.displayName} hesabının deneme süresi doldu. Servis360'ı kullanmaya devam etmek için aboneliğinizi yenileyin.</p>
      <div className="payment-summary">
        <div><small>Plan</small><b>{billing?.planName || session.planName || 'Abonelik'}</b></div>
        <div><small>Dönem ücreti</small><b>{billing ? money(billing.monthlyPrice) : '—'}</b></div>
        <div><small>Deneme bitişi</small><b>{session.trialEndsAt ? date(session.trialEndsAt) : '—'}</b></div>
      </div>
      {billing ? (openInvoices.length > 0 ? <div className="payment-invoices">{openInvoices.map((invoice: any) => <div className="payment-invoice" key={invoice.id}>
        <div><b>{invoice.number}</b><small>{date(invoice.issuedAt)} · son ödeme {date(invoice.dueAt)}</small></div>
        <span>{money(invoice.amount)}</span>
        <button type="button" className="button button-primary button-small" disabled={busy} onClick={() => void pay(invoice)}>Ödeme yap</button>
      </div>)}</div> : <div className="payment-empty">Şu an ödenebilecek bir fatura yok. Fatura oluştuğunda burada görünecek.</div>)
        : <div className="payment-empty">{billingError || 'Fatura bilgileri yükleniyor…'}</div>}
      {error && <div className="form-error" role="alert">{error}</div>}
      {notice && <div className="form-error" role="alert">{notice}</div>}
      <div className="payment-help">
        <b>Ödeme yapamıyor musunuz?</b>
        <p>Ödeme sağlayıcısı bu kurulumda henüz bağlı olmayabilir. İşletme yöneticinizle iletişime geçin; aboneliğiniz manuel olarak aktifleştirilebilir.</p>
      </div>
      <div className="payment-actions">
        <button type="button" className="button button-light" onClick={onContinue}>Şimdilik devam et</button>
      </div>
    </div>
  </div>
}
