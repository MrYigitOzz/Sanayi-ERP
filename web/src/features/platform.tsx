import { useCallback, useEffect, useState, type FormEvent, type MouseEvent } from 'react'
import { createPortal } from 'react-dom'
import { Activity, ClipboardList, CreditCard, LifeBuoy, Megaphone, Search, Users, Wrench } from 'lucide-react'
import { API, api, json } from '../lib/api'
import { cycleUnit, date, dateOnly, money } from '../lib/format'
import { jobTitleLabels, planFeatureLabels, roleLabels } from '../lib/labels'
import type { Act, ConfirmRequest } from '../lib/feedback'
import type { Session } from '../lib/types'
import { ConfirmModal, CopyButton, Empty, LoadAlert, Modal, PageHeading, StatCard } from '../components/ui'
import { SupportTicketsPage } from './support'

export type PlatformPlan = { code: string; name: string; monthlyPrice: number; yearlyPrice: number; description: string; features?: string[]; maxUsers?: number | null }
/** One derived state per business so the badge, the filter and the counter always agree. */
const subscriptionState = (business: any): { key: string; label: string; tone: string } => {
  const subscription = business?.subscription
  if (!subscription) return { key: 'none', label: 'Abonelik yok', tone: 'none' }
  const status = String(subscription.status || '')
  if (status === 'Cancelled') return { key: 'cancelled', label: 'İptal', tone: 'cancelled' }
  const endsAt = subscription.trialEndsAt ? new Date(subscription.trialEndsAt).getTime() : 0
  const daysLeft = endsAt > Date.now() ? Math.ceil((endsAt - Date.now()) / 86400000) : 0
  if (status === 'Trial') return daysLeft > 0
    ? { key: 'trial-active', label: `Deneme · ${daysLeft} gün`, tone: 'trial' }
    : { key: 'trial-ended', label: 'Deneme bitti', tone: 'pastdue' }
  if (status === 'Active') return { key: 'active', label: 'Aktif', tone: 'active' }
  if (status === 'ReadOnly') return { key: 'readonly', label: 'Salt okunur', tone: 'readonly' }
  if (status === 'PastDue') return { key: 'pastdue', label: 'Ödeme gecikmiş', tone: 'pastdue' }
  return { key: status.toLowerCase(), label: status, tone: 'none' }
}

export const fallbackPlatformPlans: PlatformPlan[] = [
  { code: 'starter', name: 'Başlangıç', monthlyPrice: 1490, yearlyPrice: 14900, description: 'Tek servis, iş emri ve müşteri yönetimi.', features: ['workOrders', 'customers'], maxUsers: 1 },
  { code: 'professional', name: 'Profesyonel', monthlyPrice: 2990, yearlyPrice: 29900, description: 'Ekip, stok, randevu, finans ve araç sahibi portalı.', features: ['workOrders', 'customers', 'inventory', 'appointments', 'finance', 'team', 'portal'], maxUsers: 10 },
  { code: 'enterprise', name: 'Kurumsal', monthlyPrice: 5990, yearlyPrice: 59900, description: 'Çoklu şube, gelişmiş raporlar ve öncelikli destek.', features: ['workOrders', 'customers', 'inventory', 'appointments', 'finance', 'team', 'portal', 'reports', 'multiBranch', 'prioritySupport'], maxUsers: null },
]

export function CreateBusinessModal({ close, plans, onCreate }: { close: () => void; plans: PlatformPlan[]; onCreate: (payload: any) => Promise<boolean> }) {
  const defaultPlan = plans.find(plan => plan.code === 'professional') || plans[0]
  const [planCode, setPlanCode] = useState(defaultPlan?.code || 'starter')
  const [billingCycle, setBillingCycle] = useState<'Monthly' | 'Yearly'>('Monthly')
  const [periodPrice, setPeriodPrice] = useState(String(defaultPlan?.monthlyPrice ?? 0))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const selectedPlan = plans.find(plan => plan.code === planCode) || defaultPlan
  const listPriceFor = (plan: PlatformPlan | undefined, cycle: 'Monthly' | 'Yearly') => Number(cycle === 'Yearly' ? plan?.yearlyPrice ?? 0 : plan?.monthlyPrice ?? 0)
  const listPrice = listPriceFor(selectedPlan, billingCycle)
  const price = Number(periodPrice)
  const hasPrice = periodPrice.trim() !== '' && Number.isFinite(price)
  const discount = selectedPlan && hasPrice ? Math.max(0, listPrice - price) : 0
  const unit = cycleUnit(billingCycle)
  const choosePlan = (plan: PlatformPlan) => {
    setPlanCode(plan.code)
    setPeriodPrice(String(listPriceFor(plan, billingCycle)))
    setError('')
  }
  const changeCycle = (cycle: 'Monthly' | 'Yearly') => {
    setBillingCycle(cycle)
    setPeriodPrice(String(listPriceFor(selectedPlan, cycle)))
    setError('')
  }
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (busy || !selectedPlan) return
    if (periodPrice.trim() === '' || !Number.isFinite(price)) { setError(`${billingCycle === 'Yearly' ? 'Yıllık' : 'Aylık'} uygulanacak ücreti girin.`); return }
    if (price < 0 || price > listPrice) { setError(`${billingCycle === 'Yearly' ? 'Yıllık' : 'Aylık'} ücret sıfırdan küçük veya plan liste fiyatından yüksek olamaz.`); return }
    setBusy(true); setError('')
    const f = new FormData(e.currentTarget)
    const saved = await onCreate({
      name: f.get('name'), slug: f.get('slug'), city: f.get('city'), district: f.get('district'), addressLine: f.get('addressLine'),
      postalCode: f.get('postalCode'), phone: f.get('phone'), ownerFirstName: f.get('ownerFirstName'), ownerLastName: f.get('ownerLastName'),
      ownerEmail: f.get('ownerEmail'), planCode: selectedPlan.code, billingCycle, monthlyPrice: price, trialDays: Number(f.get('trialDays') || 30)
    })
    if (!saved) setError('İşletme oluşturulamadı. Bilgileri kontrol edip tekrar deneyin.')
    setBusy(false)
  }
  return <Modal title="Yeni işletme ve sahip hesabı" close={close} wide><form className="modal-form" onSubmit={e => void submit(e)}>
    <div className="form-section-title"><span>01</span><div><b>İşletme bilgileri</b><small>Servis hesabının görünen bilgileri</small></div></div>
    <div className="form-grid"><label>İşletme adı<input name="name" required maxLength={160} placeholder="Örn. Yılmaz Oto Servis" /></label><label>Kısa ad<input name="slug" required maxLength={120} placeholder="yilmaz-oto" /><small>Girişte kullanılan benzersiz ad.</small></label><label>İl<input name="city" required maxLength={80} placeholder="İstanbul" /></label><label>İlçe<input name="district" required maxLength={80} placeholder="Esenyurt" /></label><label className="span-two">Açık adres<input name="addressLine" required maxLength={300} placeholder="Mahalle, sokak, kapı no" /></label><label>Posta kodu<input name="postalCode" maxLength={10} placeholder="34510" /></label><label>Telefon<input name="phone" maxLength={32} placeholder="05xx xxx xx xx" /></label></div>
    <div className="form-section-title section-gap"><span>02</span><div><b>Plan ve ücret</b><small>Plan liste fiyatı üzerinden özel indirim uygulayın</small></div></div>
    <div className="plan-cycle-tabs" role="tablist" aria-label="Fatura dönemi"><button type="button" role="tab" aria-selected={billingCycle === 'Monthly'} className={billingCycle === 'Monthly' ? 'active' : ''} onClick={() => changeCycle('Monthly')}>Aylık paketler</button><button type="button" role="tab" aria-selected={billingCycle === 'Yearly'} className={billingCycle === 'Yearly' ? 'active' : ''} onClick={() => changeCycle('Yearly')}>Yıllık paketler <span>2 ay avantajlı</span></button></div>
    <div className="plan-cycle-heading"><b>{billingCycle === 'Yearly' ? 'Yıllık paketler' : 'Aylık paketler'}</b><small>{billingCycle === 'Yearly' ? 'Tek faturada 12 aylık kullanım; fiyatlar yıllık toplam tutardır.' : 'Her ayın 5’inde yenilenen aylık kullanım; fiyatlar aylık tutardır.'}</small></div>
    <div className="plan-picker">{plans.map(plan => <button type="button" key={plan.code} className={`plan-option${plan.code === selectedPlan?.code ? ' selected' : ''}`} onClick={() => choosePlan(plan)}>
      <span className="plan-option-top"><b>{plan.name}</b>{plan.code === selectedPlan?.code && <span className="plan-check">✓</span>}</span>
      <strong>{money(listPriceFor(plan, billingCycle))}<small>/{unit}</small></strong>
      <small>{plan.description}</small>
      <span className="plan-option-meta">{plan.maxUsers ? `En fazla ${plan.maxUsers} kullanıcı` : 'Sınırsız kullanıcı'}</span>
    </button>)}</div>
    <div className="plan-price-summary">
      <div><span>Fatura dönemi</span><b>{billingCycle === 'Yearly' ? 'Yıllık · 12 ay' : 'Aylık'}</b></div>
      <div><span>Plan liste fiyatı</span><b>{money(listPrice)} / {unit}</b></div>
      <div><span>Uygulanacak {billingCycle === 'Yearly' ? 'yıllık' : 'aylık'} ücret</span><b>{hasPrice ? `${money(price)} / ${unit}` : '—'}</b></div>
      {discount > 0 && <div className="plan-discount"><span>Özel indirim</span><b>−{money(discount)} / {unit}</b></div>}
    </div>
    {selectedPlan && <div className="plan-preview">
      <div className="plan-preview-head"><b>{selectedPlan.name} kapsamı</b><span className="plan-limit-chip">{selectedPlan.maxUsers ? `En fazla ${selectedPlan.maxUsers} kullanıcı` : 'Sınırsız kullanıcı'}</span></div>
      <div className="plan-preview-features">{(selectedPlan.features || []).map(feature => <span key={feature}>✓ {planFeatureLabels[feature] || feature}</span>)}</div>
    </div>}
    <div className="form-grid"><label>{billingCycle === 'Yearly' ? 'Yıllık' : 'Aylık'} uygulanacak ücret (₺)<input name="monthlyPrice" type="number" min="0" max={listPrice} step="0.01" value={periodPrice} onChange={e => setPeriodPrice(e.target.value)} /><small>Liste fiyatı {money(listPrice)} / {unit}. İndirim için daha düşük bir tutar girin.</small></label><label>Deneme süresi (gün)<input name="trialDays" type="number" min="0" max="365" defaultValue="30" /></label></div>
    <div className="inline-note"><span>i</span> {billingCycle === 'Yearly' ? 'Yıllık planda tek fatura 12 aylık dönemi kapsar; yenileme yıldönümünde yapılır.' : 'Aylık planda fatura her ayın 5’inde yenilenir.'} Özel indirim planın liste fiyatı üzerinden hesaplanır.</div>
    <div className="form-section-title section-gap"><span>03</span><div><b>İşletme sahibi</b><small>Parola otomatik üretilir ve şifreli kasada saklanır</small></div></div>
    <div className="form-grid"><label>Ad<input name="ownerFirstName" required maxLength={80} placeholder="İşletme sahibi adı" /></label><label>Soyad<input name="ownerLastName" required maxLength={80} placeholder="Soyadı" /></label><label className="span-two">E-posta<input name="ownerEmail" required type="email" placeholder="sahip@servis.com" autoComplete="off" /></label></div>
    {error && <div className="form-error" role="alert">{error}</div>}
    <div className="inline-note"><span>i</span> İşletme oluşturulduğunda sahip hesabı için güçlü bir geçici parola üretilir. Parolayı bu ekranda bir kez görürsünüz; daha sonra kullanıcı satırından yeniden görüntüleyebilirsiniz.</div>
    <div className="modal-actions"><button type="button" className="button button-light" onClick={close}>Vazgeç</button><button className="button button-primary" disabled={busy}>{busy ? 'Oluşturuluyor…' : 'İşletmeyi oluştur'}</button></div>
  </form></Modal>
}

export function ChangePlanModal({ billing, close, onSubmit }: { billing: any; close: () => void; onSubmit: (code: string, cycle: string) => Promise<boolean> }) {
  const plans: PlatformPlan[] = billing?.plans?.length ? billing.plans : fallbackPlatformPlans
  const currentCode = String(billing?.planCode || '')
  const currentCycle: 'Monthly' | 'Yearly' = billing?.billingCycle === 'Yearly' ? 'Yearly' : 'Monthly'
  const pending = billing?.pendingChange
  const pendingCycle: 'Monthly' | 'Yearly' = pending?.billingCycle === 'Yearly' ? 'Yearly' : 'Monthly'
  const currentBase = Number(billing?.baseMonthlyPrice || 0)
  const currentPeriodPrice = Number(billing?.monthlyPrice || 0)
  const currentDiscountPeriod = Math.max(0, currentBase - currentPeriodPrice)
  const currentDiscountMonthly = currentCycle === 'Yearly' ? currentDiscountPeriod / 12 : currentDiscountPeriod
  const [selectedCode, setSelectedCode] = useState(pending?.planCode || currentCode || plans[0]?.code || '')
  const [billingCycle, setBillingCycle] = useState<'Monthly' | 'Yearly'>(pending ? pendingCycle : currentCycle)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const selected = plans.find(plan => plan.code === selectedCode)
  const unit = cycleUnit(billingCycle)
  const listPriceFor = (plan?: PlatformPlan) => Number(billingCycle === 'Yearly' ? plan?.yearlyPrice ?? 0 : plan?.monthlyPrice ?? 0)
  const priceFor = (plan?: PlatformPlan) => Math.max(0, listPriceFor(plan) - currentDiscountMonthly * (billingCycle === 'Yearly' ? 12 : 1))
  const listPrice = listPriceFor(selected)
  const selectedPrice = priceFor(selected)
  const unchanged = selectedCode === currentCode && billingCycle === currentCycle
  const currentMonthly = currentCycle === 'Yearly' ? currentPeriodPrice / 12 : currentPeriodPrice
  const selectedMonthly = billingCycle === 'Yearly' ? selectedPrice / 12 : selectedPrice
  const planRank = (code: string) => plans.findIndex(plan => plan.code === code)
  const downgrade = selectedCode !== currentCode && (planRank(selectedCode) < planRank(currentCode) || selectedMonthly < currentMonthly - 0.01)
  // The API treats a subscription as trial until the end date in Istanbul, and applies
  // plan/cycle changes immediately during that window. Match that here so the modal does
  // not promise a deferral the server will not perform.
  const dateInIstanbul = (value: string | Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value))
  const trialActive = !!billing?.trialEndsAt && dateInIstanbul(new Date()) < dateInIstanbul(billing.trialEndsAt)
  const deferred = !trialActive && !unchanged && (billingCycle !== currentCycle || downgrade)
  const effectiveOn = pending?.effectiveOn || billing?.currentPeriodEnd
  const submit = async () => {
    if (!selected || busy) return
    if (unchanged && !pending) { close(); return }
    setBusy(true); setError('')
    const saved = await onSubmit(selected.code, billingCycle)
    if (!saved) setError('Plan değiştirilemedi. Yetkinizi kontrol edip tekrar deneyin.')
    setBusy(false)
  }
  return <Modal title="Abonelik planını değiştir" close={close} wide><div className="modal-form">
    <div className="inline-note"><span>i</span> {trialActive ? 'Deneme süresinde plan ve fatura dönemi değişiklikleri hemen geçerli olur.' : 'Yükseltmeler hemen geçerli olur. Plan düşürmeleri ve fatura dönemi değişiklikleri mevcut dönemin sonunda uygulanır; o dönemin faturası satın aldığınız plan ve fiyatla düzenlenir.'}</div>
    <div className="plan-cycle-tabs" role="tablist" aria-label="Fatura dönemi"><button type="button" role="tab" aria-selected={billingCycle === 'Monthly'} className={billingCycle === 'Monthly' ? 'active' : ''} onClick={() => { setBillingCycle('Monthly'); setError('') }}>Aylık paketler</button><button type="button" role="tab" aria-selected={billingCycle === 'Yearly'} className={billingCycle === 'Yearly' ? 'active' : ''} onClick={() => { setBillingCycle('Yearly'); setError('') }}>Yıllık paketler <span>2 ay avantajlı</span></button></div>
    <div className="plan-cycle-heading"><b>{billingCycle === 'Yearly' ? 'Yıllık paketler' : 'Aylık paketler'}</b><small>{billingCycle === 'Yearly' ? '12 aylık tek fatura; fiyatlar yıllık toplam tutardır.' : 'Her ayın 5’inde yenilenen faturalar; fiyatlar aylık tutardır.'}</small></div>
    <div className="plan-picker">{plans.map(plan => <button type="button" key={plan.code} className={`plan-option${plan.code === selectedCode ? ' selected' : ''}`} onClick={() => { setSelectedCode(plan.code); setError('') }}>
      <span className="plan-option-top"><b>{plan.name}</b>{plan.code === selectedCode && <span className="plan-check">✓</span>}</span>
      <strong>{money(priceFor(plan))}<small>/{unit}</small></strong>
      <small>{plan.description}</small>
      <span className="plan-option-meta">{plan.maxUsers ? `En fazla ${plan.maxUsers} kullanıcı` : 'Sınırsız kullanıcı'}</span>
      {plan.code === currentCode && <span className="plan-current-tag">Mevcut plan</span>}
      {pending?.planCode === plan.code && <span className="plan-current-tag">Planlandı</span>}
    </button>)}</div>
    <div className="plan-price-summary">
      <div><span>Mevcut plan</span><b>{billing?.planName || currentCode || '—'} · {cycleUnit(currentCycle) === 'yıl' ? 'Yıllık' : 'Aylık'}</b></div>
      <div><span>Yeni plan</span><b>{selected?.name || '—'} · {billingCycle === 'Yearly' ? 'Yıllık' : 'Aylık'}</b></div>
      <div><span>Plan liste fiyatı</span><b>{money(listPrice)} / {unit}</b></div>
      <div><span>Uygulanacak {unit}lık ücret</span><b>{money(selectedPrice)} / {unit}</b></div>
      {billingCycle === 'Yearly' && <div><span>Aylık eşdeğer</span><b>{money(selectedPrice / 12)} / ay</b></div>}
      {currentDiscountMonthly > 0 && <div className="plan-discount"><span>Korunan özel indirim</span><b>−{money(currentDiscountMonthly)} / ay</b></div>}
    </div>
    {currentDiscountMonthly > 0 && <div className="inline-note"><span>i</span> İşletmenize tanımlı aylık {money(currentDiscountMonthly)} özel indirim seçilen plan ve dönemde de korunur.</div>}
    {deferred && <div className="inline-note pending-plan-note"><span>◷</span> Seçilen değişiklik {effectiveOn ? `${dateOnly(effectiveOn)} tarihinden itibaren` : 'dönem sonunda'} geçerli olacak. Mevcut {billing?.planName || currentCode} planınız dönem sonuna kadar korunur.</div>}
    {unchanged && pending && <div className="inline-note pending-plan-note"><span>◷</span> Mevcut planı seçip kaydettiğinizde planlanan değişiklik iptal edilir.</div>}
    {error && <div className="form-error" role="alert">{error}</div>}
    <div className="modal-actions"><button type="button" className="button button-light" onClick={close} disabled={busy}>Vazgeç</button><button type="button" className="button button-primary" onClick={() => void submit()} disabled={busy || !selected || (unchanged && !pending)}>{busy ? 'Güncelleniyor…' : unchanged ? (pending ? 'Planlanan değişikliği iptal et' : 'Mevcut plan') : deferred ? 'Dönem sonu için planla' : 'Planı değiştir'}</button></div>
  </div></Modal>
}

type AuditFilters = { tenantId: string; entityType: string; actor: string; reason: string; from: string; to: string }
const emptyAuditFilters: AuditFilters = { tenantId: '', entityType: '', actor: '', reason: '', from: '', to: '' }

function AuditReason({ text }: { text?: string | null }) {
  if (!text) return <span className="audit-reason">—</span>
  const match = text.match(/^(.*?)\s*Gerekçe:\s*(.*)$/is)
  if (!match) return <span className="audit-reason">{text}</span>
  return <span className="audit-reason">
    <span>{match[1]}</span>
    <span className="audit-reason-line"><b>Gerekçe:</b> {match[2]}</span>
  </span>
}

export function AuditLogPanel({ businesses, initialTenantId, onClose }: { businesses: any[]; initialTenantId?: string; onClose?: () => void }) {
  const [draft, setDraft] = useState<AuditFilters>({ ...emptyAuditFilters, tenantId: initialTenantId || '' })
  const [filters, setFilters] = useState<AuditFilters>(draft)
  const [entityTypes, setEntityTypes] = useState<string[]>([])
  const [events, setEvents] = useState<any[]>([])
  const [total, setTotal] = useState(0)
  const [offset, setOffset] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [exportBusy, setExportBusy] = useState(false)
  const [detail, setDetail] = useState<any>(null)
  const limit = 50
  useEffect(() => { void api<string[]>('/platform/audit/entity-types').then(setEntityTypes).catch(() => undefined) }, [])
  const params = useCallback((skip: number) => {
    const query = new URLSearchParams({ limit: String(limit), offset: String(skip) })
    if (filters.tenantId) query.set('tenantId', filters.tenantId)
    if (filters.entityType.trim()) query.set('entityType', filters.entityType.trim())
    if (filters.actor.trim()) query.set('actor', filters.actor.trim())
    if (filters.reason.trim()) query.set('reason', filters.reason.trim())
    if (filters.from) query.set('from', filters.from)
    if (filters.to) query.set('to', filters.to)
    return query
  }, [filters])
  const load = useCallback(async () => {
    setLoading(true); setError('')
    try {
      const result: any = await api(`/platform/audit?${params(offset).toString()}`)
      setEvents(result.items || [])
      setTotal(Number(result.total) || 0)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Denetim kayıtları yüklenemedi.')
      setEvents([]); setTotal(0)
    } finally { setLoading(false) }
  }, [params, offset])
  useEffect(() => { void load() }, [load])
  const apply = () => { setOffset(0); setFilters(draft) }
  const clear = () => { const empty = { ...emptyAuditFilters }; setDraft(empty); setFilters(empty); setOffset(0) }
  const exportCsv = async () => {
    setExportBusy(true); setError('')
    try {
      const response = await fetch(`${API}/platform/audit/export?${params(0).toString()}`, { credentials: 'include', cache: 'no-store' })
      if (!response.ok) throw new Error('Denetim kaydı indirilemedi.')
      const url = URL.createObjectURL(await response.blob())
      const link = document.createElement('a')
      link.href = url
      link.download = `denetim-kaydi-${new Date().toISOString().slice(0, 10)}.csv`
      document.body.appendChild(link); link.click(); link.remove()
      URL.revokeObjectURL(url)
    } catch (e) { setError(e instanceof Error ? e.message : 'Denetim kaydı indirilemedi.') }
    finally { setExportBusy(false) }
  }
  const page = Math.floor(offset / limit) + 1
  const pageCount = Math.max(1, Math.ceil(total / limit))
  return <section className="panel audit-panel">
    <div className="panel-head"><div><h2>Denetim kaydı <span className="count-pill">{total}</span></h2><p>Sayfa {page} / {pageCount} · en yeni kayıt önce</p></div><div className="panel-head-actions">
      <button type="button" className="button button-light button-small" onClick={() => void exportCsv()} disabled={exportBusy}>{exportBusy ? 'Hazırlanıyor…' : '↓ CSV indir'}</button>
      <button type="button" className="button button-light button-small" onClick={() => void load()} disabled={loading}>↻ Yenile</button>
      {onClose && <button type="button" className="button button-light button-small" onClick={onClose}>Kapat</button>}
    </div></div>
    <div className="audit-filters">
      <label>İşletme<select value={draft.tenantId} onChange={e => setDraft(current => ({ ...current, tenantId: e.target.value }))}><option value="">Tüm işletmeler</option>{businesses.map(business => <option key={business.id} value={business.id}>{business.name}</option>)}</select></label>
      <label>Kayıt türü<input list="audit-entity-types" value={draft.entityType} onChange={e => setDraft(current => ({ ...current, entityType: e.target.value }))} placeholder="Örn. WorkOrder" /><datalist id="audit-entity-types">{entityTypes.map(value => <option key={value} value={value} />)}</datalist></label>
      <label>Kullanıcı<input value={draft.actor} onChange={e => setDraft(current => ({ ...current, actor: e.target.value }))} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); apply() } }} placeholder="Ad veya e-posta" /></label>
      <label>Gerekçe<input value={draft.reason} onChange={e => setDraft(current => ({ ...current, reason: e.target.value }))} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); apply() } }} placeholder="Gerekçe metninde ara" /></label>
      <label>Başlangıç<input type="date" value={draft.from} max={draft.to || undefined} onChange={e => setDraft(current => ({ ...current, from: e.target.value }))} /></label>
      <label>Bitiş<input type="date" value={draft.to} min={draft.from || undefined} onChange={e => setDraft(current => ({ ...current, to: e.target.value }))} /></label>
      <div className="audit-filter-actions"><button type="button" className="button button-primary button-small" onClick={apply}>Filtrele</button><button type="button" className="button button-light button-small" onClick={clear}>Temizle</button></div>
    </div>
    <div className="audit-note"><span>i</span> Parola görüntüleme, destek girişi, plan değişikliği, iş emri durumu, iş emri bilgi ve kalem değişiklikleri ve müşteri/araç düzenlemeleri burada izlenir. Kayıtlar yalnızca platform sahibi tarafından görülebilir.</div>
    {error && <div className="form-error" role="alert">{error}</div>}
    {loading ? <div className="platform-loading">Denetim kayıtları yükleniyor…</div> : events.length ? <div className="table-scroll"><table className="responsive-table audit-table"><thead><tr><th>ZAMAN</th><th>İŞLETME</th><th>KULLANICI</th><th>KAYIT</th><th>ALAN</th><th>DEĞİŞİM</th><th>AÇIKLAMA</th></tr></thead><tbody>{events.map(event => <tr key={event.id} className="audit-row" onClick={() => setDetail(event)} title="Denetim kaydı detayını aç">
      <td data-label="Zaman">{date(event.changedAt)}</td>
      <td data-label="İşletme">{event.tenantName || 'Platform'}</td>
      <td data-label="Kullanıcı">{event.userName || 'Sistem'}</td>
      <td data-label="Kayıt"><div className="stack-cell"><b>{event.entityType}</b><small>{String(event.entityId || '').slice(0, 8)}</small></div></td>
      <td data-label="Alan">{event.fieldName || '—'}</td>
      <td data-label="Değişim"><div className="audit-change">{event.beforeValue && <small>{event.beforeValue}</small>}{event.beforeValue && <span>→</span>}<b>{event.afterValue || '—'}</b></div></td>
      <td data-label="Açıklama"><AuditReason text={event.reason} /></td>
    </tr>)}</tbody></table></div> : <Empty title="Denetim kaydı bulunamadı" body="Seçili filtreler için henüz kritik bir işlem kaydedilmedi." />}
    <div className="audit-pager">
      <button type="button" className="button button-light button-small" disabled={offset === 0 || loading} onClick={() => setOffset(Math.max(0, offset - limit))}>← Önceki</button>
      <span>{total === 0 ? '0 kayıt' : `${offset + 1}–${Math.min(offset + limit, total)} / ${total}`}</span>
      <button type="button" className="button button-light button-small" disabled={offset + limit >= total || loading} onClick={() => setOffset(offset + limit)}>Sonraki →</button>
    </div>
    {detail && <Modal title="Denetim kaydı detayı" close={() => setDetail(null)}>
      <div className="modal-form">
        <div className="audit-detail-grid">
          <div><small>Zaman</small><b>{date(detail.changedAt)}</b></div>
          <div><small>İşletme</small><b>{detail.tenantName || 'Platform'}</b></div>
          <div><small>Kullanıcı</small><b>{detail.userName || 'Sistem'}</b></div>
          <div><small>Kayıt türü</small><b>{detail.entityType}</b></div>
          <div><small>Kayıt kimliği</small><b className="mono">{detail.entityId}</b></div>
          <div><small>Alan</small><b>{detail.fieldName || '—'}</b></div>
        </div>
        {detail.beforeValue && <div className="audit-detail-block"><small>Önce</small><pre>{detail.beforeValue}</pre></div>}
        {detail.afterValue && <div className="audit-detail-block"><small>Sonra</small><pre>{detail.afterValue}</pre></div>}
        <div className="audit-detail-reason"><small>Gerekçe</small><p>{detail.reason || 'Belirtilmedi'}</p></div>
        <div className="modal-actions"><button type="button" className="button button-light" onClick={() => setDetail(null)}>Kapat</button></div>
      </div>
    </Modal>}
  </section>
}

export function PlansPage({ act }: { act: Act }) {
  const [rows, setRows] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [newOpen, setNewOpen] = useState(false)
  const load = useCallback(async () => {
    setLoading(true); setError('')
    try { setRows(await api<any[]>('/platform/plans/catalog')) }
    catch (e) { setError(e instanceof Error ? e.message : 'Planlar yüklenemedi.') }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])
  const save = async (event: FormEvent<HTMLFormElement>, row: any) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const features = Array.from(event.currentTarget.querySelectorAll<HTMLInputElement>('input[name="features"]:checked')).map(input => input.value)
    const saved = await act(() => api(`/platform/plans/${row.code}`, {
      method: 'PUT',
      body: JSON.stringify({
        code: form.get('code'),
        name: form.get('name'),
        monthlyPrice: Number(form.get('monthlyPrice')),
        yearlyPrice: Number(form.get('yearlyPrice')),
        description: form.get('description'),
        features,
        maxUsers: form.get('maxUsers') ? Number(form.get('maxUsers')) : null,
        isActive: form.get('isActive') === 'on'
      })
    }), `${row.name} planı güncellendi.`)
    if (saved) await load()
  }
  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const features = Array.from(event.currentTarget.querySelectorAll<HTMLInputElement>('input[name="newFeatures"]:checked')).map(input => input.value)
    const saved = await act(() => api('/platform/plans', json({
      code: form.get('code'),
      name: form.get('name'),
      monthlyPrice: Number(form.get('monthlyPrice')),
      yearlyPrice: Number(form.get('yearlyPrice')),
      description: form.get('description'),
      features,
      maxUsers: form.get('maxUsers') ? Number(form.get('maxUsers')) : null,
      isActive: true
    })), 'Yeni plan eklendi.')
    if (saved) { setNewOpen(false); await load() }
  }
  return <>
    <PageHeading eyebrow="PLATFORM YÖNETİMİ" title="Planlar" description="Abonelik planlarını, fiyatları ve özellik kapsamını yönetin." />
    <section className="panel">
    <div className="modal-form">
      <div className="plan-editor-intro"><b>Abonelik planları</b><small>Fiyat ve kapsam değişiklikleri yeni aboneliklere ve plan değişikliklerine yansır; mevcut dönem faturaları etkilenmez. Kapatılan planlar yeni seçimlerde görünmez. Plan kodunu değiştirirseniz mevcut abonelik ve faturalar yeni koda taşınır.</small></div>
      <div className="plan-editor-toolbar"><button type="button" className="button button-light button-small" onClick={() => setNewOpen(open => !open)}>{newOpen ? 'Yeni plan formunu kapat' : '＋ Yeni plan'}</button></div>
      {newOpen && <form className="plan-editor-card" onSubmit={e => void create(e)}>
        <div className="plan-editor-head"><b>Yeni plan</b></div>
        <div className="form-grid">
          <label>Plan kodu<input name="code" required maxLength={40} pattern="[a-z0-9-]+" placeholder="örn. premium" /></label>
          <label>Ad<input name="name" required maxLength={80} placeholder="Premium" /></label>
          <label>Aylık fiyat (₺)<input name="monthlyPrice" type="number" min="0" step="0.01" defaultValue="0" required /></label>
          <label>Yıllık fiyat (₺)<input name="yearlyPrice" type="number" min="0" step="0.01" defaultValue="0" required /></label>
          <label>Kullanıcı limiti<input name="maxUsers" type="number" min="1" max="10000" placeholder="Sınırsız" /></label>
          <label>Açıklama<input name="description" maxLength={300} /></label>
        </div>
        <div className="plan-editor-features">{Object.entries(planFeatureLabels).map(([feature, label]) => <label className="checkbox-row" key={feature}><input name="newFeatures" type="checkbox" value={feature} /> {label}</label>)}</div>
        <div className="template-form-actions"><small>Yeni plan aktif olarak eklenir ve hemen seçilebilir.</small><button className="button button-primary button-small">Planı oluştur</button></div>
      </form>}
      {loading ? <div className="empty">Planlar yükleniyor…</div> : error ? <div className="form-error" role="alert">{error}</div> : rows.map(row => <form className="plan-editor-card" key={row.code} onSubmit={e => void save(e, row)}>
        <div className="plan-editor-head"><b>{row.code}</b><span className="plan-limit-chip">{row.subscriptionCount} abonelik</span><label className="checkbox-row"><input name="isActive" type="checkbox" defaultChecked={row.isActive} /> Aktif</label></div>
        <div className="form-grid">
          <label>Plan kodu<input name="code" defaultValue={row.code} required maxLength={40} pattern="[a-z0-9-]+" /><small>Abonelik ve faturalar bu kodla ilişkilendirilir.</small></label>
          <label>Ad<input name="name" defaultValue={row.name} required maxLength={80} /></label>
          <label>Kullanıcı limiti<input name="maxUsers" type="number" min="1" max="10000" defaultValue={row.maxUsers ?? ''} placeholder="Sınırsız" /></label>
          <label>Aylık fiyat (₺)<input name="monthlyPrice" type="number" min="0" step="0.01" defaultValue={row.monthlyPrice} required /></label>
          <label>Yıllık fiyat (₺)<input name="yearlyPrice" type="number" min="0" step="0.01" defaultValue={row.yearlyPrice} required /></label>
          <label className="span-two">Açıklama<input name="description" defaultValue={row.description} maxLength={300} /></label>
        </div>
        <div className="plan-editor-features">{Object.entries(planFeatureLabels).map(([feature, label]) => <label className="checkbox-row" key={feature}><input name="features" type="checkbox" value={feature} defaultChecked={(row.features || []).includes(feature)} /> {label}</label>)}</div>
        <div className="template-form-actions"><small>Kaydetme işlemi denetim kaydına yazılır.</small><button className="button button-primary button-small">Planı kaydet</button></div>
      </form>)}
    </div>
  </section>
  </>
}

export function BusinessManageModal({ business, plans, close, act, onSaved }: { business: any; plans: PlatformPlan[]; close: () => void; act: Act; onSaved: () => Promise<void> | void }) {
  const subscription = business.subscription
  const [tab, setTab] = useState<'subscription' | 'lifecycle' | 'invoices' | 'features'>('subscription')
  const [busy, setBusy] = useState(false)
  const [statusReason, setStatusReason] = useState('')
  const [formError, setFormError] = useState('')
  const [invoices, setInvoices] = useState<any[]>([])
  const [invoiceAction, setInvoiceAction] = useState<{ invoice: any; type: 'paid' | 'void' | 'refund' } | null>(null)
  const [invoiceReason, setInvoiceReason] = useState('')
  const [invoiceBusy, setInvoiceBusy] = useState(false)
  const [invoiceStatus, setInvoiceStatus] = useState('')
  const [invoicePaymentStatus, setInvoicePaymentStatus] = useState('')
  const [features, setFeatures] = useState<any>(null)
  const [featureDraft, setFeatureDraft] = useState<Record<string, string>>({})
  const [featureBusy, setFeatureBusy] = useState(false)
  const loadInvoices = useCallback(async () => {
    const query = new URLSearchParams({ tenantId: business.id, take: '12' })
    if (invoiceStatus) query.set('status', invoiceStatus)
    if (invoicePaymentStatus) query.set('paymentStatus', invoicePaymentStatus)
    try { setInvoices(await api<any[]>(`/platform/invoices?${query.toString()}`)) } catch { setInvoices([]) }
  }, [business.id, invoiceStatus, invoicePaymentStatus])
  useEffect(() => { void loadInvoices() }, [loadInvoices])
  const loadFeatures = useCallback(async () => {
    try {
      const data: any = await api(`/platform/businesses/${business.id}/features`)
      setFeatures(data)
      setFeatureDraft(Object.fromEntries((data.features || []).map((feature: any) => [feature.code, feature.isOverride ? (feature.enabled ? 'on' : 'off') : 'inherit'])))
    } catch { setFeatures(null) }
  }, [business.id])
  useEffect(() => { void loadFeatures() }, [loadFeatures])
  const saveSubscription = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    const form = new FormData(event.currentTarget)
    setFormError(''); setBusy(true)
    const saved = await act(() => api(`/platform/businesses/${business.id}/subscription`, {
      method: 'PUT',
      body: JSON.stringify({
        planCode: form.get('planCode'),
        billingCycle: form.get('billingCycle'),
        periodPrice: String(form.get('periodPrice') || '') === '' ? null : Number(form.get('periodPrice')),
        trialEndsAt: form.get('trialEndsAt') ? new Date(`${form.get('trialEndsAt')}T23:59:59`).toISOString() : null,
        reason: form.get('reason')
      })
    }), 'Abonelik güncellendi.')
    setBusy(false)
    if (saved) { await onSaved(); close() }
  }
  const activateSubscription = async (event: MouseEvent<HTMLButtonElement>) => {
    const form = event.currentTarget.form
    const reason = form ? String(new FormData(form).get('reason') || '').trim() : ''
    if (reason.length < 10) { setFormError('Elle aktifleştirmek için en az 10 karakterlik bir gerekçe yazın.'); return }
    if (busy) return
    setFormError(''); setBusy(true)
    const saved = await act(() => api(`/platform/businesses/${business.id}/subscription/activate`, { method: 'POST', body: JSON.stringify({ reason }) }), 'Abonelik elle aktifleştirildi.')
    setBusy(false)
    if (saved) { await onSaved(); close() }
  }
  const setStatus = async (status: 'Active' | 'Suspended' | 'Closed') => {
    if (busy || statusReason.trim().length < 10) return
    setFormError(''); setBusy(true)
    const saved = await act(() => api(`/platform/businesses/${business.id}/status`, {
      method: 'POST', body: JSON.stringify({ status, reason: statusReason.trim() })
    }), status === 'Active' ? 'İşletme yeniden açıldı.' : status === 'Suspended' ? 'İşletme askıya alındı.' : 'İşletme kapatıldı.')
    setBusy(false)
    if (saved) { await onSaved(); close() }
  }
  const runInvoiceAction = async () => {
    if (!invoiceAction || invoiceReason.trim().length < 10 || invoiceBusy) return
    setInvoiceBusy(true)
    const path = invoiceAction.type === 'paid' ? 'mark-paid' : invoiceAction.type
    const saved = await act(() => api(`/platform/invoices/${invoiceAction.invoice.id}/${path}`, {
      method: 'POST', body: JSON.stringify({ reason: invoiceReason.trim() })
    }), invoiceAction.type === 'paid' ? 'Fatura ödendi olarak işaretlendi.' : invoiceAction.type === 'void' ? 'Fatura iptal edildi.' : 'Ödeme iade edildi.')
    setInvoiceBusy(false)
    if (saved) { setInvoiceAction(null); setInvoiceReason(''); await loadInvoices() }
  }
  const saveFeatures = async () => {
    if (featureBusy) return
    setFeatureBusy(true)
    const overrides = Object.entries(featureDraft).map(([featureCode, value]) => ({ featureCode, isEnabled: value === 'inherit' ? null : value === 'on' }))
    const saved = await act(() => api(`/platform/businesses/${business.id}/features`, { method: 'PUT', body: JSON.stringify({ overrides }) }), 'Özellik bayrakları güncellendi.')
    setFeatureBusy(false)
    if (saved) await loadFeatures()
  }
  const statusLabel = business.status === 'Suspended' ? 'Askıda' : business.status === 'Closed' ? 'Kapalı' : 'Aktif'
  const invoiceStatusLabel = (status: string) => status === 'Paid' ? 'Ödendi' : status === 'Void' ? 'İptal' : status === 'Open' ? 'Açık' : status === 'Draft' ? 'Taslak' : status === 'Uncollectible' ? 'Tahsil edilemedi' : status
  return <Modal title={`${business.name} · yönetim`} close={close} wide>
    <div className="modal-form business-manage">
      <div className="business-manage-head">
        <div><b>{business.name}</b><small>{business.slug} · {business.ownerEmail || 'sahip atanmadı'}</small></div>
        <div className="business-manage-chips">
          <span className={`platform-lifecycle-chip lifecycle-${String(business.status || 'Active').toLowerCase()}`}>{statusLabel}</span>
          {subscription && <span className="plan-limit-chip">{subscription.planName || subscription.planCode}</span>}
          {subscription && <span className="plan-limit-chip">{money(subscription.periodPrice ?? subscription.monthlyPrice)} / {subscription.billingCycle === 'Yearly' ? 'yıl' : 'ay'}</span>}
        </div>
      </div>
      <div className="segmented business-manage-tabs" role="tablist" aria-label="İşletme yönetimi bölümleri">
        <button type="button" role="tab" aria-selected={tab === 'subscription'} className={tab === 'subscription' ? 'selected' : ''} onClick={() => setTab('subscription')}>Abonelik</button>
        <button type="button" role="tab" aria-selected={tab === 'lifecycle'} className={tab === 'lifecycle' ? 'selected' : ''} onClick={() => setTab('lifecycle')}>Durum</button>
        <button type="button" role="tab" aria-selected={tab === 'invoices'} className={tab === 'invoices' ? 'selected' : ''} onClick={() => setTab('invoices')}>Faturalar</button>
        <button type="button" role="tab" aria-selected={tab === 'features'} className={tab === 'features' ? 'selected' : ''} onClick={() => setTab('features')}>Özellikler</button>
      </div>

      {tab === 'subscription' && (subscription ? <>
        <div className="business-manage-summary">
          <div><small>Plan</small><b>{subscription.planName || subscription.planCode}</b></div>
          <div><small>Dönem ücreti</small><b>{money(subscription.periodPrice ?? subscription.monthlyPrice)}</b></div>
          <div><small>Abonelik</small><b>{subscriptionState(business).label}</b></div>
          <div><small>Deneme bitişi</small><b>{date(subscription.trialEndsAt)}</b></div>
        </div>
        {subscriptionState(business).key === 'trial-ended' && <div className="inline-note"><span>i</span>Deneme süresi doldu. Faturalama işçisi ilk faturayı oluşturunca abonelik “Ödeme gecikmiş” olur; ödeme alındıysa Faturalar sekmesinden faturayı ödendi işaretleyebilir veya deneme bitişini ileri bir tarihe alabilirsiniz.</div>}
        <form className="business-manage-form" onSubmit={e => void saveSubscription(e)}>
          <div className="form-grid">
            <label>Plan<select name="planCode" defaultValue={subscription.planCode}>{plans.map(plan => <option key={plan.code} value={plan.code}>{plan.name}</option>)}</select></label>
            <label>Fatura dönemi<select name="billingCycle" defaultValue={subscription.billingCycle}><option value="Monthly">Aylık</option><option value="Yearly">Yıllık</option></select></label>
            <label>Dönem ücreti (₺)<input name="periodPrice" type="number" min="0" step="0.01" defaultValue={subscription.periodPrice ?? subscription.monthlyPrice} /><small>Liste fiyatından düşük girerseniz özel indirim uygulanır.</small></label>
            <label>Deneme bitişi<input name="trialEndsAt" type="date" defaultValue={String(subscription.trialEndsAt || '').slice(0, 10)} /><small>Bugünü seçerseniz deneme gün sonuna kadar sürer (23:59). Geçmiş bir tarih girerseniz deneme biter ve deneme durumundaki abonelik “Aktif”e döner.</small></label>
            <label className="span-two">Gerekçe<input name="reason" maxLength={500} placeholder="Örn. yıllık pakete geçiş talebi" /></label>
          </div>
          <div className="business-manage-actions">{subscription.status !== 'Active' && <button type="button" className="button button-light" disabled={busy} onClick={e => void activateSubscription(e)}>Elle aktifleştir</button>}<button className="button button-primary" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Aboneliği kaydet'}</button></div>
        </form>
      </> : <div className="inline-note"><span>i</span>Bu işletmenin abonelik kaydı yok.</div>)}

      {tab === 'lifecycle' && <div className="business-lifecycle">
        <div className="inline-note"><span>i</span>Askıda: işletme yalnızca görüntüleme yapabilir. Kapalı: uygulamaya erişim olmaz ve abonelik iptal edilir.</div>
        <div className="business-manage-summary">
          <div><small>Mevcut durum</small><b>{statusLabel}</b></div>
          <div><small>Abonelik</small><b>{subscription?.status || 'yok'}</b></div>
        </div>
        <label>İşlem gerekçesi<input value={statusReason} onChange={e => setStatusReason(e.target.value)} minLength={10} maxLength={500} placeholder="Örn. ödeme gecikmesi nedeniyle geçici askı" /></label>
        <div className="business-lifecycle-actions">
          <button type="button" className="button button-light" disabled={busy || business.status === 'Active' || statusReason.trim().length < 10} onClick={() => void setStatus('Active')}>Yeniden aç</button>
          <button type="button" className="button button-light" disabled={busy || business.status === 'Suspended' || statusReason.trim().length < 10} onClick={() => void setStatus('Suspended')}>Askıya al</button>
          <button type="button" className="button button-danger-small" disabled={busy || business.status === 'Closed' || statusReason.trim().length < 10} onClick={() => void setStatus('Closed')}>Kapat</button>
        </div>
        {statusReason.trim().length > 0 && statusReason.trim().length < 10 && <small className="field-hint">Gerekçe en az 10 karakter olmalı.</small>}
      </div>}

      {tab === 'invoices' && <section className="business-invoices">
        <div className="business-invoice-filters">
          <select value={invoiceStatus} onChange={e => setInvoiceStatus(e.target.value)} aria-label="Fatura durumu"><option value="">Tüm fatura durumları</option><option value="Open">Açık</option><option value="Paid">Ödendi</option><option value="Void">İptal</option><option value="Draft">Taslak</option><option value="Uncollectible">Tahsil edilemedi</option></select>
          <select value={invoicePaymentStatus} onChange={e => setInvoicePaymentStatus(e.target.value)} aria-label="Ödeme durumu"><option value="">Tüm ödeme durumları</option><option value="Pending">Ödeme bekliyor</option><option value="Succeeded">Ödeme başarılı</option><option value="Failed">Ödeme başarısız</option><option value="Refunded">İade edildi</option></select>
        </div>
        {invoices.length ? <div className="business-invoice-list">{invoices.map(invoice => <div className={`business-invoice-row invoice-${String(invoice.status).toLowerCase()}`} key={invoice.id}>
          <div className="business-invoice-copy">
            <b>{invoice.number}</b>
            <small>{invoice.planName || invoice.planCode} · {date(invoice.issuedAt)} · son ödeme {dateOnly(invoice.dueAt)}</small>
            <small>Ödeme: {invoice.paymentStatus || 'kayıt yok'}{invoice.paidAt ? ` · ${date(invoice.paidAt)}` : ''}</small>
          </div>
          <span className="business-invoice-amount">{money(invoice.amount)}</span>
          <span className={`invoice-status ${invoice.status === 'Paid' ? 'paid' : invoice.status === 'Void' ? 'void' : 'open'}`}>{invoiceStatusLabel(invoice.status)}</span>
          <div className="business-invoice-actions">
            {invoice.status !== 'Paid' && invoice.status !== 'Void' && <button type="button" className="button button-light button-small" onClick={() => { setInvoiceAction({ invoice, type: 'paid' }); setInvoiceReason('') }}>Ödendi işaretle</button>}
            {invoice.status !== 'Paid' && invoice.status !== 'Void' && <button type="button" className="button button-light button-small" onClick={() => { setInvoiceAction({ invoice, type: 'void' }); setInvoiceReason('') }}>İptal</button>}
            {invoice.status === 'Paid' && <button type="button" className="button button-light button-small" onClick={() => { setInvoiceAction({ invoice, type: 'refund' }); setInvoiceReason('') }}>İade</button>}
          </div>
        </div>)}</div> : <div className="report-empty-note">Bu filtrelerle fatura bulunamadı.</div>}
        {invoiceAction && <div className="business-invoice-confirm">
          <b>{invoiceAction.type === 'paid' ? 'Faturayı ödendi işaretle' : invoiceAction.type === 'void' ? 'Faturayı iptal et' : 'Ödemeyi iade et'} · {invoiceAction.invoice.number}</b>
          <label>Gerekçe<input value={invoiceReason} onChange={e => setInvoiceReason(e.target.value)} minLength={10} maxLength={500} placeholder="En az 10 karakter" /></label>
          <div className="business-invoice-confirm-actions">
            <button type="button" className="button button-light button-small" onClick={() => setInvoiceAction(null)}>Vazgeç</button>
            <button type="button" className="button button-primary button-small" disabled={invoiceBusy || invoiceReason.trim().length < 10} onClick={() => void runInvoiceAction()}>{invoiceBusy ? 'İşleniyor…' : 'Onayla'}</button>
          </div>
        </div>}
      </section>}
      {tab === 'features' && <section className="business-features">
        {!features ? <div className="empty">Özellikler yükleniyor…</div> : <>
          <div className="inline-note"><span>i</span>{features.planName || features.planCode} planının kapsamı varsayılandır; bayraklar tek tek açılıp kapatılabilir. Değişiklik anında geçerli olur.</div>
          <div className="business-feature-list">{features.features.map((feature: any) => <div className="business-feature-row" key={feature.code}>
            <div className="business-feature-copy"><b>{planFeatureLabels[feature.code] || feature.code}</b><small>Plan: {feature.planEnabled ? 'açık' : 'kapalı'} · Şu an: {feature.effective ? 'açık' : 'kapalı'}{feature.isOverride ? ' (bayrak)' : ''}</small></div>
            <div className="segmented business-feature-toggle">
              <button type="button" className={featureDraft[feature.code] === 'inherit' ? 'selected' : ''} onClick={() => setFeatureDraft(current => ({ ...current, [feature.code]: 'inherit' }))}>Plan</button>
              <button type="button" className={featureDraft[feature.code] === 'on' ? 'selected' : ''} onClick={() => setFeatureDraft(current => ({ ...current, [feature.code]: 'on' }))}>Açık</button>
              <button type="button" className={featureDraft[feature.code] === 'off' ? 'selected' : ''} onClick={() => setFeatureDraft(current => ({ ...current, [feature.code]: 'off' }))}>Kapalı</button>
            </div>
          </div>)}</div>
          <div className="business-manage-actions"><button type="button" className="button button-primary" disabled={featureBusy} onClick={() => void saveFeatures()}>{featureBusy ? 'Kaydediliyor…' : 'Özellikleri kaydet'}</button></div>
        </>}
      </section>}
      {formError && <div className="form-error" role="alert">{formError}</div>}
    </div>
  </Modal>
}

export function HealthPage() {
  const [data, setData] = useState<any>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const load = useCallback(async () => {
    setLoading(true)
    try { setData(await api('/platform/health')); setError('') }
    catch (e) { setError(e instanceof Error ? e.message : 'Sağlık verisi alınamadı.') }
    finally { setLoading(false) }
  }, [])
  useEffect(() => {
    void load()
    const timer = window.setInterval(() => void load(), 30000)
    return () => window.clearInterval(timer)
  }, [load])
  const issues: string[] = []
  if (data?.database && !data.database.ok) issues.push('Veritabanı')
  if (data?.documents && !data.documents.ok) issues.push('Belge deposu')
  if (data?.disk?.critical) issues.push('Disk')
  if (data?.backup?.configured && data.backup.stale) issues.push('Yedek eski')
  if (data?.tls?.configured && data.tls.critical) issues.push('TLS süresi')
  if (data?.requests?.lastHour?.errors5xx > 0) issues.push('5xx hataları')
  const tone = (ok?: boolean) => ok === false ? 'bad' : 'ok'
  return <>
    <PageHeading eyebrow="PLATFORM YÖNETİMİ" title="Sistem sağlığı" description="Servis, altyapı ve kuyruk durumunu izleyin." />
    <section className="panel">
    <div className="modal-form health-panel">
      {error && <div className="form-error" role="alert">{error}</div>}
      {!data ? <div className="empty">{loading ? 'Sağlık verisi yükleniyor…' : 'Sağlık verisi alınamadı.'}</div> : <>
        <div className={`health-banner health-${issues.length ? 'warn' : 'ok'}`}>
          <span className="health-banner-icon">{issues.length ? '!' : '✓'}</span>
          <div><b>{issues.length ? `Dikkat: ${issues.join(', ')}` : 'Tüm sistemler normal'}</b><small>{data.environment} · {formatUptime(data.uptimeSeconds)} çalışma süresi · {date(data.generatedAt)}</small></div>
          <button type="button" className="button button-light button-small" onClick={() => void load()} disabled={loading}>↻ Yenile</button>
        </div>
        <div className="health-grid">
          <div className={`health-card health-${tone(data.database?.ok)}`}><span className="health-card-icon">▤</span><b>Veritabanı</b><strong>{data.database?.ok ? 'Bağlı' : 'Bağlantı yok'}</strong><small>{data.database?.description}</small></div>
          <div className={`health-card health-${tone(data.documents?.ok)}`}><span className="health-card-icon">◈</span><b>Belge deposu</b><strong>{data.documents?.ok ? 'Yazılabilir' : 'Yazılamıyor'}</strong><small>{data.documents?.description} · {data.documents?.path}</small></div>
          <div className={`health-card health-${data.disk?.critical ? 'bad' : data.disk?.warning ? 'warn' : 'ok'}`}><span className="health-card-icon">▥</span><b>Disk</b><strong>%{data.disk?.usedPercent}</strong><div className="health-meter"><i style={{ width: `${Math.min(100, Number(data.disk?.usedPercent) || 0)}%` }} /></div><small>{formatBytes(data.disk?.freeBytes)} boş / {formatBytes(data.disk?.totalBytes)} · {data.disk?.path}</small></div>
          <div className={`health-card health-${data.requests?.lastHour?.errors5xx ? 'warn' : 'ok'}`}><span className="health-card-icon">↯</span><b>İstekler</b><strong>{data.requests?.lastHour?.errors5xx ?? 0} 5xx</strong><small>Son 1 saat: {data.requests?.lastHour?.total ?? 0} istek · son 5 dk: {data.requests?.last5Minutes?.total ?? 0}</small></div>
          <div className={`health-card health-${!data.backup?.configured ? 'muted' : data.backup?.stale ? 'bad' : 'ok'}`}><span className="health-card-icon">⛁</span><b>Yedek</b><strong>{!data.backup?.configured ? 'Yapılandırılmadı' : data.backup?.exists ? `${data.backup.ageHours} saat önce` : 'Kayıt yok'}</strong><small>{data.backup?.archive || data.backup?.message || ''}{data.backup?.offsite ? ` · offsite ${data.backup.offsite}` : ''}</small></div>
          <div className={`health-card health-${!data.tls?.configured ? 'muted' : data.tls?.critical ? 'bad' : data.tls?.warning ? 'warn' : 'ok'}`}><span className="health-card-icon">⚿</span><b>TLS sertifikası</b><strong>{!data.tls?.configured ? 'Yapılandırılmadı' : data.tls?.ok ? `${data.tls.daysLeft} gün kaldı` : 'Kontrol başarısız'}</strong><small>{data.tls?.configured ? `${data.tls.host}:${data.tls.port}${data.tls.expiresAt ? ` · ${dateOnly(data.tls.expiresAt)}` : ''}` : data.tls?.message}</small></div>
          <div className={`health-card health-${(data.outbox?.emailFailed || data.outbox?.smsFailed) ? 'warn' : (data.outbox?.emailQueued || data.outbox?.smsQueued) ? 'muted' : 'ok'}`}><span className="health-card-icon">✉</span><b>Bildirim kuyruğu</b><strong>{data.outbox?.emailQueued ?? 0} e-posta · {data.outbox?.smsQueued ?? 0} SMS</strong><small>Başarısız: {data.outbox?.emailFailed ?? 0} e-posta · {data.outbox?.smsFailed ?? 0} SMS</small></div>
          <div className="health-card health-muted"><span className="health-card-icon">⌘</span><b>Abonelikler</b><div className="health-subscriptions">{(data.subscriptions || []).map((row: any) => <span key={row.status}>{row.status} <b>{row.count}</b></span>)}{!(data.subscriptions || []).length && <small>Aktif abonelik yok.</small>}</div></div>
        </div>
        {data.requests?.recentErrors?.length > 0 && <div className="health-errors"><b>Son 5xx hataları</b><div className="table-scroll"><table><thead><tr><th>ZAMAN</th><th>İSTEK</th><th>YOL</th><th>KOD</th><th>İZLEME</th></tr></thead><tbody>{data.requests.recentErrors.map((row: any, index: number) => <tr key={`${row.requestId}-${index}`}><td>{date(row.at)}</td><td>{row.method}</td><td className="mono">{row.path}</td><td>{row.statusCode}</td><td className="mono">{row.requestId}</td></tr>)}</tbody></table></div></div>}
        <div className="inline-note"><span>i</span> Veriler 30 saniyede bir yenilenir. İstek sayaçları süreç içindedir ve API yeniden başladığında sıfırlanır; disk, yedek ve TLS değerleri ilgili ortam değişkenleri tanımlıysa okunur.</div>
      </>}
    </div>
  </section>
  </>
}

const formatBytes = (value?: number) => {
  const bytes = Number(value) || 0
  if (bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  return `${(bytes / 1024 ** index).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} ${units[index]}`
}

const formatUptime = (seconds?: number) => {
  const total = Math.max(0, Math.floor(Number(seconds) || 0))
  const days = Math.floor(total / 86400)
  const hours = Math.floor((total % 86400) / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  if (days > 0) return `${days} gün ${hours} saat`
  if (hours > 0) return `${hours} saat ${minutes} dk`
  return `${minutes} dk`
}

export function AnnouncementsPage({ act, businesses }: { act: Act; businesses: any[] }) {
  const [rows, setRows] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [level, setLevel] = useState('Info')
  const [tenantId, setTenantId] = useState('')
  const [duration, setDuration] = useState(0)
  const [pendingDelete, setPendingDelete] = useState('')
  const [listLevel, setListLevel] = useState('')
  const [listState, setListState] = useState('')
  const [listSort, setListSort] = useState('newest')
  const load = useCallback(async () => {
    setLoading(true); setError('')
    try { setRows(await api<any[]>('/platform/announcements')) }
    catch (e) { setError(e instanceof Error ? e.message : 'Duyurular yüklenemedi.') }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])
  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const startRaw = String(form.get('startsAt') || '')
    const startsAt = startRaw ? new Date(startRaw) : new Date()
    const endRaw = String(form.get('endsAt') || '')
    const endsAt = duration > 0 ? new Date(startsAt.getTime() + duration * 1000) : (endRaw ? new Date(endRaw) : null)
    if (endsAt && endsAt <= startsAt) { setError('Bitiş zamanı başlangıçtan sonra olmalı. Kısa bir süre seçin veya bitiş saatini düzeltin.'); return }
    const saved = await act(() => api('/platform/announcements', json({
      title: form.get('title'),
      body: form.get('body'),
      level,
      tenantId: tenantId || null,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt ? endsAt.toISOString() : null,
      isActive: true
    })), 'Duyuru yayınlandı.')
    if (saved) { event.currentTarget.reset(); setLevel('Info'); setTenantId(''); setDuration(0); await load() }
  }
  const toggle = async (row: any) => {
    if (await act(() => api(`/platform/announcements/${row.id}`, {
      method: 'PUT',
      body: JSON.stringify({ title: row.title, body: row.body, level: row.level, tenantId: row.tenantId, startsAt: row.startsAt, endsAt: row.endsAt, isActive: !row.isActive })
    }), row.isActive ? 'Duyuru kapatıldı.' : 'Duyuru yeniden açıldı.')) await load()
  }
  const remove = async (row: any) => {
    if (await act(() => api(`/platform/announcements/${row.id}`, { method: 'DELETE' }), 'Duyuru silindi.')) { setPendingDelete(''); await load() }
  }
  const levelLabel = (value: string) => value === 'Critical' ? 'Kritik' : value === 'Warning' ? 'Uyarı' : 'Bilgi'
  const now = Date.now()
  const isLive = (row: any) => row.isActive && (!row.endsAt || new Date(row.endsAt).getTime() > now)
  const byNewest = (a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  const activeRows = rows.filter(isLive).sort(byNewest)
  const pastRows = rows.filter(row => !isLive(row))
    .filter(row => !listLevel || row.level === listLevel)
    .filter(row => !listState || (listState === 'inactive' ? !row.isActive : row.isActive))
    .sort((a, b) => {
      if (listSort === 'level') {
        const rank = (value: string) => value === 'Critical' ? 0 : value === 'Warning' ? 1 : 2
        const levelDiff = rank(a.level) - rank(b.level)
        if (levelDiff !== 0) return levelDiff
      }
      const diff = byNewest(a, b)
      return listSort === 'oldest' ? -diff : diff
    })
  const renderRow = (row: any) => <div className={`announcement-admin-row announcement-admin-${String(row.level).toLowerCase()}${row.isActive ? '' : ' is-off'}`} key={row.id}>
    <span className="announcement-admin-level">{levelLabel(row.level)}</span>
    <div className="announcement-admin-copy">
      <b>{row.title}</b>
      <small>{row.body}</small>
      <small>{row.tenantName || 'Tüm işletmeler'} · {date(row.startsAt)}{row.endsAt ? ` – ${date(row.endsAt)}` : ' – süresiz'} · {row.isActive ? (row.endsAt && new Date(row.endsAt).getTime() < now ? 'süresi doldu' : 'yayında') : 'kapalı'}</small>
    </div>
    <div className="announcement-admin-actions">
      <button type="button" className="button button-light button-small" onClick={() => void toggle(row)}>{row.isActive ? 'Kapat' : 'Yayınla'}</button>
      {pendingDelete === row.id
        ? <><button type="button" className="button button-danger-small" onClick={() => void remove(row)}>Evet, sil</button><button type="button" className="button button-light button-small" onClick={() => setPendingDelete('')}>Vazgeç</button></>
        : <button type="button" className="button button-light button-small" onClick={() => setPendingDelete(row.id)}>Sil</button>}
    </div>
  </div>
  return <>
    <PageHeading eyebrow="PLATFORM YÖNETİMİ" title="Duyurular" description="İşletme paneline kısa süreli veya kalıcı duyurular yayınlayın." />
    <section className="panel">
      <div className="modal-form">
        <div className="template-form-head"><b>Aktif duyurular <span className="count-pill">{activeRows.length}</span></b><small>İşletme panelinde üstte görünür; filtre yalnızca geçmiş listesine uygulanır.</small></div>
        {loading ? <div className="empty">Duyurular yükleniyor…</div>
          : error ? <div className="form-error" role="alert">{error}</div>
          : activeRows.length ? <div className="announcement-admin-list">{activeRows.map(renderRow)}</div>
          : <div className="report-empty-note">Şu an aktif duyuru yok.</div>}
        <form className="announcement-form" onSubmit={e => void create(e)}>
          <div className="template-form-head"><b>Yeni duyuru</b><small>Kısa bir başlık ve açıklama yazın; hedef işletme seçebilirsiniz.</small></div>
          <div className="form-grid">
            <label className="span-two">Başlık<input name="title" required maxLength={120} placeholder="Örn. Planlı bakım penceresi" /></label>
            <label className="span-two">Duyuru metni<textarea name="body" rows={3} required maxLength={1000} placeholder="12 Aralık 02:00–04:00 arasında kısa kesintiler olabilir." /></label>
            <label>Düzey<select value={level} onChange={e => setLevel(e.target.value)}><option value="Info">Bilgi</option><option value="Warning">Uyarı</option><option value="Critical">Kritik</option></select></label>
            <label>Hedef<select value={tenantId} onChange={e => setTenantId(e.target.value)}><option value="">Tüm işletmeler</option>{businesses.map(business => <option key={business.id} value={business.id}>{business.name}</option>)}</select></label>
            <label>Başlangıç<input name="startsAt" type="datetime-local" /></label>
            <label>Bitiş<input name="endsAt" type="datetime-local" disabled={duration > 0} /></label>
            <div className="span-two announcement-duration">
              <span className="field-label">Hızlı süre</span>
              <div className="announcement-duration-chips">
                <button type="button" className={`preset-chip ${duration === 0 ? 'selected' : ''}`} onClick={() => setDuration(0)}>Süre yok</button>
                {[['5 sn', 5], ['10 sn', 10], ['15 sn', 15], ['30 sn', 30], ['1 dk', 60], ['5 dk', 300], ['10 dk', 600], ['15 dk', 900], ['30 dk', 1800]].map(([label, seconds]) => <button type="button" key={label} className={`preset-chip ${duration === seconds ? 'selected' : ''}`} onClick={() => setDuration(Number(seconds))}>{label}</button>)}
              </div>
              <small className="field-hint">{duration > 0 ? `Bitiş, başlangıç + ${duration < 60 ? `${duration} saniye` : `${duration / 60} dakika`} olarak hesaplanır.` : 'Süre seçmezseniz bitişi kendiniz girin; boş bırakılırsa duyuru süresiz kalır.'}</small>
            </div>
          </div>
          <div className="template-form-actions"><small>Başlangıç boş bırakılırsa duyuru hemen başlar; açık bağlantıya anında iletilir.</small><button className="button button-primary">Duyuruyu yayınla</button></div>
        </form>
        <div className="template-form-head announcement-history-head"><b>Geçmiş duyurular <span className="count-pill">{pastRows.length}</span></b><small>Kapatılan veya süresi dolan duyurular</small></div>
        <div className="announcement-list-toolbar">
          <label>Düzey<select value={listLevel} onChange={e => setListLevel(e.target.value)}><option value="">Tümü</option><option value="Info">Bilgi</option><option value="Warning">Uyarı</option><option value="Critical">Kritik</option></select></label>
          <label>Durum<select value={listState} onChange={e => setListState(e.target.value)}><option value="">Tümü</option><option value="inactive">Kapalı</option><option value="expired">Süresi doldu</option></select></label>
          <label>Sırala<select value={listSort} onChange={e => setListSort(e.target.value)}><option value="newest">Yeniden eskiye</option><option value="oldest">Eskiden yeniye</option><option value="level">Düzeye göre (kritik önce)</option></select></label>
          <span className="count-pill">{pastRows.length}/{rows.length - activeRows.length}</span>
        </div>
        {!loading && pastRows.length ? <div className="announcement-admin-list">{pastRows.map(renderRow)}</div> : !loading && <div className="report-empty-note">Filtrelerle eşleşen geçmiş duyuru yok.</div>}
      </div>
    </section>
  </>
}

export function MaintenancePage({ act }: { act: Act }) {
  const [data, setData] = useState<any>(null)
  const [enabled, setEnabled] = useState(false)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [history, setHistory] = useState<any[]>([])
  const [historyLoading, setHistoryLoading] = useState(true)
  const [startsAt, setStartsAt] = useState('')
  const [endsAt, setEndsAt] = useState('')
  const toLocalInput = (value?: string | null) => {
    if (!value) return ''
    const parsed = new Date(value)
    if (Number.isNaN(parsed.getTime())) return ''
    const pad = (n: number) => String(n).padStart(2, '0')
    return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}T${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`
  }
  const loadState = useCallback(async () => {
    try {
      const value: any = await api('/platform/maintenance')
      setData(value); setEnabled(Boolean(value.enabled)); setMessage(value.message || '')
      setStartsAt(toLocalInput(value.startsAt)); setEndsAt(toLocalInput(value.endsAt))
    } catch { setData({ enabled: false }) }
  }, [])
  const loadHistory = useCallback(async () => {
    setHistoryLoading(true)
    try { setHistory(await api<any[]>('/platform/maintenance/history')) } catch { setHistory([]) }
    finally { setHistoryLoading(false) }
  }, [])
  useEffect(() => { void loadState(); void loadHistory() }, [loadState, loadHistory])
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    const saved = await act(() => api('/platform/maintenance', {
      method: 'PUT',
      body: JSON.stringify({
        enabled, message,
        startsAt: startsAt ? new Date(startsAt).toISOString() : null,
        endsAt: endsAt ? new Date(endsAt).toISOString() : null
      })
    }), enabled ? 'Bakım modu açıldı.' : 'Bakım modu kapatıldı.')
    setBusy(false)
    if (saved) { await loadState(); await loadHistory() }
  }
  return <>
    <PageHeading eyebrow="PLATFORM YÖNETİMİ" title="Bakım modu" description="Platform genelinde yazma işlemlerini geçici olarak durdurun." />
    <section className="panel">
      <form className="modal-form" onSubmit={e => void save(e)}>
        <div className="inline-note"><span>i</span>Açıkken tüm işletme ve araç sahibi hesaplarında yazma işlemleri durdurulur; okuma, çıkış ve ödeme webhook'u açık kalır. Platform yöneticileri muaftır.</div>
        <label className="checkbox-row maintenance-toggle"><input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} /> Bakım modunu aç</label>
        <label>Kullanıcılara gösterilecek mesaj<textarea rows={3} maxLength={300} value={message} onChange={e => setMessage(e.target.value)} placeholder="Örn. Veritabanı güncellemesi nedeniyle 21:00–21:30 arası kayıt yapılamayacak." disabled={!enabled} /></label>
        <div className="form-grid">
          <label>Planlanan başlangıç <span className="optional">Boşsa hemen</span><input type="datetime-local" value={startsAt} onChange={e => setStartsAt(e.target.value)} disabled={!enabled} /></label>
          <label>Planlanan bitiş <span className="optional">Boşsa süresiz</span><input type="datetime-local" value={endsAt} onChange={e => setEndsAt(e.target.value)} disabled={!enabled} /></label>
        </div>
        {data && <small className="field-hint">Şu anki durum: {data.activeNow ? 'aktif' : data.enabled ? 'planlandı (başlangıç bekleniyor veya süre bitti)' : 'kapalı'}{data.message ? ` · ${data.message}` : ''}{data.startsAt ? ` · başlangıç ${date(data.startsAt)}` : ''}{data.endsAt ? ` · bitiş ${date(data.endsAt)}` : ''}</small>}
        <div className="modal-actions"><button type="button" className="button button-light" onClick={() => { setEnabled(Boolean(data?.enabled)); setMessage(data?.message || ''); setStartsAt(toLocalInput(data?.startsAt)); setEndsAt(toLocalInput(data?.endsAt)) }}>Geri al</button><button className="button button-primary" disabled={busy}>{busy ? 'Kaydediliyor…' : enabled ? 'Bakım modunu aç' : 'Bakım modunu kapat'}</button></div>
      </form>
    </section>
    <section className="panel table-panel maintenance-history-panel">
      <div className="panel-head"><div><h2>Bakım geçmişi <span className="count-pill">{history.length}</span></h2><p>Açma/kapatma işlemleri, zamanı ve gerekçesi</p></div><button type="button" className="button button-light button-small" onClick={() => void loadHistory()} disabled={historyLoading}>↻ Yenile</button></div>
      {historyLoading ? <div className="platform-loading">Geçmiş yükleniyor…</div> : history.length ? <div className="table-scroll"><table><thead><tr><th>ZAMAN</th><th>DURUM</th><th>KULLANICI</th><th>GEREKÇE</th></tr></thead><tbody>{history.map(row => <tr key={row.id}><td>{date(row.changedAt)}</td><td><span className={`stock-state ${row.enabled ? 'stock-low' : 'stock-ok'}`}><i />{row.enabled ? 'Açıldı' : 'Kapatıldı'}</span></td><td>{row.userName || 'Platform'}</td><td><span className="audit-reason">{row.reason || '—'}</span></td></tr>)}</tbody></table></div> : <Empty title="Bakım kaydı yok" body="Bakım modu açılıp kapatıldığında burada listelenir." />}
    </section>
  </>
}

export function PlatformPage({ act, session, view }: { act: Act; session: Session; view: string }) {
  const [businesses, setBusinesses] = useState<any[]>([])
  const [plans, setPlans] = useState<PlatformPlan[]>(fallbackPlatformPlans)
  const [selected, setSelected] = useState<any>(null)
  const [users, setUsers] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [usersLoading, setUsersLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [userError, setUserError] = useState('')
  const [modal, setModal] = useState('')
  const [credential, setCredential] = useState<any>(null)
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null)
  const [busy, setBusy] = useState(false)
  const [manageBusiness, setManageBusiness] = useState<any>(null)
  const [businessQuery, setBusinessQuery] = useState('')
  const [filterPlan, setFilterPlan] = useState('')
  const [filterSubscription, setFilterSubscription] = useState('')
  const [filterPayment, setFilterPayment] = useState('')
  const [filterUsers, setFilterUsers] = useState('')
  const [menu, setMenu] = useState<{ user: any; right: number; top: number; bottom: number; openUp: boolean } | null>(null)
  const openRowMenu = (event: MouseEvent<HTMLButtonElement>, user: any) => {
    const rect = event.currentTarget.getBoundingClientRect()
    const openUp = rect.bottom + 240 > window.innerHeight
    setMenu(current => current?.user.userId === user.userId ? null : {
      user, right: Math.max(12, window.innerWidth - rect.right), top: rect.bottom + 6,
      bottom: window.innerHeight - rect.top + 6, openUp
    })
  }
  const [reasonPrompt, setReasonPrompt] = useState<{ title: string; body: string; confirmLabel: string; run: (reason: string) => Promise<void> } | null>(null)

  const loadBusinesses = useCallback(async () => {
    setLoading(true); setLoadError('')
    try {
      const [rows, planRows] = await Promise.all([
        api<any[]>('/platform/businesses'),
        api<PlatformPlan[]>('/platform/plans').catch(() => fallbackPlatformPlans),
      ])
      setBusinesses(rows)
      setPlans(planRows.length ? planRows : fallbackPlatformPlans)
      setSelected((current: any) => current ? rows.find((row: any) => row.id === current.id) || null : null)
    } catch (e) { setLoadError(e instanceof Error ? e.message : 'İşletme listesi yüklenemedi.') }
    finally { setLoading(false) }
  }, [])

  const loadUsers = useCallback(async (businessId: string) => {
    setUsersLoading(true); setUserError('')
    try { setUsers(await api<any[]>(`/platform/businesses/${businessId}/users`)) }
    catch (e) { setUserError(e instanceof Error ? e.message : 'Kullanıcılar yüklenemedi.'); setUsers([]) }
    finally { setUsersLoading(false) }
  }, [])

  useEffect(() => { void loadBusinesses() }, [loadBusinesses])
  useEffect(() => {
    if (!selected) { setUsers([]); return }
    void loadUsers(selected.id)
  }, [selected, loadUsers])

  const openBusiness = (business: any) => {
    if (selected?.id === business.id) {
      setSelected(null)
      setUsers([])
      setUserError('')
      setModal('')
      return
    }
    setSelected(business)
    setUsers([])
    setUserError('')
    setModal('')
  }

  const showCredential = (title: string, person: any, password: string | null, message: string) => {
    setCredential({ title, ...person, password, message })
    setModal('credential')
  }

  const revealPassword = async (user: any, reason: string) => {
    setBusy(true); setUserError('')
    try {
      const result = await api<any>(`/platform/users/${user.userId}/password/reveal`, { method: 'POST', body: JSON.stringify({ reason }) })
      showCredential('Hesap parolası', user, result.password, 'Parola görüntülendi. Bu işlem denetim kaydına yazıldı.')
    } catch (e) { setUserError(e instanceof Error ? e.message : 'Parola görüntülenemedi.') }
    finally { setBusy(false) }
  }

  const resetPassword = async (user: any) => {
    setBusy(true); setUserError('')
    try {
      const result = await api<any>(`/platform/users/${user.userId}/password/reset`, { method: 'POST' })
      showCredential('Yeni parola', user, result.password, 'Parola yenilendi ve açık oturumlar kapatıldı. Yeni parolayı güvenli bir kanaldan iletin.')
    } catch (e) { setUserError(e instanceof Error ? e.message : 'Parola sıfırlanamadı.') }
    finally { setBusy(false) }
  }

  const resetMfa = async (user: any) => {
    setBusy(true); setUserError('')
    try {
      await api(`/platform/users/${user.userId}/mfa/reset`, { method: 'POST' })
      if (selected) await loadUsers(selected.id)
      setUserError(`${user.displayName} için MFA ve hesap kilidi sıfırlandı. Kullanıcı bir sonraki girişinde yeniden kuracak.`)
    } catch (e) { setUserError(e instanceof Error ? e.message : 'MFA sıfırlanamadı.') }
    finally { setBusy(false) }
  }

  const supportLogin = async (user: any, reason: string) => {
    if (!selected) return
    const ok = await act(() => api('/platform/users/' + user.userId + '/support-login', json({ tenantId: selected.id, reason })))
    if (ok) window.location.assign('/')
  }

  const activeUsers = businesses.reduce((sum, business) => sum + Number(business.userCount || 0), 0)
  const trialCount = businesses.filter(business => subscriptionState(business).key === 'trial-active').length
  const filteredBusinesses = businesses.filter(business => {
    if (businessQuery.trim()) {
      const value = businessQuery.trim().toLowerCase()
      const haystack = `${business.name} ${business.slug} ${business.ownerName || ''} ${business.ownerEmail || ''}`.toLowerCase()
      if (!haystack.includes(value)) return false
    }
    if (filterPlan && business.subscription?.planCode !== filterPlan) return false
    if (filterSubscription && subscriptionState(business).key !== filterSubscription) return false
    if (filterPayment && (business.lastPaymentStatus || 'none') !== filterPayment) return false
    const users = Number(business.userCount || 0)
    if (filterUsers === '1' && users !== 1) return false
    if (filterUsers === '2-5' && (users < 2 || users > 5)) return false
    if (filterUsers === '6-10' && (users < 6 || users > 10)) return false
    if (filterUsers === '10+' && users <= 10) return false
    return true
  })
  const hasBusinessFilters = Boolean(businessQuery || filterPlan || filterSubscription || filterPayment || filterUsers)
  const clearBusinessFilters = () => { setBusinessQuery(''); setFilterPlan(''); setFilterSubscription(''); setFilterPayment(''); setFilterUsers('') }

  if (view === 'platform-support') return <SupportTicketsPage act={act} />
  if (view === 'platform-announcements') return <AnnouncementsPage act={act} businesses={businesses} />
  if (view === 'platform-plans') return <PlansPage act={act} />
  if (view === 'platform-health') return <HealthPage />
  if (view === 'platform-maintenance') return <MaintenancePage act={act} />
  if (view === 'platform-audit') return <>
    <PageHeading eyebrow="PLATFORM YÖNETİMİ" title="Denetim kaydı" description="Kritik işlemleri işletme, kullanıcı, tür ve gerekçeye göre inceleyin." />
    <AuditLogPanel businesses={businesses} />
  </>

  return <>
    <PageHeading eyebrow="PLATFORM YÖNETİMİ" title="İşletme ve hesap yönetimi" description="Yeni işletmeleri siz açarsınız; geçici parolaları güvenli kanaldan iletebilir, gerektiğinde yeniden görüntüleyebilirsiniz." action={<div className="heading-actions"><button className="button button-light" onClick={() => void loadBusinesses()} disabled={loading}>↻ Yenile</button><button className="button button-primary" onClick={() => { setCredential(null); setModal('business') }}>＋ İşletme oluştur</button></div>} />
    {loadError && <div className="form-error" role="alert">{loadError}</div>}
    <div className="stats-grid stats-three">
      <StatCard label="İşletme" value={businesses.length} delta="Platforma bağlı servisler" icon="⌂" tone="blue" />
      <StatCard label="Kullanıcı" value={activeUsers} delta="Etkin işletme üyelikleri" icon="♙" tone="green" />
      <StatCard label="Deneme süresi" value={trialCount} delta="Deneme bitişi ileride olanlar" icon="◷" tone="amber" />
    </div>
    <div className="platform-grid">
      <section className="panel platform-businesses">
        <div className="panel-head"><div><h2>İşletmeler <span className="count-pill">{hasBusinessFilters ? `${filteredBusinesses.length}/${businesses.length}` : businesses.length}</span></h2><p>Servis hesapları ve sahipleri</p></div></div>
        <div className="business-filters">
          <div className="business-filter-search"><Search size={14} /><input value={businessQuery} onChange={e => setBusinessQuery(e.target.value)} placeholder="İşletme, sahip veya e-posta ara" aria-label="İşletme ara" /></div>
          <div className="business-filter-grid">
            <select value={filterPlan} onChange={e => setFilterPlan(e.target.value)} aria-label="Plana göre filtrele"><option value="">Tüm planlar</option>{plans.map(plan => <option key={plan.code} value={plan.code}>{plan.name}</option>)}</select>
            <select value={filterSubscription} onChange={e => setFilterSubscription(e.target.value)} aria-label="Aboneliğe göre filtrele"><option value="">Tüm abonelikler</option><option value="trial-active">Deneme süresinde</option><option value="trial-ended">Deneme bitti</option><option value="active">Aktif</option><option value="readonly">Salt okunur</option><option value="pastdue">Ödeme gecikmiş</option><option value="cancelled">İptal</option><option value="none">Abonelik yok</option></select>
            <select value={filterPayment} onChange={e => setFilterPayment(e.target.value)} aria-label="Ödemeye göre filtrele"><option value="">Tüm ödemeler</option><option value="none">Ödeme kaydı yok</option><option value="Pending">Ödeme bekliyor</option><option value="Succeeded">Ödeme başarılı</option><option value="Failed">Ödeme başarısız</option><option value="Refunded">İade edildi</option></select>
            <select value={filterUsers} onChange={e => setFilterUsers(e.target.value)} aria-label="Kullanıcı sayısına göre filtrele"><option value="">Tüm kullanıcı sayıları</option><option value="1">1 kullanıcı</option><option value="2-5">2–5 kullanıcı</option><option value="6-10">6–10 kullanıcı</option><option value="10+">10+ kullanıcı</option></select>
          </div>
          {hasBusinessFilters && <button type="button" className="text-button" onClick={clearBusinessFilters}>Filtreleri temizle</button>}
        </div>
        {loading ? <div className="platform-loading">İşletmeler yükleniyor…</div> : !businesses.length ? <Empty title="Henüz işletme yok" body="İlk servis hesabını oluşturarak platformu kullanmaya başlayın." /> : !filteredBusinesses.length ? <div className="report-empty-note">Filtrelerle eşleşen işletme yok.</div> : <div className="platform-business-list">
          {filteredBusinesses.map(business => <button type="button" key={business.id} className={`platform-business-row${selected?.id === business.id ? ' selected' : ''}`} onClick={() => openBusiness(business)}>
            <span className="platform-business-avatar">{business.name.slice(0, 1).toUpperCase()}</span>
            <span className="platform-business-copy"><b>{business.name}</b><small>{business.ownerName || 'Sahip atanmadı'} · {business.ownerEmail || '—'}</small><small>{business.city}{business.district ? ` / ${business.district}` : ''} · {business.userCount} kullanıcı</small><small>{business.subscription?.planName || 'Plan seçilmedi'} · {money(business.subscription?.periodPrice ?? business.subscription?.monthlyPrice)}/{cycleUnit(business.subscription?.billingCycle)}{business.subscription?.baseMonthlyPrice > business.subscription?.monthlyPrice ? ` · liste ${money(business.subscription.baseMonthlyPrice)}` : ''}</small></span>
            <span className={`platform-subscription ${subscriptionState(business).tone}`} title={subscriptionState(business).key === 'trial-ended' ? 'Deneme süresi doldu; faturalama işçisi ilk faturayı oluşturunca “Ödeme gecikmiş” durumuna geçer.' : undefined}>{subscriptionState(business).label}</span>
            {business.status && business.status !== 'Active' && <span className={`platform-lifecycle-chip lifecycle-${business.status.toLowerCase()}`}>{business.status === 'Suspended' ? 'Askıda' : 'Kapalı'}</span>}
          </button>)}
        </div>}
      </section>
      <section className="panel platform-users">
        {!selected ? <Empty title="Bir işletme seçin" body="Kullanıcıları, parola işlemlerini ve destek girişini görmek için soldaki listeden bir işletme seçin." /> : <>
          <div className="panel-head"><div><h2>{selected.name} <span className="count-pill">{users.length}</span></h2><p>{selected.ownerEmail || 'Sahip e-postası yok'} · {selected.slug}</p></div><div className="panel-head-actions"><button className="button button-light button-small" onClick={() => setManageBusiness(selected)}>İşletmeyi yönet</button><button className="button button-primary button-small" onClick={() => { setCredential(null); setModal('user') }}>＋ Kullanıcı ekle</button></div></div>
          <div className="platform-security-note"><span>⌘</span><p>Parola görüntüleme varsayılan olarak kapalıdır; gerektiğinde sıfırlama akışını kullanın. MFA sıfırlama ve destek girişi dahil tüm kritik işlemler denetim kaydına yazılır. Destek girişi işletme sahibinin hesabına erişir; işiniz bitince çıkış yapın.</p></div>
          {userError && <div className="form-error" role="alert">{userError}</div>}
          {usersLoading ? <div className="platform-loading">Kullanıcılar yükleniyor…</div> : users.length ? <div className="table-scroll"><table className="responsive-table platform-users-table"><thead><tr><th>KULLANICI</th><th>YETKİ</th><th>MESLEK</th><th>PAROLA</th><th>İŞLEM</th></tr></thead><tbody>{users.map(user => <tr key={user.userId}>
            <td data-label="Kullanıcı"><div className="person-cell"><div className="person-avatar">{user.displayName.slice(0, 1)}</div><div><b>{user.displayName}</b><small>{user.email}{user.isPlatformOwner ? ' · Platform sahibi' : ''}</small></div></div></td>
            <td data-label="Yetki"><span className={`role-chip role-${String(user.role).toLowerCase()}`}>{roleLabels[user.role] || user.role}</span></td>
            <td data-label="Meslek">{user.jobTitle ? jobTitleLabels[user.jobTitle] || user.jobTitle : '—'}</td>
            <td data-label="Güvenlik"><div className="security-flags"><span className={`stock-state ${user.mfaEnabled ? 'stock-ok' : 'stock-low'}`}><i />{user.mfaEnabled ? 'MFA açık' : 'MFA kapalı'}</span>{user.lockedUntil && new Date(user.lockedUntil).getTime() > Date.now() && <span className="stock-state stock-low"><i />Kilitli</span>}{user.hasStoredPassword ? <span className="stock-state stock-ok"><i />Parola kasada</span> : <span className="stock-state stock-low"><i />Parola yok</span>}</div></td>
            <td data-label="İşlem"><div className="row-menu-wrap">
              <button type="button" className="row-more" aria-label={`${user.displayName} işlemleri`} aria-expanded={menu?.user.userId === user.userId} onClick={event => openRowMenu(event, user)}>⋯</button>
              
            </div></td>
          </tr>)}</tbody></table></div> : <Empty title="Bu işletmede kullanıcı yok" body="İşletme sahibi veya ekip üyesi ekleyin." />}
        </>}
      </section>
    </div>
    {modal === 'business' && <CreateBusinessModal close={() => setModal('')} plans={plans} onCreate={async payload => {
      let result: any
      const saved = await act(async () => { result = await api('/platform/businesses', json(payload)) }, 'İşletme ve sahip hesabı oluşturuldu.')
      if (saved && result) {
        showCredential('İşletme sahibi parolası', { displayName: result.owner?.displayName, email: result.owner?.email }, result.password, result.message)
        void loadBusinesses()
      }
      return saved
    }} />}
    {modal === 'user' && selected && <Modal title={`${selected.name} · kullanıcı ekle`} close={() => setModal('')}><form className="modal-form" onSubmit={async e => {
      e.preventDefault(); const f = new FormData(e.currentTarget); let result: any
      const saved = await act(async () => { result = await api(`/platform/businesses/${selected.id}/users`, json({ firstName: f.get('firstName'), lastName: f.get('lastName'), email: f.get('email'), role: f.get('role'), jobTitle: f.get('jobTitle') || null })) }, 'Kullanıcı işletmeye eklendi.')
      if (saved && result) {
        setModal('')
        if (result.password) showCredential('Yeni kullanıcı parolası', { displayName: result.user?.displayName, email: result.user?.email }, result.password, result.message)
        else showCredential('Mevcut hesap', { displayName: result.user?.displayName, email: result.user?.email }, null, result.message)
        void loadUsers(selected.id); void loadBusinesses()
      }
    }}>
      <div className="form-grid"><label>Ad<input name="firstName" required maxLength={80} /></label><label>Soyad<input name="lastName" required maxLength={80} /></label><label className="span-two">E-posta<input name="email" required type="email" autoComplete="off" /></label><label>Yetki<select name="role" required defaultValue="Technician"><option value="Owner">İşletme sahibi</option><option value="Manager">Yönetici</option><option value="Advisor">Servis danışmanı</option><option value="Technician">Teknisyen</option><option value="Accountant">Muhasebe</option></select></label><label>Meslek unvanı<select name="jobTitle" defaultValue=""><option value="">Seçilmedi</option>{Object.entries(jobTitleLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label></div>
      <div className="inline-note"><span>i</span> E-posta daha önce kullanıldıysa mevcut hesap bu işletmeye üye yapılır. Yeni hesap için geçici parola üretilir ve şifreli kasaya kaydedilir.</div>
      <div className="modal-actions"><button type="button" className="button button-light" onClick={() => setModal('')}>Vazgeç</button><button className="button button-primary" disabled={busy}>Kullanıcıyı ekle</button></div>
    </form></Modal>}
    {modal === 'credential' && credential && <Modal title={credential.title} close={() => setModal('')}><div className="credential-card">
      <span className="credential-icon">⌘</span>
      <div><b>{credential.displayName || credential.email}</b><small>{credential.email}</small></div>
      {credential.password ? <><label>Geçici parola</label><code className="credential-password">{credential.password}</code><div className="credential-actions"><CopyButton value={credential.password} label="Parolayı kopyala" copiedLabel="Parola kopyalandı ✓" className="button button-primary" /><button type="button" className="button button-light" onClick={() => setModal('')}>Tamam</button></div></> : <><p>{credential.message}</p><div className="modal-actions"><button type="button" className="button button-light" onClick={() => setModal('')}>Kapat</button></div></>}
      <p className="credential-note">{credential.message}</p>
    </div></Modal>}
    {manageBusiness && <BusinessManageModal business={manageBusiness} plans={plans} close={() => setManageBusiness(null)} act={act} onSaved={async () => { await loadBusinesses() }} />}
    {menu && createPortal(<>
      <button type="button" className="row-menu-backdrop row-menu-backdrop-fixed" aria-label="Menüyü kapat" onClick={() => setMenu(null)} />
      <div className="row-menu row-menu-fixed" role="menu" style={{ right: menu.right, ...(menu.openUp ? { bottom: menu.bottom } : { top: menu.top }) }}>
        <div className="row-menu-title"><b>{menu.user.displayName}</b><small>{menu.user.email}</small></div>
        {menu.user.passwordRevealEnabled === true && <button type="button" role="menuitem" disabled={busy || !menu.user.hasStoredPassword} onClick={() => { const user = menu.user; setMenu(null); setReasonPrompt({ title: 'Parola görüntülensin mi?', body: `${user.displayName} hesabının parolası görüntülenecek. Bu işlem denetim kaydına yazılır.`, confirmLabel: 'Parolayı göster', run: reason => revealPassword(user, reason) }) }}>Parolayı göster</button>}
        <button type="button" role="menuitem" disabled={busy} onClick={() => { const user = menu.user; setMenu(null); setConfirmRequest({ title: 'Parola sıfırlansın mı?', body: `${user.displayName} için yeni bir geçici parola üretilecek ve açık oturumları kapatılacak. Yeni parolayı güvenli bir kanaldan iletin.`, confirmLabel: 'Parolayı sıfırla', run: () => resetPassword(user) }) }}>Parolayı sıfırla</button>
        {(menu.user.mfaEnabled || menu.user.lockedUntil) && <button type="button" role="menuitem" disabled={busy} onClick={() => { const user = menu.user; setMenu(null); setConfirmRequest({ title: 'MFA sıfırlansın mı?', body: `${user.displayName} için authenticator kaydı ve varsa hesap kilidi kaldırılacak. Kullanıcı bir sonraki girişinde MFA’yı yeniden kuracak.`, confirmLabel: 'MFA’yı sıfırla', run: () => resetMfa(user) }) }}>MFA’yı sıfırla</button>}
        {!menu.user.isPlatformOwner && <button type="button" role="menuitem" className="danger" disabled={busy || !menu.user.isActive} onClick={() => { const user = menu.user; setMenu(null); setReasonPrompt({ title: 'Destek girişi yapılsın mı?', body: `${selected?.name} işletmesine ${user.displayName} hesabıyla destek girişi yapılacak. İşiniz bitince çıkış yapın.`, confirmLabel: 'Destek girişi yap', run: reason => supportLogin(user, reason) }) }}>Destek girişi</button>}
      </div>
    </>, document.body)}
    {reasonPrompt && <Modal title={reasonPrompt.title} close={() => setReasonPrompt(null)}><form className="modal-form" onSubmit={async event => {
      event.preventDefault()
      const reason = String(new FormData(event.currentTarget).get('reason') || '').trim()
      if (reason.length < 10) return
      const prompt = reasonPrompt
      setReasonPrompt(null)
      await prompt.run(reason)
    }}>
      <p className="reason-prompt-body">{reasonPrompt.body}</p>
      <label>İşlem gerekçesi<textarea name="reason" rows={3} required minLength={10} maxLength={500} placeholder="Örn. Müşteri destek talebi #1234 için hesap kontrolü." /></label>
      <div className="inline-note"><span>i</span> Gerekçe denetim kaydına yazılır ve sonradan değiştirilemez.</div>
      <div className="modal-actions"><button type="button" className="button button-light" onClick={() => setReasonPrompt(null)}>Vazgeç</button><button className="button button-primary">{reasonPrompt.confirmLabel}</button></div>
    </form></Modal>}
    {confirmRequest && <ConfirmModal request={confirmRequest} close={() => setConfirmRequest(null)} />}
  </>
}

