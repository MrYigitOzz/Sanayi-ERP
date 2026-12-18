import { createContext, type FormEvent, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { IScannerControls } from '@zxing/browser'
import { Bell, CalendarDays, CarFront, ChartColumn, Check, ClipboardCheck, ClipboardList, CreditCard, Download, Gauge, LogOut, Menu, Moon, Package, Plus, RotateCcw, ScanLine, Search, Settings, Sun, Upload, UserRound, Users, Wallet, Wrench, X } from 'lucide-react'
import MaintenancePanel from './features/MaintenancePanel'
import { printDeliveryReceipt } from './features/deliveryReceipt'
import { printCashDayReport } from './features/cashDayReport'
import GlobalSearch from './features/GlobalSearch'
import { printIntakeReceipt, printPaymentReceipt, printQuote } from './features/serviceDocuments'

const API = import.meta.env.VITE_API_URL || '/api/v1'
type Session = { userId: string; displayName: string; email: string; role: 'Shop' | 'Portal' | 'PlatformOwner'; tenantId?: string; membershipRole?: string; platformOwner?: boolean; supportSession?: boolean; planCode?: string; planName?: string; billingCycle?: string; planFeatures?: string[]; maxUsers?: number | null }
type MfaState =
  | { kind: 'verify'; token: string }
  | { kind: 'setup'; token: string; secret: string; uri: string }
  | { kind: 'codes'; codes: string[]; response: any }
type NavItem = { key: string; label: string; icon: ReactNode; group?: string }
type Act = (work: () => Promise<any>, success?: string | ((result: any) => string | undefined)) => Promise<boolean>
type ConfirmRequest = { title: string; body: string; confirmLabel: string; run: () => Promise<void> }
type FeedbackContextValue = {
  error: string
  notice: string
  clear: () => void
  clearError: () => void
  registerModal: () => () => void
}
const FeedbackContext = createContext<FeedbackContextValue>({
  error: '',
  notice: '',
  clear: () => undefined,
  clearError: () => undefined,
  registerModal: () => () => undefined,
})
const shopNav: NavItem[] = [
  { key: 'overview', label: 'Genel bakış', icon: <Gauge />, group: 'ÇALIŞMA ALANI' },
  { key: 'orders', label: 'İş emirleri', icon: <ClipboardList /> },
  { key: 'customers', label: 'Müşteriler & araçlar', icon: <CarFront /> },
  { key: 'appointments', label: 'Randevular', icon: <CalendarDays />, group: 'OPERASYON' },
  { key: 'inventory', label: 'Stok yönetimi', icon: <Package /> },
  { key: 'import', label: 'Hızlı veri aktarımı', icon: <Upload /> },
  { key: 'finance', label: 'Gelir & gider', icon: <Wallet /> },
  { key: 'reports', label: 'Raporlar', icon: <ChartColumn /> },
  { key: 'billing', label: 'Abonelik', icon: <CreditCard />, group: 'HESAP' },
  { key: 'team', label: 'Ekip yönetimi', icon: <Users /> },
  { key: 'settings', label: 'Hesap & ayarlar', icon: <Settings /> },
]
const portalNav: NavItem[] = [
  { key: 'portal-home', label: 'Araçlarım', icon: <CarFront />, group: 'ARAÇ SAHİBİ' },
  { key: 'portal-history', label: 'Servis geçmişi', icon: <ClipboardList /> },
  { key: 'portal-access', label: 'Erişim izinleri', icon: <Check /> },
  { key: 'settings', label: 'Hesap & ayarlar', icon: <Settings /> },
]
const platformNav: NavItem[] = [
  { key: 'platform', label: 'İşletme yönetimi', icon: <Users />, group: 'PLATFORM' },
  { key: 'settings', label: 'Hesap & ayarlar', icon: <Settings /> },
]
const statusLabels: Record<string, string> = { Received: 'Kabul edildi', Diagnosis: 'Arıza tespiti', AwaitingApproval: 'Onay bekliyor', Approved: 'Onaylandı', InProgress: 'İşlemde', QualityCheck: 'Kalite kontrolü', Completed: 'Tamamlandı', Delivered: 'Teslim edildi', Cancelled: 'İptal edildi' }
const changeFieldLabels: Record<string, string> = { LineAdded: 'Kalem eklendi', LineUpdated: 'Kalem güncellendi', LineDeleted: 'Kalem silindi', Mileage: 'Kilometre güncellendi', CustomerComplaint: 'Müşteri şikâyeti güncellendi', DamageNotes: 'Hasar / kabul notu güncellendi', InternalNotes: 'Servis içi not güncellendi', AssignedUser: 'Usta ataması güncellendi' }
const documentCategoryLabels: Record<string, string> = {
  VehiclePhoto: 'Araç fotoğrafı',
  Estimate: 'Teklif',
  Report: 'Servis raporu',
  Other: 'Diğer',
  AfterServicePhoto: 'İşlem sonrası fotoğraf',
  AfterServiceReport: 'İşlem sonrası rapor',
  AfterServiceOther: 'İşlem sonrası belge',
}
const diagnosisOutcomeLabels: Record<string, string> = { Found: 'Arıza bulundu', NotFound: 'Arıza bulunamadı ama nedeni var', NoFault: 'Arıza yok' }
const activityTypeLabels: Record<string, string> = { WorkPerformed: 'Yapılan işlem', PartReplaced: 'Değişen parça', Finding: 'Tespit', Note: 'Not', FollowUp: 'Sonraki bakım' }
const workOrderFlow = ['Received', 'Diagnosis', 'AwaitingApproval', 'Approved', 'InProgress', 'QualityCheck', 'Completed', 'Delivered']
const workOrderNext: Record<string, string[]> = {
  Received: ['Diagnosis', 'Cancelled'],
  Diagnosis: ['AwaitingApproval', 'Cancelled'],
  AwaitingApproval: ['Cancelled'],
  Approved: ['InProgress', 'Cancelled'],
  InProgress: ['QualityCheck'],
  QualityCheck: ['InProgress', 'Completed'],
  Completed: ['Delivered'],
}
const workOrderStepHints: Record<string, string> = {
  Received: 'Araç kabulü tamamlandı. Arıza tespitine geçerek kontrollere başlayın.',
  Diagnosis: 'Arıza tespitini kaydedin. Ardından fiyatlı iş listesini müşteri onayına gönderin.',
  AwaitingApproval: 'Müşteri onayı alınmadan işleme başlanamaz. Portal onayı veya yetkili kişinin kayıtlı onayı gerekir.',
  Approved: 'Müşteri onayı alındı. Stok parçaları hazırsa işleme başlayın.',
  InProgress: 'İşlem sürüyor. Yapılan işleri, değişen parçaları ve notları servis günlüğüne ekleyin.',
  QualityCheck: 'Teslim öncesi kalite kontrol listesindeki beş maddeyi tamamlayın.',
  Completed: 'İş tamamlandı. Araç teslim edildiğinde iş tutarı gelir kayıtlarına otomatik işlenir.',
  Delivered: 'Araç teslim edildi ve iş emri kapatıldı.',
  Cancelled: 'Bu iş emri iptal edildi. Gerekirse yeni bir iş emri oluşturun.',
}
const appointmentWeekdays = [{ value: 1, label: 'Pazartesi' }, { value: 2, label: 'Salı' }, { value: 3, label: 'Çarşamba' }, { value: 4, label: 'Perşembe' }, { value: 5, label: 'Cuma' }, { value: 6, label: 'Cumartesi' }, { value: 7, label: 'Pazar' }]
const money = (n?: number) => new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', maximumFractionDigits: 0 }).format(n || 0)
const qty = (n?: number) => new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 3 }).format(Number(n) || 0)
const isPackageUnit = (unit?: string) => /kutu|paket/i.test(unit || '')
const partDisplayName = (part: any) => part?.size ? `${part.name} · ${part.size}` : String(part?.name || '')
const partMeta = (part: any) => {
  const bits: string[] = []
  if (part?.size) bits.push(part.size)
  if (part?.unitsPerPackage) bits.push(`1 ${part.unit || 'paket'} = ${qty(part.unitsPerPackage)} adet`)
  return bits.join(' · ')
}
const partOptionLabel = (part: any, withStock = true) => {
  const stock = withStock
    ? ` (${qty(part.quantityOnHand)} ${part.unit || 'adet'}${part.unitsPerPackage ? ` · ${qty(Number(part.quantityOnHand) * Number(part.unitsPerPackage))} adet` : ''})`
    : ''
  return `${part.sku} · ${partDisplayName(part)}${stock}`
}
const cycleUnit = (billingCycle?: string) => billingCycle === 'Yearly' ? 'yıl' : 'ay'
const planFeatureLabels: Record<string, string> = {
  workOrders: 'İş emirleri', customers: 'Müşteri ve araçlar', inventory: 'Stok yönetimi', appointments: 'Randevular',
  finance: 'Gelir ve gider', team: 'Ekip yönetimi', portal: 'Araç sahibi portalı', reports: 'Gelişmiş raporlar',
  multiBranch: 'Çoklu şube', prioritySupport: 'Öncelikli destek',
}
function planAllows(session: Session, feature?: string) {
  return !feature || !session.planFeatures || session.planFeatures.includes(feature)
}
const date = (value?: string) => value ? new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : '—'
const dateOnly = (value?: string) => {
  if (!value) return '—'
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value)
  return Number.isNaN(parsed.getTime()) ? value : new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium' }).format(parsed)
}
const grantActive = (g: any) => !g.revokedAt && (!g.expiresAt || new Date(g.expiresAt).getTime() > Date.now())
function greetingForNow(now = new Date()) {
  const hour = now.getHours()
  const dayKey = Math.floor(now.getTime() / 86400000)
  if (hour >= 5 && hour < 11) return ['Günaydın, işiniz yolunda mı?', 'Günaydın, servise hoş geldiniz.'][dayKey % 2]
  if (hour >= 11 && hour < 17) return ['İyi günler, servisiniz nasıl gidiyor?', 'İyi günler, bugünün işlerine göz atın.'][dayKey % 2]
  if (hour >= 17 && hour < 22) return ['İyi akşamlar, günün özetine göz atın.', 'İyi akşamlar, kapanışa hazır mısınız?'][dayKey % 2]
  return ['İyi geceler, yarının planını hazırlayın.', 'İyi geceler, servis özetiniz burada.'][dayKey % 2]
}
const localDateInput = (value = new Date()) => `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
const inDaysInput = (days: number) => localDateInput(new Date(Date.now() + days * 86400000))
type AvailabilitySlot = { startsAt: string; label: string; remaining: number }
type AvailabilityDay = { date: string; isOpen: boolean; closedReason?: string | null; slotMinutes: number; capacity: number; totalSlots: number; availableSlots: number; slots: AvailabilitySlot[] }
function useAvailability(endpoint: string | null) {
  const [data, setData] = useState<AvailabilityDay | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!endpoint) { setData(null); setLoading(false); setError(''); return }
    let alive = true
    setLoading(true); setError(''); setData(null)
    void api<AvailabilityDay>(endpoint)
      .then(value => { if (alive) setData(value) })
      .catch(e => { if (alive) setError(e instanceof Error ? e.message : 'Uygun saatler yüklenemedi.') })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [endpoint])
  return { data, loading, error }
}
function SlotPicker({ data, loading, error, selected, onSelect, emptyMessage }: { data: AvailabilityDay | null; loading: boolean; error: string; selected: string; onSelect: (value: string) => void; emptyMessage?: string }) {
  if (loading) return <div className="slot-picker slot-picker-message"><span className="loading-spinner" /> Uygun saatler kontrol ediliyor…</div>
  if (error) return <div className="slot-picker slot-picker-error">{error}</div>
  if (!data) return <div className="slot-picker slot-picker-message">{emptyMessage || 'Tarih seçtiğinizde yalnızca uygun saatler listelenir.'}</div>
  if (!data.isOpen) return <div className="slot-picker slot-picker-message">{data.closedReason || 'Servis bu gün kapalı.'}</div>
  if (!data.slots.length) return <div className="slot-picker slot-picker-message">Bu gün için uygun saat kalmadı. Başka bir tarih seçin.</div>
  return <div className="slot-picker">
    <div className="slot-picker-caption"><b>Uygun saatler</b><small>{data.slotMinutes} dk aralık · aynı anda {data.capacity} araç</small></div>
    <div className="slot-grid">{data.slots.map(slot => <button type="button" key={slot.startsAt} className={`slot-chip ${selected === slot.startsAt ? 'selected' : ''}`} onClick={() => onSelect(slot.startsAt)}>{slot.label}{slot.remaining === 1 && <small>Son yer</small>}</button>)}</div>
  </div>
}
function navForSession(session: Session): NavItem[] {
  if (session.role === 'Portal') return portalNav
  if (session.role === 'PlatformOwner') return platformNav
  const canManageTeam = session.membershipRole === 'Owner' || session.membershipRole === 'Manager'
  const canManageBilling = ['Owner', 'Manager', 'Accountant'].includes(session.membershipRole || '')
  const featureForView: Record<string, string> = { appointments: 'appointments', inventory: 'inventory', finance: 'finance', team: 'team', reports: 'reports' }
  return shopNav.filter(item => {
    if (item.key === 'team' && !canManageTeam) return false
    if (item.key === 'import' && !canManageTeam) return false
    if (item.key === 'billing' && !canManageBilling) return false
    if (['inventory', 'finance', 'reports'].includes(item.key) && !canManageBilling) return false
    return planAllows(session, featureForView[item.key])
  })
}
function inviteKindFromUrl(): 'portal' | 'team' | null {
  const query = new URLSearchParams(window.location.search)
  return query.get('portalInvite') ? 'portal' : query.get('teamInvite') ? 'team' : null
}
type PlatformPlan = { code: string; name: string; monthlyPrice: number; yearlyPrice: number; description: string; features?: string[]; maxUsers?: number | null }
const fallbackPlatformPlans: PlatformPlan[] = [
  { code: 'starter', name: 'Başlangıç', monthlyPrice: 1490, yearlyPrice: 14900, description: 'Tek servis, iş emri ve müşteri yönetimi.', features: ['workOrders', 'customers'], maxUsers: 1 },
  { code: 'professional', name: 'Profesyonel', monthlyPrice: 2990, yearlyPrice: 29900, description: 'Ekip, stok, randevu, finans ve araç sahibi portalı.', features: ['workOrders', 'customers', 'inventory', 'appointments', 'finance', 'team', 'portal'], maxUsers: 10 },
  { code: 'enterprise', name: 'Kurumsal', monthlyPrice: 5990, yearlyPrice: 59900, description: 'Çoklu şube, gelişmiş raporlar ve öncelikli destek.', features: ['workOrders', 'customers', 'inventory', 'appointments', 'finance', 'team', 'portal', 'reports', 'multiBranch', 'prioritySupport'], maxUsers: null },
]
function platformLoginAvailable() {
  const configured = import.meta.env.VITE_SHOW_PLATFORM_LOGIN
  if (configured === 'true') return true
  if (configured === 'false') return false
  const host = window.location.hostname.toLowerCase()
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.local')
    || /^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host)
}

function csrfToken() {
  const match = document.cookie.match(/(?:^|;\s*)oto-servis-csrf=([^;]+)/)
  return match ? decodeURIComponent(match[1]) : ''
}
function csrfHeaders(method = 'GET'): Record<string, string> {
  const token = csrfToken()
  return token && !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase()) ? { 'X-CSRF-Token': token } : {}
}
async function api<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 15000)
  const signal = init.signal ? AbortSignal.any([init.signal, controller.signal]) : controller.signal
  let response: Response
  const isFormData = typeof FormData !== 'undefined' && init.body instanceof FormData
  try { response = await fetch(`${API}${path}`, { credentials: 'include', cache: 'no-store', ...init, signal, headers: { ...(init.body && !isFormData ? { 'Content-Type': 'application/json' } : {}), ...csrfHeaders(init.method), ...init.headers } }) }
  finally { window.clearTimeout(timeout) }
  if (!response.ok) {
    let message = `İstek başarısız (${response.status})`
    let body: any = null
    try { body = await response.json(); message = body.message || body.detail || body.title || message; if (body.traceId) message += ` (İzleme: ${body.traceId})` } catch { /* empty response */ }
    throw Object.assign(new Error(message), { status: response.status, body })
  }
  if (response.status === 204) return undefined as T
  return response.json()
}
const json = (value: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(value) })
function downloadJsonFile(fileName: string, value: unknown) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [view, setView] = useState('overview')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  const [apiOnline, setApiOnline] = useState<boolean | null>(null)
  const [retryKey, setRetryKey] = useState(0)
  const [theme, setTheme] = useState<'light' | 'dark'>(() => localStorage.getItem('servis360-theme') === 'dark' ? 'dark' : 'light')
  const [navOpen, setNavOpen] = useState(false)
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [dashboardSummary, setDashboardSummary] = useState<any>(null)
  const [modalDepth, setModalDepth] = useState(0)
  const [invitePromptDismissed, setInvitePromptDismissed] = useState(false)

  useEffect(() => {
    let alive = true
    setLoading(true)
    void (async () => {
      try {
        const health = await fetch(`${API}/health`, { signal: AbortSignal.timeout(8000) })
        if (!health.ok) throw new Error('API sağlık kontrolü başarısız.')
        if (alive) setApiOnline(true)
        try { const me = await api<Session>('/me'); if (alive) setSession(me) }
        catch (error) { if ((error as { status?: number }).status === 401) { if (alive) setSession(null) } else throw error }
      } catch { if (alive) { setApiOnline(false); setSession(null) } }
      finally { if (alive) setLoading(false) }
    })()
    return () => { alive = false }
  }, [retryKey])
  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem('servis360-theme', theme) }, [theme])
  useEffect(() => {
    if (!session) return
    const allowed = navForSession(session).map(item => item.key)
    const requested = window.location.hash.slice(1)
    const next = allowed.includes(requested) ? requested : allowed[0]
    setView(next)
    if (requested && !allowed.includes(requested)) window.history.replaceState({}, '', `${window.location.pathname}${window.location.search}#${next}`)
  }, [session])
  useEffect(() => {
    if (!session) return
    const allowed = navForSession(session).map(item => item.key)
    if (allowed.includes(view)) return
    const next = allowed[0]
    setView(next)
    window.history.replaceState({}, '', `${window.location.pathname}${window.location.search}#${next}`)
  }, [session, view])
  useEffect(() => { const syncHash = () => { const key = window.location.hash.slice(1); if (key) setView(key) }; window.addEventListener('hashchange', syncHash); return () => window.removeEventListener('hashchange', syncHash) }, [])
  useEffect(() => {
    if (session?.role !== 'Shop') return
    let alive = true
    void api('/dashboard').then(value => { if (alive) setDashboardSummary(value) }).catch(() => { if (alive) setDashboardSummary(null) })
    return () => { alive = false }
  }, [session, refreshKey])
  const refresh = useCallback(() => setRefreshKey(x => x + 1), [])
  const act = useCallback(async (work: () => Promise<any>, success?: string | ((result: any) => string | undefined)) => {
    setError(''); setNotice('')
    try {
      const result = await work()
      const message = typeof success === 'function' ? success(result) : success
      if (message) setNotice(message)
      refresh(); return true
    }
    catch (e) { setError(e instanceof Error ? e.message : 'İşlem tamamlanamadı.'); return false }
  }, [refresh])
  const clearFeedback = useCallback(() => { setError(''); setNotice('') }, [])
  const clearFeedbackError = useCallback(() => setError(''), [])
  const registerModal = useCallback(() => {
    setModalDepth(depth => depth + 1)
    return () => setModalDepth(depth => Math.max(0, depth - 1))
  }, [])
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 6000)
    return () => window.clearTimeout(timer)
  }, [notice])

  if (loading) return <StartupScreen />
  if (!apiOnline) return <ConnectionScreen retry={() => setRetryKey(x => x + 1)} />
  if (!session) return <AuthScreen onSession={setSession} />

  const nav = navForSession(session)
  const allowedViews = nav.map(item => item.key)
  const safeView = allowedViews.includes(view) ? view : nav[0].key
  const current = nav.find(x => x.key === safeView) || nav[0]
  const logout = async () => {
    const result = await api<any>('/auth/logout', { method: 'POST' }).catch(() => null)
    if (result?.supportReturn) { window.location.assign(result.redirect || '/'); return }
    setSession(null); setView('overview')
  }
  const inviteKind = inviteKindFromUrl()
  if (inviteKind && !invitePromptDismissed) return <InviteSessionGate session={session} kind={inviteKind} onLogout={async () => { await api('/auth/logout', { method: 'POST' }).catch(() => undefined); setSession(null); setView('overview') }} onDismiss={() => {
    const url = new URL(window.location.href)
    url.searchParams.delete('portalInvite'); url.searchParams.delete('teamInvite'); url.searchParams.delete('email')
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`)
    setInvitePromptDismissed(true)
  }} onClaimed={async () => {
    const url = new URL(window.location.href)
    url.searchParams.delete('portalInvite'); url.searchParams.delete('teamInvite'); url.searchParams.delete('email')
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`)
    setInvitePromptDismissed(true)
    setNotice('Araç hesabınıza bağlandı. Servis geçmişinizi görüntüleyebilirsiniz.')
    refresh()
  }} />
  return <FeedbackContext.Provider value={{ error, notice, clear: clearFeedback, clearError: clearFeedbackError, registerModal }}>
    <div className="app-shell">
    {navOpen && <button className="nav-backdrop" aria-label="Menüyü kapat" onClick={() => setNavOpen(false)} />}
    <aside className={`sidebar ${navOpen ? 'sidebar-open' : ''}`}>
      <div className="brand"><div className="brand-mark">S</div><div><strong>servis<span>360</span></strong><small>{session.role === 'Portal' ? 'ARAÇ SAHİBİ PORTALI' : session.role === 'PlatformOwner' ? 'PLATFORM YÖNETİMİ' : 'SERVİS YÖNETİMİ'}</small></div><button className="mobile-close" aria-label="Menüyü kapat" onClick={() => setNavOpen(false)}><X /></button></div>
      <div className="side-caption">MENÜ</div>
      <nav aria-label="Ana menü">{nav.map((item, i) => <div key={item.key}>
        {item.group && <div className={`nav-group ${i ? 'nav-group-spaced' : ''}`}>{item.group}</div>}
        <button className={`nav-item ${safeView === item.key ? 'active' : ''}`} aria-current={safeView === item.key ? 'page' : undefined} title={item.label} onClick={() => { setView(item.key); window.location.hash = item.key; clearFeedback(); setNavOpen(false) }}><span className="nav-icon">{item.icon}</span>{item.label}{item.key === 'orders' && dashboardSummary?.openOrders > 0 && <span className="nav-count">{dashboardSummary.openOrders}</span>}</button>
      </div>)}</nav>
      <div className="sidebar-bottom"><div className="support-card support-card-soon" aria-disabled="true" title="Yardım merkezi yakında kullanıma açılacak"><span className="coming-soon-ribbon">Yakında</span><span className="support-icon">?</span><div><b>Yardıma mı ihtiyacınız var?</b><small>Yardım merkezi yakında.</small></div><span className="chevron">›</span></div><div className="profile-row"><button className="avatar profile-avatar-button" onClick={() => { setView('settings'); setNavOpen(false) }} aria-label="Hesap ayarları">{session.displayName.slice(0, 1).toUpperCase()}</button><button className="profile-copy profile-open" onClick={() => { setView('settings'); setNavOpen(false) }}><b>{session.displayName}</b><small>{session.role === 'Portal' ? 'Araç sahibi' : session.role === 'PlatformOwner' ? 'Platform sahibi' : roleLabels[session.membershipRole || ''] || session.membershipRole || 'Servis kullanıcısı'}</small></button><button className="icon-button" title="Oturumu kapat" onClick={logout}><LogOut size={18} /></button></div></div>
    </aside>
    <main className="main-area">
      <header className="topbar"><div className="topbar-left"><button className="mobile-menu" onClick={() => setNavOpen(true)} aria-label="Menüyü aç"><Menu /></button><div className="breadcrumbs"><span>Servis360</span><i>›</i><strong>{current.label}</strong></div></div><div className="top-actions"><span className={`online-pill ${apiOnline ? 'connected' : ''}`}><i /> {apiOnline ? 'Bağlı' : 'Bağlantı yok'}</span><div className="top-popover-wrap"><button className="top-icon" title="Bildirimler" aria-label="Bildirimler" onClick={() => setNotificationsOpen(!notificationsOpen)}><Bell size={19} />{((dashboardSummary?.awaitingApproval || 0) + (dashboardSummary?.lowStock || 0)) > 0 && <i className="notification-dot" />}</button>{notificationsOpen && <NotificationPanel summary={dashboardSummary} close={() => setNotificationsOpen(false)} onNavigate={key => { setView(key); window.location.hash = key; setNotificationsOpen(false) }} />}</div><button className="top-icon theme-toggle" title={theme === 'light' ? 'Koyu tema' : 'Açık tema'} aria-label={theme === 'light' ? 'Koyu temaya geç' : 'Açık temaya geç'} onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>{theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}</button><button className="top-avatar" aria-label="Hesap ayarları" onClick={() => { setView('settings'); window.location.hash = 'settings' }}>{session.displayName.slice(0, 1).toUpperCase()}</button></div></header>
      <section className="page-content">
        {session.supportSession && <div className="support-session-bar" role="status"><span className="support-session-icon">⌘</span><div><b>Destek oturumu açık</b><small>{session.displayName} hesabıyla işlem yapıyorsunuz. Çıkış yaptığınızda önceki hesabınıza döneceksiniz.</small></div><button type="button" className="button button-light button-small" onClick={() => void logout()}>Destek oturumunu kapat</button></div>}
        {session.role === 'PlatformOwner' ? (safeView === 'settings'
          ? <SettingsPage isPortal={false} session={session} onProfileSaved={displayName => setSession(old => old ? { ...old, displayName } : old)} />
          : <PlatformPage act={act} session={session} />)
          : safeView === 'settings' ? <SettingsPage isPortal={session.role === 'Portal'} session={session} onProfileSaved={displayName => setSession(old => old ? { ...old, displayName } : old)} /> : session.role === 'Portal'
          ? <PortalPage view={safeView} refreshKey={refreshKey} act={act} />
          : <ShopPage view={safeView} refreshKey={refreshKey} act={act} session={session} onSession={setSession} />}
        <footer className="page-footer"><span>© 2026 Servis360</span><span>Sanayi servisleri için sade iş akışı</span></footer>
      </section>
    </main>
    {modalDepth === 0 && (error || notice) && <div className="toast-stack" aria-live="polite">
      {error && <div className="toast toast-error" role="alert"><span>!</span>{error}<button aria-label="Hatayı kapat" onClick={() => setError('')}>×</button></div>}
      {notice && <div className="toast toast-success" role="status"><span>✓</span>{notice}<button aria-label="Bildirimi kapat" onClick={() => setNotice('')}>×</button></div>}
    </div>}
    </div>
  </FeedbackContext.Provider>
}

type AccountProfile = { userId: string; firstName: string; lastName: string; displayName: string; email: string; appRole: string; membershipRole?: string; businessName?: string; businessSlug?: string; businessPhone?: string; businessCity?: string; businessDistrict?: string; businessAddress?: string; businessPostalCode?: string; subscription?: { status: string; monthlyPrice: number; currency: string; trialEndsAt: string; planCode?: string; planName?: string | null; baseMonthlyPrice?: number; billingCycle?: string } | null }

function StartupScreen() {
  return <main className="startup-screen"><div className="startup-card"><div className="brand-mark">S</div><div><strong>Servis360 açılıyor</strong><p>Servis hesabınız güvenli şekilde kontrol ediliyor.</p></div><span className="loading-spinner" /></div></main>
}

function ConnectionScreen({ retry }: { retry: () => void }) {
  return <main className="startup-screen"><section className="connection-card"><div className="connection-icon"><Wrench size={24} /></div><span className="eyebrow text-eyebrow">SERVİS360 BAĞLANTISI</span><h1>Uygulama sunucusuna ulaşılamıyor</h1><p>Web arayüzü yüklendi ancak API henüz yanıt vermiyor. Docker Desktop’ı açın, motorun çalıştığını bekleyin ve proje klasöründe servisleri başlatın.</p><div className="connection-steps"><code>docker compose up --build</code><small>İlk kez açıyorsanız önce <code>Copy-Item .env.example .env</code> çalıştırın.</small></div><div className="connection-actions"><button className="button button-primary" onClick={retry}>Yeniden dene</button><a className="button button-light" href={`${API}/health`} target="_blank" rel="noreferrer">API durumunu aç</a></div><small className="connection-address">Web: http://localhost:8081 · API: http://localhost:8080</small></section></main>
}

function NotificationPanel({ summary, close, onNavigate }: { summary: any; close: () => void; onNavigate: (key: string) => void }) {
  const items = [
    ...(summary?.awaitingApproval ? [{ key: 'orders', icon: <ClipboardList size={17} />, title: `${summary.awaitingApproval} iş emri müşteri onayı bekliyor`, detail: 'Teklifleri gözden geçirin.' }] : []),
    ...(summary?.lowStock ? [{ key: 'inventory', icon: <Package size={17} />, title: `${summary.lowStock} parçada stok seviyesi düşük`, detail: 'Stok seviyelerini kontrol edin; mal kabulü yakında kullanıma açılacak.' }] : []),
    ...(summary?.nextAppointments?.length ? [{ key: 'appointments', icon: <CalendarDays size={17} />, title: `${summary.nextAppointments.length} yaklaşan randevu`, detail: 'Servis takvimini görüntüleyin.' }] : []),
  ]
  return <div className="notification-panel"><div className="notification-head"><div><b>Bildirimler</b><small>Operasyon özetiniz</small></div><button aria-label="Bildirimleri kapat" onClick={close}><X size={17} /></button></div>{items.length ? items.map(item => <button className="notification-item" key={item.key} onClick={() => onNavigate(item.key)}><span>{item.icon}</span><span><b>{item.title}</b><small>{item.detail}</small></span></button>) : <div className="notification-empty"><Check size={18} /><b>Şimdilik her şey yolunda</b><small>Yeni bir işlem gerektiğinde burada göreceksiniz.</small></div>}</div>
}

function SettingsPage({ isPortal, session, onProfileSaved }: { isPortal: boolean; session: Session; onProfileSaved: (displayName: string) => void }) {
  const [profile, setProfile] = useState<AccountProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [businessName, setBusinessName] = useState('')
  const [phone, setPhone] = useState('')
  const [businessCity, setBusinessCity] = useState('')
  const [businessDistrict, setBusinessDistrict] = useState('')
  const [businessAddress, setBusinessAddress] = useState('')
  const [businessPostalCode, setBusinessPostalCode] = useState('')
  const canEditBusiness = ['Owner', 'Manager'].includes(session.membershipRole || '')
  useEffect(() => {
    let alive = true
    void api<AccountProfile>('/account/profile').then(data => {
      if (!alive) return
      setProfile(data)
      setFirstName(data.firstName || data.displayName.split(' ')[0] || '')
      setLastName(data.lastName || '')
      setBusinessName(data.businessName || ''); setPhone(data.businessPhone || '')
      setBusinessCity(data.businessCity || ''); setBusinessDistrict(data.businessDistrict || '')
      setBusinessAddress(data.businessAddress || ''); setBusinessPostalCode(data.businessPostalCode || '')
    }).catch(e => { if (alive) setError(e instanceof Error ? e.message : 'Hesap bilgileri yüklenemedi.') }).finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [])
  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setBusy(true); setError(''); setSaved(false)
    try {
      const result = await api<any>('/account/profile', { method: 'PATCH', body: JSON.stringify({ firstName, lastName, businessName: canEditBusiness ? businessName : null, phone: canEditBusiness ? phone : null, businessCity: canEditBusiness ? businessCity : null, businessDistrict: canEditBusiness ? businessDistrict : null, businessAddress: canEditBusiness ? businessAddress : null, businessPostalCode: canEditBusiness ? businessPostalCode : null }) })
      setProfile(old => old ? { ...old, ...result } : old)
      setFirstName(result.firstName); setLastName(result.lastName)
      setBusinessName(result.businessName || ''); setPhone(result.phone || '')
      setBusinessCity(result.businessCity || ''); setBusinessDistrict(result.businessDistrict || '')
      setBusinessAddress(result.businessAddress || ''); setBusinessPostalCode(result.businessPostalCode || '')
      onProfileSaved(result.displayName); setSaved(true)
    } catch (e) { setError(e instanceof Error ? e.message : 'Bilgiler kaydedilemedi.') } finally { setBusy(false) }
  }
  return <>
    <PageHeading eyebrow="HESAP VE TERCİHLER" title="Hesap ayarları" description="Profilinizi, işletme iletişim ve adres bilgilerini ve abonelik durumunu görüntüleyin." />
    {loading ? <div className="panel settings-loading">Hesap bilgileri yükleniyor…</div> : error && !profile ? <div className="settings-error">{error}</div> : <div className="settings-layout">
      <form className="panel settings-card" onSubmit={save}><div className="panel-head"><div><h2>Profil bilgileri</h2><p>Adınız ve soyadınız iş emirleri ve ekip listelerinde kullanılır.</p></div><div className="settings-avatar">{(firstName || session.displayName).slice(0, 1).toUpperCase() || <UserRound />}</div></div>
        <label>Ad<input value={firstName} onChange={e => setFirstName(e.target.value)} required maxLength={80} /></label>
        <label>Soyad<input value={lastName} onChange={e => setLastName(e.target.value)} required maxLength={80} /></label>
        <label className="settings-readonly-email" title="E-posta değişikliği yakında kullanıma açılacak">Giriş e-postası<span className="coming-soon-ribbon">Yakında</span><input value={profile?.email || session.email} readOnly aria-disabled="true" /><small>E-posta değişikliği yakında kullanıma açılacak.</small></label>
        {!isPortal && <><div className="settings-section-label">İŞLETME</div><label>İşletme adı<input value={businessName} onChange={e => setBusinessName(e.target.value)} readOnly={!canEditBusiness} maxLength={160} /></label><label>Telefon<input value={phone} onChange={e => setPhone(e.target.value)} readOnly={!canEditBusiness} maxLength={32} placeholder="İşletme telefon numarası" /></label><label>İl<input value={businessCity} onChange={e => setBusinessCity(e.target.value)} readOnly={!canEditBusiness} maxLength={80} placeholder="Örn. İstanbul" /></label><label>İlçe<input value={businessDistrict} onChange={e => setBusinessDistrict(e.target.value)} readOnly={!canEditBusiness} maxLength={80} placeholder="Örn. Esenyurt" /></label><label>Açık adres<input value={businessAddress} onChange={e => setBusinessAddress(e.target.value)} readOnly={!canEditBusiness} maxLength={300} placeholder="Mahalle, sokak, kapı no" /></label><label>Posta kodu <span className="optional">İsteğe bağlı</span><input value={businessPostalCode} onChange={e => setBusinessPostalCode(e.target.value)} readOnly={!canEditBusiness} maxLength={10} placeholder="34510" /></label><label>İşletme kısa adı<input value={profile?.businessSlug || ''} readOnly /></label>{!canEditBusiness && <p className="settings-hint">İşletme bilgilerini yalnızca Owner veya Manager rolü güncelleyebilir.</p>}</>}
        {error && <div className="form-error">{error}</div>}{saved && <div className="settings-saved"><Check size={16} /> Bilgiler kaydedildi.</div>}
        <div className="modal-actions"><button className="button button-primary" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Değişiklikleri kaydet'}</button></div>
      </form>
      <aside className="panel settings-side"><span className="subtle-label">HESAP ERİŞİMİ</span><h2>{isPortal ? 'Araç sahibi hesabı' : roleLabels[profile?.membershipRole || session.membershipRole || ''] || profile?.membershipRole || session.membershipRole}</h2><p>{profile?.email || session.email}</p>{!isPortal && <><div className="settings-divider" /><span className="subtle-label">ABONELİK</span><h3>{profile?.subscription?.planName || (profile?.subscription?.status === 'Trial' ? 'Deneme sürüyor' : profile?.subscription?.status === 'Active' ? 'Aktif abonelik' : profile?.subscription?.status || 'Abonelik bilgisi yok')}</h3><p>{profile?.subscription ? `${profile.subscription.planName ? `${profile.subscription.planName} · ` : ''}${money(profile.subscription.monthlyPrice)} / ${cycleUnit(profile.subscription.billingCycle)} · ${profile.subscription.billingCycle === 'Yearly' ? 'yıllık yenileme' : 'yenileme her ayın 5’i'}` : 'Paket bilgisi bulunamadı.'}</p>{profile?.subscription?.status === 'Trial' && <small>Deneme bitişi: {date(profile.subscription.trialEndsAt)}</small>}</>}
        <MfaSettingsCard required={session.role === 'PlatformOwner' || ['Owner', 'Manager'].includes(session.membershipRole || '')} />
      </aside>
    </div>}
  </>
}

function MfaSettingsCard({ required }: { required: boolean }) {
  const [status, setStatus] = useState<any>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [mode, setMode] = useState<'' | 'enable' | 'disable' | 'renew'>('')
  const [setup, setSetup] = useState<{ token: string; secret: string; uri: string } | null>(null)
  const [codes, setCodes] = useState<string[] | null>(null)
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const load = async () => {
    try { setStatus(await api('/auth/mfa/status')) }
    catch (e) { setError(e instanceof Error ? e.message : 'MFA durumu yüklenemedi.') }
  }
  useEffect(() => { void load() }, [])
  const reset = () => { setMode(''); setSetup(null); setPassword(''); setCode(''); setError('') }
  const startEnable = async () => {
    setBusy(true); setError(''); setNotice('')
    try {
      const result = await api<any>('/auth/mfa/setup', { method: 'POST' })
      setSetup({ token: result.setupToken, secret: result.secret, uri: result.otpauthUri })
      setMode('enable')
    } catch (e) { setError(e instanceof Error ? e.message : 'MFA kurulumu başlatılamadı.') } finally { setBusy(false) }
  }
  const confirmEnable = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!setup) return
    setBusy(true); setError(''); setNotice('')
    try {
      const result = await api<any>('/auth/mfa/enable', json({ setupToken: setup.token, code }))
      setCodes(result.recoveryCodes || [])
      setNotice('MFA etkinleştirildi. Kurtarma kodlarını güvenli bir yere kaydedin.')
      setMode(''); setSetup(null); setCode('')
      await load()
    } catch (e) { setError(e instanceof Error ? e.message : 'MFA etkinleştirilemedi.') } finally { setBusy(false) }
  }
  const confirmDisable = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setBusy(true); setError(''); setNotice('')
    try {
      await api('/auth/mfa/disable', json({ password, code }))
      window.location.reload()
    } catch (e) { setError(e instanceof Error ? e.message : 'MFA kapatılamadı.') } finally { setBusy(false) }
  }
  const renewCodes = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setBusy(true); setError(''); setNotice('')
    try {
      const result = await api<any>('/auth/mfa/recovery-codes', json({ password, code }))
      setCodes(result.recoveryCodes || [])
      setNotice('Yeni kurtarma kodları oluşturuldu; eski kodlar geçersiz.')
      setMode(''); setPassword(''); setCode('')
      await load()
    } catch (e) { setError(e instanceof Error ? e.message : 'Kurtarma kodları yenilenemedi.') } finally { setBusy(false) }
  }
  const codeList = codes && <div className="mfa-codes">{codes.map(value => <code key={value}>{value}</code>)}</div>
  return <>
    <div className="settings-divider" />
    <span className="subtle-label">İKİ ADIMLI DOĞRULAMA</span>
    {!status && !error && <p>MFA durumu yükleniyor…</p>}
    {status && <>
      <h3>{status.enabled ? 'MFA etkin' : required ? 'MFA kurulumu gerekli' : 'MFA kapalı'}</h3>
      <p>{status.enabled
        ? `Girişte authenticator kodu istenir. Kalan kurtarma kodu: ${status.recoveryCodesRemaining ?? 0}.`
        : required
          ? 'Yönetici hesapları için iki adımlı doğrulama zorunludur. Kurulumu şimdi tamamlayın.'
          : 'Hesabınızı authenticator uygulamasıyla koruyun.'}</p>
      {!status.enabled && !setup && <button type="button" className="button button-primary button-wide" disabled={busy} onClick={() => void startEnable()}>MFA’yı etkinleştir</button>}
      {status.enabled && mode === '' && <div className="mfa-actions">
        <button type="button" className="button button-light button-small" onClick={() => { setMode('renew'); setNotice(''); setError('') }}>Kurtarma kodlarını yenile</button>
        {!required && <button type="button" className="button button-light button-small" onClick={() => { setMode('disable'); setNotice(''); setError('') }}>MFA’yı kapat</button>}
      </div>}
    </>}
    {setup && <form className="form-stack" onSubmit={confirmEnable}>
      <div className="mfa-secret"><code>{setup.secret}</code><CopyButton value={setup.secret} label="Kopyala" className="button button-light button-small" /></div>
      <a className="mfa-uri" href={setup.uri}>Authenticator uygulamasında aç</a>
      <label>Uygulamadaki 6 haneli kod<input value={code} onChange={e => setCode(e.target.value)} required inputMode="numeric" autoComplete="one-time-code" placeholder="000000" /></label>
      <div className="modal-actions"><button type="button" className="button button-light" disabled={busy} onClick={reset}>Vazgeç</button><button className="button button-primary" disabled={busy}>{busy ? 'Etkinleştiriliyor…' : 'Etkinleştir'}</button></div>
    </form>}
    {(mode === 'disable' || mode === 'renew') && <form className="form-stack" onSubmit={mode === 'disable' ? confirmDisable : renewCodes}>
      <label>Parolanız<input type="password" value={password} onChange={e => setPassword(e.target.value)} required autoComplete="current-password" /></label>
      <label>Authenticator kodu<input value={code} onChange={e => setCode(e.target.value)} required inputMode="numeric" autoComplete="one-time-code" placeholder="000000" /></label>
      <div className="modal-actions"><button type="button" className="button button-light" disabled={busy} onClick={reset}>Vazgeç</button><button className={mode === 'disable' ? 'button button-danger' : 'button button-primary'} disabled={busy}>{busy ? 'İşleniyor…' : mode === 'disable' ? 'MFA’yı kapat' : 'Kodları yenile'}</button></div>
    </form>}
    {codeList}
    {codeList && <div className="mfa-actions"><CopyButton value={(codes || []).join('\n')} label="Tümünü kopyala" /></div>}
    {notice && <div className="settings-saved"><Check size={16} /> {notice}</div>}
    {error && <div className="form-error">{error}</div>}
  </>
}

const roleLabels: Record<string, string> = { Owner: 'İşletme sahibi', Manager: 'Yönetici', Advisor: 'Servis danışmanı', Technician: 'Teknisyen', Accountant: 'Muhasebe' }
const jobTitleLabels: Record<string, string> = { Intern: 'Stajyer', Apprentice: 'Çırak', Journeyman: 'Kalfa', Mechanic: 'Oto mekanik ustası', AutoElectrician: 'Oto elektrik ustası', BodyTechnician: 'Kaporta ustası', Painter: 'Boya ustası', TireTechnician: 'Lastik / ön düzen ustası', DiagnosticTechnician: 'Diagnostik ustası', PartsWarehouse: 'Depo / yedek parça sorumlusu', ServiceAdvisor: 'Servis danışmanı', ServiceManager: 'Servis yöneticisi', Accountant: 'Muhasebe personeli' }

function AuthScreen({ onSession }: { onSession: (session: Session) => void }) {
  const query = new URLSearchParams(window.location.search)
  const invitedEmail = inviteKindFromUrl() ? query.get('email') || '' : ''
  const initialInvite = query.get('portalInvite') ? 'portal' : query.get('teamInvite') ? 'team' : null
  const [inviteKind, setInviteKind] = useState<'portal' | 'team' | null>(initialInvite)
  const [register, setRegister] = useState(Boolean(initialInvite))
  const [mode, setMode] = useState<'Shop' | 'Portal' | 'Platform'>(initialInvite === 'portal' ? 'Portal' : 'Shop')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [mfa, setMfa] = useState<MfaState | null>(null)
  const [mfaCode, setMfaCode] = useState('')
  async function finish(response: any, role: Session['role'], fallback: Partial<Session> = {}) {
    const me = await api<Session>('/me').catch(() => null)
    onSession(me ?? {
      userId: response.userId,
      displayName: response.displayName || fallback.displayName || '',
      email: response.email || fallback.email || '',
      role,
      tenantId: response.businessId,
      membershipRole: role === 'Shop' ? response.role : undefined,
      platformOwner: role === 'PlatformOwner' || Boolean(response.platformOwner)
    })
    window.history.replaceState({}, '', window.location.pathname)
  }
  const verifyMfa = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!mfa || mfa.kind !== 'verify') return
    setBusy(true); setError('')
    try {
      const result = await api<any>('/auth/mfa/verify', json({ challengeToken: mfa.token, code: mfaCode }))
      await finish(result, result.role === 'PlatformOwner' ? 'PlatformOwner' : result.role === 'Portal' ? 'Portal' : 'Shop')
    } catch (e) { setError(e instanceof Error ? e.message : 'Doğrulama başarısız.') } finally { setBusy(false) }
  }
  const enableMfa = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!mfa || mfa.kind !== 'setup') return
    setBusy(true); setError('')
    try {
      const result = await api<any>('/auth/mfa/enable', json({ setupToken: mfa.token, code: mfaCode }))
      setMfa({ kind: 'codes', codes: result.recoveryCodes || [], response: result })
      setMfaCode('')
    } catch (e) { setError(e instanceof Error ? e.message : 'MFA etkinleştirilemedi.') } finally { setBusy(false) }
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setError(''); setBusy(true)
    const data = Object.fromEntries(new FormData(e.currentTarget).entries()) as Record<string, string>
    try {
      const portalToken = data.inviteToken || query.get('portalInvite') || ''
      let response: any
      if (inviteKind === 'portal' && register) {
        response = await api<any>('/auth/portal-register', json({ email: data.email, password: data.password, firstName: data.firstName, lastName: data.lastName, inviteToken: portalToken }))
      } else if (inviteKind === 'portal') {
        response = await api<any>('/auth/portal-claim', json({ email: data.email, password: data.password, inviteToken: portalToken }))
      } else if (inviteKind === 'team') {
        response = await api<any>('/auth/team-register', json({ email: data.email, password: data.password, firstName: data.firstName, lastName: data.lastName, inviteToken: data.inviteToken || query.get('teamInvite') }))
      } else {
        response = await api<any>('/auth/login', json({ email: data.email, password: data.password, mode: mode === 'Portal' ? 'portal' : mode === 'Platform' ? 'platform' : 'shop', tenantSlug: data.tenantSlug }))
      }
      const role: Session['role'] = inviteKind === 'portal' || (mode === 'Portal' && !register)
        ? 'Portal'
        : mode === 'Platform' || response.role === 'PlatformOwner' ? 'PlatformOwner' : 'Shop'
      if (response.mfaRequired) {
        setMfa({ kind: 'verify', token: response.challengeToken })
        setMfaCode('')
        return
      }
      if (response.mfaSetupRequired) {
        setMfa({ kind: 'setup', token: response.setupToken, secret: response.secret, uri: response.otpauthUri })
        setMfaCode('')
        return
      }
      const personName = `${data.firstName || ''} ${data.lastName || ''}`.trim()
      await finish(response, role, { displayName: response.displayName || personName, email: response.email || data.email })
    } catch (e) { setError(e instanceof Error ? e.message : 'Giriş yapılamadı.') } finally { setBusy(false) }
  }
  if (mfa) {
    const roleFor = (response: any): Session['role'] => response.role === 'PlatformOwner' ? 'PlatformOwner' : response.role === 'Portal' ? 'Portal' : 'Shop'
    return <div className="auth-layout auth-layout-single"><div className="auth-panel"><div className="auth-form-wrap">
      <div className="welcome-icon">{mfa.kind === 'verify' ? '⌘' : mfa.kind === 'setup' ? '▣' : '✓'}</div>
      <h2>{mfa.kind === 'verify' ? 'İki adımlı doğrulama' : mfa.kind === 'setup' ? 'İki adımlı doğrulamayı kurun' : 'Kurtarma kodlarınız'}</h2>
      {mfa.kind === 'verify' && <>
        <p>Authenticator uygulamanızdaki 6 haneli kodu veya daha önce kaydettiğiniz bir kurtarma kodunu girin.</p>
        <form className="form-stack" onSubmit={verifyMfa}>
          <label>Doğrulama kodu<input value={mfaCode} onChange={e => setMfaCode(e.target.value)} autoFocus required inputMode="numeric" autoComplete="one-time-code" placeholder="000000" /></label>
          {error && <div className="form-error">{error}</div>}
          <button className="button button-primary button-wide" disabled={busy}>{busy ? 'Doğrulanıyor…' : 'Doğrula ve giriş yap'}<span>→</span></button>
        </form>
        <div className="auth-bottom"><button type="button" onClick={() => { setMfa(null); setError(''); setMfaCode('') }}>← Giriş ekranına dön</button></div>
      </>}
      {mfa.kind === 'setup' && <>
        <p>Bu hesap yönetici yetkisine sahip olduğu için iki adımlı doğrulama zorunludur. Google Authenticator, Microsoft Authenticator veya 1Password gibi bir uygulamaya aşağıdaki anahtarı ekleyin.</p>
        <div className="mfa-secret"><code>{mfa.secret}</code><CopyButton value={mfa.secret} label="Kopyala" className="button button-light button-small" /></div>
        <a className="mfa-uri" href={mfa.uri}>Authenticator uygulamasında aç</a>
        <form className="form-stack" onSubmit={enableMfa}>
          <label>Uygulamadaki 6 haneli kod<input value={mfaCode} onChange={e => setMfaCode(e.target.value)} autoFocus required inputMode="numeric" autoComplete="one-time-code" placeholder="000000" /></label>
          {error && <div className="form-error">{error}</div>}
          <button className="button button-primary button-wide" disabled={busy}>{busy ? 'Etkinleştiriliyor…' : 'MFA’yı etkinleştir'}<span>→</span></button>
        </form>
        <div className="auth-bottom"><button type="button" onClick={() => { setMfa(null); setError(''); setMfaCode('') }}>← Giriş ekranına dön</button></div>
      </>}
      {mfa.kind === 'codes' && <>
        <p>MFA etkinleştirildi. Aşağıdaki kurtarma kodlarını güvenli bir yere kaydedin. Her kod yalnızca bir kez kullanılabilir ve bu ekran kapandıktan sonra tekrar gösterilmez.</p>
        <div className="mfa-codes">{mfa.codes.map(code => <code key={code}>{code}</code>)}</div>
        <div className="mfa-actions"><CopyButton value={mfa.codes.join('\n')} label="Tümünü kopyala" /></div>
        {error && <div className="form-error">{error}</div>}
        <button type="button" className="button button-primary button-wide" onClick={() => void finish(mfa.response, roleFor(mfa.response))}>Kodları kaydettim, devam et<span>→</span></button>
      </>}
    </div></div></div>
  }
  const title = inviteKind === 'portal'
    ? (register ? 'Araç sahibi hesabınızı açın' : 'Araç sahibi girişi')
    : inviteKind === 'team' ? 'Servis ekibine katılın'
      : mode === 'Platform' ? 'Platform yöneticisi girişi'
        : mode === 'Portal' ? 'Tekrar hoş geldiniz' : 'Servis hesabınıza giriş yapın'
  const description = inviteKind === 'portal'
    ? (register ? 'Servisinizden gelen bağlantıyla araçlarınızı ve servis geçmişinizi görüntüleyin.' : 'Mevcut portal hesabınızla giriş yapın; bağlantı aracı hesabınıza ekleyecek.')
    : inviteKind === 'team' ? 'İşletme yöneticinizden gelen davetle servis ekibine katılın.'
      : mode === 'Platform' ? 'İşletmeleri ve kullanıcı hesaplarını yönetin. Bu alan yalnızca platform sahibine açıktır.'
        : mode === 'Portal' ? 'Araçlarınızı ve servis geçmişinizi görüntüleyin.' : 'Operasyonunuza kaldığınız yerden devam edin.'
  return <div className="auth-layout"><div className="auth-art"><div className="auth-art-brand"><div className="brand-mark">S</div><strong>servis<span>360</span></strong></div><div className="art-content"><div className="eyebrow"><span /> SANAYİ SERVİSLERİ İÇİN</div><h1>İşinizin her<br />adımı <em>kontrolünüzde.</em></h1><p>Servis kabulünden araç teslimine kadar tüm operasyonunuzu tek ekranda yönetin.</p><div className="art-flow"><div><span>01</span><b>Araç kabulü</b><small>Bilgiler kayıt altında</small></div><i>→</i><div><span>02</span><b>Servis süreci</b><small>Her adım görünür</small></div><i>→</i><div><span>03</span><b>Güvenle teslim</b><small>Geçmişi koruyun</small></div></div></div><div className="art-foot"><span>⌁</span> Ustanın işine, işin akışına uygun.</div></div><div className="auth-panel">{!inviteKind && mode !== 'Platform' && <div className="auth-switch"><button className={mode === 'Shop' ? 'selected' : ''} onClick={() => { setMode('Shop'); setRegister(false); setInviteKind(null) }}>Servis girişi</button><button className={mode === 'Portal' ? 'selected' : ''} onClick={() => { setMode('Portal'); setRegister(false); setInviteKind(null) }}>Araç sahibi</button></div>}<div className="auth-form-wrap"><div className="welcome-icon">{mode === 'Portal' ? '◉' : mode === 'Platform' ? '⌘' : '↗'}</div><h2>{title}</h2><p>{description}</p>
      <form onSubmit={submit} className="form-stack">
        {register && inviteKind && <div className="form-grid"><label>Ad<input name="firstName" required maxLength={80} placeholder="Örn. Ahmet" autoComplete="given-name" /></label><label>Soyad<input name="lastName" required maxLength={80} placeholder="Örn. Yılmaz" autoComplete="family-name" /></label></div>}
        {inviteKind === 'portal' && <label>Bağlantı kodu<input name="inviteToken" defaultValue={query.get('portalInvite') || ''} required placeholder="Servisinizden aldığınız kod" /></label>}
        {inviteKind === 'team' && <label>Ekip davet kodu<input name="inviteToken" defaultValue={query.get('teamInvite') || ''} required placeholder="İşletme yöneticinizden aldığınız kod" /></label>}
        <label>E-posta adresi<input name="email" required type="email" placeholder="ornek@servis.com" defaultValue={invitedEmail} readOnly={Boolean(invitedEmail)} autoComplete="email" />{invitedEmail && <small className="invite-email-note">Davet e-postası değiştirilemez.</small>}</label>
        {!inviteKind && mode === 'Shop' && <label>İşletme kısa adı<input name="tenantSlug" required placeholder="isletme-kisa-adi" /></label>}
        <label>Parola<input name="password" required type="password" minLength={register && Boolean(inviteKind) ? 12 : undefined} placeholder={register && Boolean(inviteKind) ? 'En az 12 karakter' : 'Parolanız'} autoComplete={register && Boolean(inviteKind) ? 'new-password' : 'current-password'} /></label>
        {error && <div className="form-error">{error}</div>}
        <button className="button button-primary button-wide" disabled={busy}>{busy ? 'İşleniyor…' : inviteKind === 'team' ? 'Davetle ekibe katıl' : inviteKind === 'portal' ? (register ? 'Davetle hesap oluştur' : 'Giriş yap ve aracı bağla') : 'Giriş yap'}<span>→</span></button>
      </form>
      {inviteKind === 'portal' && <div className="auth-bottom">{register ? 'Zaten portal hesabınız var mı?' : 'Henüz portal hesabınız yok mu?'} <button type="button" onClick={() => { setRegister(!register); setError('') }}>{register ? 'Giriş yapın' : 'Bağlantıyla hesap oluşturun'}</button></div>}
      {mode === 'Shop' && !inviteKind && <div className="auth-bottom">İşletme hesabınız yok mu? <span>Hesap açma yalnızca platform yöneticisi tarafından yapılır.</span> {platformLoginAvailable() && <button type="button" onClick={() => { setMode('Platform'); setError('') }}>Platform yöneticisi girişi</button>}</div>}
      {mode === 'Platform' && <div className="auth-bottom"><button type="button" onClick={() => { setMode('Shop'); setError('') }}>← Servis girişine dön</button></div>}
      {mode === 'Portal' && !inviteKind && <div className="portal-invite-note">Portal hesabı oluşturmak için servisinizden gelen davet bağlantısını açın.</div>}
    </div><div className="auth-legal">Devam ederek <u>Kullanım koşulları</u> ve <u>Gizlilik politikası</u>’nı kabul etmiş olursunuz.</div></div></div>
}

function FieldLabel({ children, required = false, optional }: { children: ReactNode; required?: boolean; optional?: string }) {
  return <span className="field-label-line">{children}{required && <span className="required-mark" aria-hidden="true">*</span>}{optional && <span className="optional">{optional}</span>}</span>
}
function PageHeading({ eyebrow, title, description, action }: { eyebrow: string; title: string; description: string; action?: ReactNode }) {
  return <div className="page-heading"><div><div className="eyebrow text-eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>{action && <div className="heading-action">{action}</div>}</div>
}
function StatCard({ label, value, delta, icon, tone = 'blue' }: { label: string; value: string | number; delta?: string; icon: string; tone?: string }) {
  return <div className="stat-card"><div className="stat-top"><span>{label}</span><div className={`stat-icon ${tone}`}>{icon}</div></div><strong>{value}</strong><div className="stat-bottom">{delta && <span className="stat-delta">{delta}</span>}<span>Bu ay</span></div></div>
}
function StatusBadge({ value, stockWaiting = false }: { value: string; stockWaiting?: boolean }) { return <span className="status-stack"><span className={`status-badge status-${value.toLowerCase()}`}><i />{statusLabels[value] || value}</span>{stockWaiting && <span className="stock-hold-badge">Stok bekliyor</span>}</span> }
function StepperInput({ name, label, step, min = 0, initial = 0 }: { name: string; label: string; step: number; min?: number; initial?: number }) {
  const [value, setValue] = useState(String(initial))
  const change = (direction: number) => setValue(current => String(Math.max(min, (Number(current) || 0) + direction * step)))
  return <span className="number-stepper"><input name={name} aria-label={label} required type="number" min={min} step="any" value={value} onChange={e => setValue(e.target.value)} /><span><button type="button" aria-label={`${label} artır`} onClick={() => change(1)}>▲</button><button type="button" aria-label={`${label} azalt`} onClick={() => change(-1)}>▼</button></span></span>
}
function Empty({ title, body }: { title: string; body: string }) { return <div className="empty"><div className="empty-icon">▤</div><b>{title}</b><p>{body}</p></div> }
async function writeClipboard(value: string) {
  try {
    await navigator.clipboard.writeText(value)
    return true
  } catch {
    try {
      const area = document.createElement('textarea')
      area.value = value
      area.style.position = 'fixed'
      area.style.opacity = '0'
      document.body.appendChild(area)
      area.select()
      const copied = document.execCommand('copy')
      area.remove()
      return copied
    } catch { return false }
  }
}
function CopyButton({ value, label, copiedLabel = 'Kopyalandı ✓', className = 'button button-light' }: { value: string; label: string; copiedLabel?: string; className?: string }) {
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
function ConfirmModal({ request, close }: { request: ConfirmRequest; close: () => void }) {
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
function LoadAlert({ message, busy, retry }: { message: string; busy: boolean; retry: () => void }) {
  if (!message && !busy) return null
  return <div className={`load-alert ${message ? 'has-error' : ''}`} role={message ? 'alert' : 'status'}>
    <span>{message || 'Veriler yükleniyor…'}</span>
    {message && <button type="button" className="button button-light button-small" disabled={busy} onClick={retry}>{busy ? 'Yenileniyor…' : 'Yeniden dene'}</button>}
  </div>
}
function VehicleListPanel({ vehicles, onHistory }: { vehicles: any[]; onHistory: (id: string) => void }) {
  return <div className="panel table-panel"><div className="panel-head"><div><h2>Araçlar <span className="count-pill">{vehicles.length}</span></h2><p>İzin verilmiş geçmişi açıp araç sahibi portal daveti oluşturun</p></div></div>{vehicles.length ? <div className="table-scroll"><table><thead><tr><th>ARAÇ</th><th>PLAKA</th><th>VIN</th><th></th></tr></thead><tbody>{vehicles.map(v => <tr key={`${v.id}:${v.customerId}`}><td><b>{v.make} {v.model} {v.modelYear}</b></td><td className="mono">{v.plate}{v.warranty?.active && <span className="warranty-badge" title={v.warranty.endsAt ? `Garanti: ${dateOnly(v.warranty.endsAt)} tarihine kadar` : 'Garanti: kilometre limiti geçerli'}>◈ Garanti</span>}</td><td>{v.vin || '—'}</td><td><button className="button button-light button-small" onClick={() => onHistory(v.id)}>İzinli servis geçmişi</button></td></tr>)}</tbody></table></div> : <Empty title="Kayıtlı araç yok" body="Bir müşteri adına araç kabul ettiğinizde burada listelenir." />}</div>
}
function SharedHistoryModal({ vehicle, close }: { vehicle: any | undefined; close: () => void }) {
  const [records, setRecords] = useState<any[]>([]); const [error, setError] = useState(''); const [loading, setLoading] = useState(true)
  const vehicleId = vehicle?.id as string | undefined
  useEffect(() => {
    let alive = true
    if (!vehicleId) { setError('Araç kaydı bulunamadı. Araç listesini yenileyip tekrar deneyin.'); setLoading(false); return () => { alive = false } }
    setLoading(true); setError('')
    void (async () => {
      try {
        const rows = await api<any[]>(`/vehicles/${vehicleId}/shared-history`)
        const withDocs = await Promise.all(rows.map(async r => {
          if (!r.documentsShared) return { ...r, documents: [] }
          try { return { ...r, documents: await api(`/vehicles/${vehicleId}/shared-history/${r.id}/documents`) } }
          catch { return { ...r, documents: [] } }
        }))
        if (alive) setRecords(withDocs)
      } catch (e) {
        if (!alive) return
        const status = (e as { status?: number }).status
        setError(status === 403 || status === 404
          ? 'Bu araç için geçerli servis geçmişi izni bulunmuyor. Araç sahibi portalından izin vermelidir.'
          : e instanceof Error ? e.message : 'Servis geçmişi yüklenemedi.')
      } finally { if (alive) setLoading(false) }
    })()
    return () => { alive = false }
  }, [vehicleId])
  return <Modal title={vehicle ? `${vehicle.plate} · paylaşılan servis geçmişi` : 'Paylaşılan servis geçmişi'} close={close} wide><div className="shared-history-modal">{loading ? <div className="empty">İzinli kayıtlar yükleniyor…</div> : error ? <div className="permission-error"><span>◈</span><div><b>{vehicle ? 'Araç geçmişi açılamadı' : 'Araç kaydı bulunamadı'}</b><p>{error}</p></div></div> : records.length ? records.map(r => <div className="shared-history-row" key={r.id}><div className="timeline-point" /><div><div className="timeline-meta"><b>{r.shop}</b><span>{date(r.servicedAt)}</span></div><p>{r.summary}</p><small>{r.mileage ? `${r.mileage.toLocaleString('tr-TR')} km` : 'Kilometre belirtilmedi'}</small>{r.documents?.map((d: any) => <a className="portal-doc-link" key={d.id} href={`/api/v1/vehicles/${vehicleId}/shared-history/${r.id}/documents/${d.id}`} target="_blank">▤ {d.fileName} · Aç</a>)}</div></div>) : <Empty title="Paylaşılan kayıt yok" body="Bu araç için servisler arası geçmiş paylaşılmamış." />}<div className="modal-actions"><button className="button button-light" onClick={close}>Kapat</button></div></div></Modal>
}
function ModalFeedback() {
  const { error, notice, clear } = useContext(FeedbackContext)
  if (!error && !notice) return null
  return <div className={`modal-feedback ${error ? 'modal-feedback-error' : 'modal-feedback-success'}`} role={error ? 'alert' : 'status'}>
    <span>{error ? '!' : '✓'}</span>
    <p>{error || notice}</p>
    <button type="button" aria-label="Bildirimi kapat" onClick={clear}>×</button>
  </div>
}
function Modal({ title, close, children, wide = false, insetFeedback = false }: { title: string; close: () => void; children: ReactNode; wide?: boolean; insetFeedback?: boolean }) {
  const { registerModal, clearError } = useContext(FeedbackContext)
  useEffect(() => {
    const unregister = registerModal()
    return () => { unregister(); clearError() }
  }, [registerModal, clearError])
  return <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) close() }}><div className={`modal ${wide ? 'modal-wide' : ''}${insetFeedback ? ' modal-inset-feedback' : ''}`} role="dialog" aria-modal="true" aria-label={title}><div className="modal-head"><div><span className="modal-eyebrow">SERVİS360</span><h3>{title}</h3></div><button className="icon-button" aria-label="Pencereyi kapat" onClick={close}>×</button></div><ModalFeedback />{children}</div></div>
}
function DetailSection({ title, subtitle, icon, badge, defaultOpen = false, children, className = '' }: { title: string; subtitle?: string; icon?: ReactNode; badge?: ReactNode; defaultOpen?: boolean; children: ReactNode; className?: string }) {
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
function FilePicker({ name, accept, multiple = false, required = false, hint }: { name: string; accept?: string; multiple?: boolean; required?: boolean; hint?: string }) {
  const [files, setFiles] = useState<File[]>([])
  const count = files.length
  const title = count === 0
    ? (multiple ? 'Dosyaları seç' : 'Dosya seç')
    : multiple ? `${count} dosya seçildi` : files[0].name
  const detail = count === 0
    ? hint || 'PDF, JPG, PNG veya WEBP · en fazla 10 MB'
    : multiple ? files.map(file => file.name).join(' · ') : `${Math.max(1, Math.round(files[0].size / 1024))} KB · yüklemeye hazır`
  return <span className={`upload-file-picker${count ? ' has-file' : ''}`}>
    <input name={name} type="file" accept={accept} multiple={multiple} required={required} onChange={e => setFiles(Array.from(e.currentTarget.files || []))} />
    <span className="upload-file-icon" aria-hidden="true">{count ? '✓' : '＋'}</span>
    <span className="upload-file-copy"><b>{title}</b><small>{detail}</small></span>
  </span>
}
function DocumentUploader({ orderId, phase, act, onUploaded }: { orderId: string; phase: 'before' | 'after'; act: Act; onUploaded: (documents: any[]) => void }) {
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const afterService = phase === 'after'
  const upload = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!file?.size || busy) return
    const form = event.currentTarget
    const data = new FormData(form)
    setBusy(true)
    try {
      const saved = await act(async () => {
        const query = new URLSearchParams({ fileName: file.name, category: String(data.get('category')), sharedWithOwner: String(data.get('sharedWithOwner') === 'on') })
        const response = await fetch(`${API}/work-orders/${orderId}/documents?${query}`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': file.type, ...csrfHeaders('POST') }, body: file })
        if (!response.ok) {
          let reason = 'Dosya yüklenemedi.'
          try { reason = (await response.json()).message || reason } catch { /* response body is optional */ }
          throw new Error(reason)
        }
        onUploaded(await api(`/work-orders/${orderId}/documents`))
        form.reset()
      }, afterService ? 'İşlem sonrası belge yüklendi.' : 'Belge güvenli depoya yüklendi.')
      if (saved) setFile(null)
    } finally { setBusy(false) }
  }
  return <form className="upload-row" onSubmit={e => void upload(e)}>
    <label className={`upload-file-picker${file ? ' has-file' : ''}`}>
      <input name="file" type="file" required accept="application/pdf,image/jpeg,image/png,image/webp" onChange={e => setFile(e.currentTarget.files?.[0] || null)} />
      <span className="upload-file-icon" aria-hidden="true">＋</span>
      <span className="upload-file-copy">
        <b>{file ? file.name : 'Dosya seç'}</b>
        <small>{file ? `${Math.max(1, Math.round(file.size / 1024))} KB · yüklemeye hazır` : 'PDF, JPG, PNG veya WEBP · en fazla 10 MB'}</small>
      </span>
    </label>
    <label className="upload-category">
      <span>Belge türü</span>
      {afterService
        ? <select name="category"><option value="AfterServicePhoto">İşlem sonrası fotoğraf</option><option value="AfterServiceReport">İşlem sonrası rapor</option><option value="AfterServiceOther">İşlem sonrası belge</option></select>
        : <select name="category"><option value="VehiclePhoto">Araç fotoğrafı</option><option value="Estimate">Teklif</option><option value="Report">Servis raporu</option><option value="Other">Diğer</option></select>}
    </label>
    <label className="upload-share"><input type="checkbox" name="sharedWithOwner" /> <span>Araç sahibi görsün</span></label>
    <button className="button button-primary upload-submit" disabled={busy || !file?.size}>{busy ? 'Yükleniyor…' : 'Yükle'}</button>
  </form>
}
function ComingSoon({ children, label = 'Yakında', className = '' }: { children: ReactNode; label?: string; className?: string }) {
  return <span className={`coming-soon ${className}`.trim()} aria-disabled="true">
    {children}
    <span className="coming-soon-ribbon" aria-hidden="true">{label}</span>
  </span>
}

function InviteSessionGate({ session, kind, onLogout, onDismiss, onClaimed }: { session: Session; kind: 'portal' | 'team'; onLogout: () => Promise<void>; onDismiss: () => void; onClaimed: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const [claimError, setClaimError] = useState('')
  const query = new URLSearchParams(window.location.search)
  const invitedEmail = query.get('email') || ''
  const token = query.get(kind === 'portal' ? 'portalInvite' : 'teamInvite') || ''
  const canClaim = kind === 'portal' && session.role === 'Portal' && Boolean(token)
  const title = kind === 'portal' ? 'Araç sahibi portal daveti' : 'Ekip üyeliği daveti'
  const description = kind === 'portal'
    ? 'Bu bağlantı araç sahibi portal hesabı oluşturmak veya mevcut hesabınıza bir aracı bağlamak için hazırlandı.'
    : 'Bu davet bağlantısı servis ekibine yeni bir çalışan hesabıyla katılmak için hazırlandı.'
  const claim = async () => {
    setBusy(true); setClaimError('')
    try { await api('/portal/claims', json({ token })); await onClaimed() }
    catch (e) { setClaimError(e instanceof Error ? e.message : 'Araç hesabınıza bağlanamadı.') }
    finally { setBusy(false) }
  }
  return <main className="startup-screen invite-gate"><section className="invite-gate-card">
    <div className="invite-gate-icon">{kind === 'portal' ? <CarFront size={24} /> : <Users size={24} />}</div>
    <span className="eyebrow text-eyebrow">SERVİS360 DAVETİ</span>
    <h1>{title}</h1>
    <p>{description} Şu anda <b>{session.displayName}</b> hesabıyla oturum açıksınız.</p>
    <div className="invite-gate-identity">
      {invitedEmail && <div className="invite-gate-row"><span>Davet e-postası</span><b>{invitedEmail}</b></div>}
      <div className="invite-gate-row"><span>Açık oturum</span><b>{session.email}</b></div>
      <div className="invite-gate-row"><span>Hesap türü</span><b>{kind === 'portal' ? 'Araç sahibi portalı' : 'Servis ekibi'}</b></div>
    </div>
    {claimError && <div className="form-error" role="alert">{claimError}</div>}
    <div className="invite-gate-actions">
      {canClaim && <button type="button" className="button button-primary" disabled={busy} onClick={() => void claim()}>{busy ? 'Bağlanıyor…' : 'Bu aracı hesabıma bağla'}</button>}
      <button type="button" className={canClaim ? 'button button-light' : 'button button-primary'} disabled={busy} onClick={async () => { setBusy(true); await onLogout() }}>{busy ? 'Çıkış yapılıyor…' : 'Çıkış yap ve davete devam et'}</button>
      <button type="button" className="button button-light" onClick={onDismiss} disabled={busy}>Uygulamaya dön</button>
    </div>
    <small className="invite-gate-note">{canClaim ? 'Bu araç zaten portal hesabınızdaysa bağlantı güvenle kapatılabilir. Bağlantı tek kullanımlıktır ve 7 gün geçerlidir.' : 'Çıkış yaptıktan sonra davet e-postanız ve davet koduyla hesabınızı oluşturabilirsiniz. Bu işlem mevcut oturumunuzu kapatır.'}</small>
  </section></main>
}

function TeamRoleSelect({ member, act }: { member: any; act: Act }) {
  const valid = Boolean(member?.userId) && ['Manager', 'Advisor', 'Technician', 'Accountant'].includes(member?.role)
  const [role, setRole] = useState(valid ? member.role : '')
  const [busy, setBusy] = useState(false)
  useEffect(() => setRole(valid ? member.role : ''), [member?.role, valid])
  const change = async (next: string) => {
    if (busy || next === role) return
    const previous = role
    setRole(next); setBusy(true)
    const saved = await act(() => api(`/team/${member.userId}/role`, { method: 'PATCH', body: JSON.stringify({ role: next }) }), 'Rol güncellendi. Değişiklik üyenin sonraki girişinde etkin olur.')
    if (!saved) setRole(previous)
    setBusy(false)
  }
  if (!valid) return <span className="role-chip">{roleLabels[member?.role] || member?.role || '—'}</span>
  return <select className="role-select" value={role} disabled={busy} aria-label={`${member.displayName} erişim yetkisi`} title="Rol değişikliği üyenin sonraki girişinde etkin olur" onChange={e => void change(e.target.value)}>
    {Object.entries(roleLabels).filter(([key]) => key !== 'Owner').map(([key, label]) => <option key={key} value={key}>{label}</option>)}
  </select>
}

type TemplateLineDraft = { type: 'Labor' | 'Part'; description: string; quantity: string; unitPrice: string; partId: string }
const emptyTemplateLine = (): TemplateLineDraft => ({ type: 'Labor', description: '', quantity: '1', unitPrice: '0', partId: '' })

function TemplateManagerModal({ close, act, canUseInventory, canManage, parts }: { close: () => void; act: Act; canUseInventory: boolean; canManage: boolean; parts: any[] }) {
  const [templates, setTemplates] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [lines, setLines] = useState<TemplateLineDraft[]>([emptyTemplateLine()])
  const [busy, setBusy] = useState(false)
  const [pendingDelete, setPendingDelete] = useState('')
  const load = useCallback(async () => {
    setLoading(true); setLoadError('')
    try { setTemplates(await api('/work-order-templates')) }
    catch (e) { setLoadError(e instanceof Error ? e.message : 'Şablonlar yüklenemedi.') }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])
  const updateLine = (index: number, patch: Partial<TemplateLineDraft>) => setLines(rows => rows.map((row, i) => i === index ? { ...row, ...patch } : row))
  const pickPart = (index: number, partId: string) => {
    const part = parts.find((item: any) => item.id === partId)
    updateLine(index, { partId, ...(part ? { description: partDisplayName(part), unitPrice: String(part.salePrice ?? 0) } : {}) })
  }
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    const payload = {
      name: name.trim(),
      description: description.trim() || null,
      lines: lines.map(line => ({ type: line.type, description: line.description.trim(), quantity: Number(line.quantity) || 0, unitPrice: Number(line.unitPrice) || 0, partId: line.type === 'Part' && canUseInventory ? line.partId || null : null }))
    }
    setBusy(true)
    const saved = await act(() => api('/work-order-templates', json(payload)), 'Bakım şablonu oluşturuldu.')
    if (saved) { setName(''); setDescription(''); setLines([emptyTemplateLine()]); await load() }
    setBusy(false)
  }
  const remove = async (template: any) => {
    if (await act(() => api(`/work-order-templates/${template.id}`, { method: 'DELETE' }), 'Şablon silindi.')) { setPendingDelete(''); await load() }
  }
  return <Modal title="Bakım şablonları" close={close} wide>
    <div className="template-manager">
      <div className="template-list-head"><div><b>Sık kullanılan iş paketleri</b><small>İş emrinde tek seçimle işçilik ve parça kalemlerini ekleyin.</small></div><span className="count-pill">{templates.length}</span></div>
      {loading ? <div className="empty">Şablonlar yükleniyor…</div>
        : loadError ? <div className="permission-error"><span>◈</span><div><b>Şablonlar açılamadı</b><p>{loadError}</p></div></div>
        : templates.length ? <div className="template-list">{templates.map(template => <div className="template-card" key={template.id}>
          <div className="template-card-top"><div><b>{template.name}</b><small>{template.description || `${template.lines.length} kalem`}</small></div><strong>{money(template.lines.reduce((sum: number, line: any) => sum + line.quantity * line.unitPrice, 0))}</strong></div>
          <div className="template-chip-row">{template.lines.map((line: any) => <span className={`template-chip ${line.type === 'Part' ? 'part' : 'labor'}`} key={line.id}>{line.type === 'Part' ? 'Parça' : 'İşçilik'} · {line.description} × {line.quantity}</span>)}</div>
          {canManage && <div className="template-card-actions">{pendingDelete === template.id
            ? <><small>Bu şablon silinsin mi?</small><button type="button" className="button button-danger-small" onClick={() => void remove(template)}>Evet, sil</button><button type="button" className="button button-light button-small" onClick={() => setPendingDelete('')}>Vazgeç</button></>
            : <button type="button" className="button button-light button-small" onClick={() => setPendingDelete(template.id)}>Sil</button>}</div>}
        </div>)}</div>
        : <div className="maintenance-empty"><span>◷</span><div><b>Henüz şablon yok</b><small>Aşağıdaki formdan ilk bakım paketinizi oluşturun.</small></div></div>}
      {canManage ? <form className="template-form" onSubmit={e => void submit(e)}>
        <div className="template-form-head"><b>Yeni şablon</b><small>Örn. “Yağ bakımı” veya “Ön fren balata değişimi”</small></div>
        <div className="template-meta-grid">
          <label><FieldLabel required>Şablon adı</FieldLabel><input value={name} onChange={e => setName(e.target.value)} maxLength={120} required placeholder="Yağ bakımı" /></label>
          <label><FieldLabel optional="İsteğe bağlı">Açıklama</FieldLabel><input value={description} onChange={e => setDescription(e.target.value)} maxLength={500} placeholder="Motor yağı, yağ filtresi ve işçilik" /></label>
        </div>
        <div className="template-lines">{lines.map((line, index) => <div className="template-line-editor" key={index}>
          <div className="template-line-head">
            <span className="template-line-no">{index + 1}</span>
            <select className="template-line-type" value={line.type} onChange={e => updateLine(index, { type: e.target.value as 'Labor' | 'Part', partId: '' })} aria-label={`${index + 1}. kalem türü`}><option value="Labor">İşçilik</option><option value="Part">Parça</option></select>
            {line.type === 'Part' && canUseInventory && <select className="template-line-part" value={line.partId} onChange={e => pickPart(index, e.target.value)} aria-label={`${index + 1}. parça`}><option value="">Stok kartı seçin</option>{parts.map((part: any) => <option key={part.id} value={part.id}>{partOptionLabel(part)}</option>)}</select>}
            <button type="button" className="line-action line-action-danger" aria-label={`${index + 1}. kalemi kaldır`} disabled={lines.length === 1} onClick={() => setLines(rows => rows.filter((_, i) => i !== index))}>✕</button>
          </div>
          <div className="template-line-fields">
            <label className="template-line-desc">Açıklama<input value={line.description} onChange={e => updateLine(index, { description: e.target.value })} placeholder={line.type === 'Part' ? 'Parça açıklaması' : 'İşçilik açıklaması'} aria-label={`${index + 1}. açıklama`} /></label>
            <label>Miktar<input type="number" min="0.001" step="any" value={line.quantity} onChange={e => updateLine(index, { quantity: e.target.value })} aria-label={`${index + 1}. miktar`} /></label>
            <label>Birim fiyat (₺)<input type="number" min="0" step="0.01" value={line.unitPrice} onChange={e => updateLine(index, { unitPrice: e.target.value })} aria-label={`${index + 1}. birim fiyat`} /></label>
          </div>
        </div>)}</div>
        <div className="template-form-actions"><button type="button" className="button button-light" onClick={() => setLines(rows => [...rows, emptyTemplateLine()])} disabled={lines.length >= 50}>＋ Kalem ekle</button><button className="button button-primary" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Şablonu kaydet'}</button></div>
      </form> : <div className="inline-note"><span>i</span> Şablon oluşturma ve silme yalnızca işletme sahibi ve yönetici tarafından yapılabilir.</div>}
    </div>
  </Modal>
}

function SupplierManagerModal({ close, act, onChanged }: { close: () => void; act: Act; onChanged?: () => void }) {
  const [suppliers, setSuppliers] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [editing, setEditing] = useState<any>(null)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [pendingDelete, setPendingDelete] = useState('')
  const load = useCallback(async () => {
    setLoading(true); setLoadError('')
    try { setSuppliers(await api('/inventory/suppliers')) }
    catch (e) { setLoadError(e instanceof Error ? e.message : 'Tedarikçiler yüklenemedi.') }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])
  const startEdit = (supplier: any | null) => {
    setEditing(supplier)
    setName(supplier?.name || ''); setPhone(supplier?.phone || ''); setEmail(supplier?.email || ''); setNotes(supplier?.notes || '')
  }
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    const payload = { name: name.trim(), phone: phone.trim() || null, email: email.trim() || null, notes: notes.trim() || null }
    const saved = await act(() => editing
      ? api(`/inventory/suppliers/${editing.id}`, { method: 'PUT', body: JSON.stringify(payload) })
      : api('/inventory/suppliers', json(payload)), editing ? 'Tedarikçi güncellendi.' : 'Tedarikçi eklendi.')
    if (saved) { startEdit(null); await load(); onChanged?.() }
    setBusy(false)
  }
  const remove = async (supplier: any) => {
    if (await act(() => api(`/inventory/suppliers/${supplier.id}`, { method: 'DELETE' }), 'Tedarikçi silindi.')) { setPendingDelete(''); await load(); onChanged?.() }
  }
  return <Modal title="Tedarikçiler" close={close} wide>
    <div className="modal-form supplier-manager">
      {loading ? <div className="empty">Tedarikçiler yükleniyor…</div>
        : loadError ? <div className="form-error" role="alert">{loadError}</div>
        : suppliers.length ? <div className="supplier-list">{suppliers.map(supplier => <div className="supplier-row" key={supplier.id}>
          <div className="supplier-copy"><b>{supplier.name}</b><small>{[supplier.phone, supplier.email].filter(Boolean).join(' · ') || 'İletişim bilgisi yok'}{supplier.partCount ? ` · ${supplier.partCount} parça` : ''}</small>{supplier.notes && <p>{supplier.notes}</p>}</div>
          <div className="supplier-actions">
            <button type="button" className="button button-light button-small" onClick={() => startEdit(supplier)}>Düzenle</button>
            {pendingDelete === supplier.id
              ? <><button type="button" className="button button-danger-small" onClick={() => void remove(supplier)}>Evet, sil</button><button type="button" className="button button-light button-small" onClick={() => setPendingDelete('')}>Vazgeç</button></>
              : <button type="button" className="button button-light button-small" onClick={() => setPendingDelete(supplier.id)}>Sil</button>}
          </div>
        </div>)}</div> : <div className="maintenance-empty"><span>◷</span><div><b>Henüz tedarikçi yok</b><small>Aşağıdaki formdan ekleyin; parça kartlarında seçebilirsiniz.</small></div></div>}
      <form className="supplier-form" onSubmit={e => void submit(e)}>
        <div className="template-form-head"><b>{editing ? 'Tedarikçiyi düzenle' : 'Yeni tedarikçi'}</b><small>Parça kartlarında tercih edilen tedarikçi olarak seçilir.</small></div>
        <div className="form-grid">
          <label className="span-two">Tedarikçi adı<input value={name} onChange={e => setName(e.target.value)} maxLength={160} required placeholder="Örn. ABC Yedek Parça" /></label>
          <label>Telefon<input value={phone} onChange={e => setPhone(e.target.value)} maxLength={32} placeholder="0212 000 00 00" /></label>
          <label>E-posta<input value={email} onChange={e => setEmail(e.target.value)} maxLength={160} type="email" placeholder="siparis@tedarikci.com" /></label>
          <label className="span-two">Not<input value={notes} onChange={e => setNotes(e.target.value)} maxLength={500} placeholder="Sipariş günü, yetkili kişi…" /></label>
        </div>
        <div className="template-form-actions">
          {editing && <button type="button" className="button button-light" onClick={() => startEdit(null)}>Yeni kayda geç</button>}
          <button className="button button-primary" disabled={busy}>{busy ? 'Kaydediliyor…' : editing ? 'Değişiklikleri kaydet' : 'Tedarikçi ekle'}</button>
        </div>
      </form>
    </div>
  </Modal>
}

function ShopPage({ view, refreshKey, act, session, onSession }: { view: string; refreshKey: number; act: Act; session: Session; onSession: (session: Session) => void }) {
  const [dashboard, setDashboard] = useState<any>(null)
  const [orders, setOrders] = useState<any[]>([])
  const [customers, setCustomers] = useState<any[]>([])
  const [vehicles, setVehicles] = useState<any[]>([])
  const [parts, setParts] = useState<any[]>([])
  const [suppliers, setSuppliers] = useState<any[]>([])
  const [purchaseSuggestions, setPurchaseSuggestions] = useState<any>(null)
  const [appointments, setAppointments] = useState<any[]>([])
  const [appointmentView, setAppointmentView] = useState<'agenda' | 'week'>('agenda')
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()))
  const [followUps, setFollowUps] = useState<any[]>([])
  const [quickPlate, setQuickPlate] = useState('')
  const [quickBusy, setQuickBusy] = useState(false)
  const [cash, setCash] = useState<any[]>([])
  const [dayClose, setDayClose] = useState<any>(null)
  const [dayClosings, setDayClosings] = useState<any[]>([])
  const [report, setReport] = useState<any>(null)
  const [reportFrom, setReportFrom] = useState(() => { const now = new Date(); return localDateInput(new Date(now.getFullYear(), now.getMonth(), 1)) })
  const [reportTo, setReportTo] = useState(() => localDateInput())
  const [exportBusy, setExportBusy] = useState(false)
  const [closingDate, setClosingDate] = useState(() => localDateInput())
  const [countedCash, setCountedCash] = useState('')
  const [closingNote, setClosingNote] = useState('')
  const [billing, setBilling] = useState<any>(null)
  const [team, setTeam] = useState<any[]>([])
  const [technicians, setTechnicians] = useState<any[]>([])
  const [teamInvite, setTeamInvite] = useState<any>(null)
  const [greeting, setGreeting] = useState(() => greetingForNow())
  const [modal, setModal] = useState('')
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null)
  const [selectedOrder, setSelectedOrder] = useState<any>(null)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [loadError, setLoadError] = useState('')
  const [loadingData, setLoadingData] = useState(false)
  const [listLimits, setListLimits] = useState({ orders: 100, customers: 100, vehicles: 100, parts: 100 })
  const loadMore = (key: keyof typeof listLimits) => setListLimits(current => ({ ...current, [key]: current[key] + 100 }))
  const intakeUploads = useRef(new Map<string, { orderId: string; uploadedFiles: Set<string> }>())
  const canFinance = ['Owner', 'Manager', 'Accountant'].includes(session.membershipRole || '')
  const canManagePrivacy = ['Owner', 'Manager'].includes(session.membershipRole || '')
  const canChangePlan = ['Owner', 'Manager'].includes(session.membershipRole || '')
  const canUseFinance = canFinance && planAllows(session, 'finance')
  const canUseInventory = planAllows(session, 'inventory')
  const canUseTeam = planAllows(session, 'team')
  const canUseAppointments = planAllows(session, 'appointments')
  const canUsePortal = planAllows(session, 'portal')

  const load = useCallback(async () => {
    setLoadingData(true)
    setLoadError('')
    try {
      const failures: string[] = []
      const record = <T,>(result: PromiseSettledResult<T>, label: string, set: (value: T) => void) => {
        if (result.status === 'fulfilled') set(result.value)
        else failures.push(label)
      }
      if (view === 'overview') {
        const requests: Promise<any>[] = [api('/dashboard'), api(`/work-orders?take=${listLimits.orders}`), api(`/customers?take=${listLimits.customers}`), api(`/vehicles?take=${listLimits.vehicles}`)]
        if (canUseInventory) requests.push(api(`${canFinance ? '/inventory' : '/inventory/catalog'}?take=${listLimits.parts}`))
        if (canUseTeam) requests.push(api('/team/technicians'))
        requests.push(api('/maintenance/follow-ups'))
        const results = await Promise.allSettled(requests)
        record(results[0], 'Ana sayfa özeti yüklenemedi.', setDashboard); record(results[1], 'İş emirleri yüklenemedi.', setOrders)
        record(results[2], 'Müşteriler yüklenemedi.', setCustomers); record(results[3], 'Araçlar yüklenemedi.', setVehicles)
        let index = 4
        if (canUseInventory) record(results[index++], 'Parça listesi yüklenemedi.', setParts); else setParts([])
        if (canUseTeam) record(results[index++], 'Usta listesi yüklenemedi; diğer kayıtlar kullanılabilir.', setTechnicians); else setTechnicians([])
        record(results[index], 'Bakım hatırlatmaları yüklenemedi.', setFollowUps)
      }
      if (view === 'orders') {
        const orderQuery = new URLSearchParams({ take: String(listLimits.orders) })
        if (search) orderQuery.set('q', search)
        if (statusFilter) orderQuery.set('status', statusFilter)
        const requests: Promise<any>[] = [api(`/work-orders?${orderQuery}`), api(`/customers?take=${listLimits.customers}`), api(`/vehicles?take=${listLimits.vehicles}`)]
        if (canUseInventory) requests.push(api(`${canFinance ? '/inventory' : '/inventory/catalog'}?take=${listLimits.parts}`))
        if (canUseTeam) requests.push(api('/team/technicians'))
        const results = await Promise.allSettled(requests)
        record(results[0], 'İş emirleri yüklenemedi.', setOrders); record(results[1], 'Müşteriler yüklenemedi.', setCustomers)
        record(results[2], 'Araçlar yüklenemedi.', setVehicles)
        let index = 3
        if (canUseInventory) record(results[index++], 'Parça listesi yüklenemedi.', setParts); else setParts([])
        if (canUseTeam) record(results[index], 'Usta listesi yüklenemedi; müşteri ve araç kayıtları kullanılabilir.', setTechnicians); else setTechnicians([])
      }
      if (view === 'customers') {
        const customerQuery = new URLSearchParams({ take: String(listLimits.customers) })
        const vehicleQuery = new URLSearchParams({ take: String(listLimits.vehicles) })
        if (search) { customerQuery.set('q', search); vehicleQuery.set('q', search) }
        const results = await Promise.allSettled([api(`/customers?${customerQuery}`), api(`/vehicles?${vehicleQuery}`)])
        record(results[0], 'Müşteri listesi yüklenemedi.', setCustomers); record(results[1], 'Araç listesi yüklenemedi.', setVehicles)
      }
      if (view === 'inventory') {
        const inventoryQuery = new URLSearchParams({ take: String(listLimits.parts) })
        if (search) inventoryQuery.set('q', search)
        const results = await Promise.allSettled([api(`/inventory?${inventoryQuery}`), api('/inventory/suppliers'), api('/inventory/purchase-suggestions')])
        record(results[0], 'Stok listesi yüklenemedi.', setParts)
        record(results[1], 'Tedarikçi listesi yüklenemedi.', setSuppliers)
        record(results[2], 'Satın alma önerileri yüklenemedi.', setPurchaseSuggestions)
      }
      if (view === 'appointments') {
        const results = await Promise.allSettled([api('/appointments'), api(`/customers?take=${listLimits.customers}`), api(`/vehicles?take=${listLimits.vehicles}`)])
        record(results[0], 'Randevular yüklenemedi.', setAppointments); record(results[1], 'Müşteriler yüklenemedi.', setCustomers); record(results[2], 'Araçlar yüklenemedi.', setVehicles)
      }
      if (view === 'finance') {
        const results = await Promise.allSettled([api('/cash-entries'), api(`/cash-entries/day-close?date=${closingDate}`), api('/cash-entries/day-closings?take=8')])
        record(results[0], 'Gelir ve gider kayıtları yüklenemedi.', setCash)
        record(results[1], 'Gün sonu özeti yüklenemedi.', setDayClose)
        record(results[2], 'Kapanış geçmişi yüklenemedi.', setDayClosings)
      }
      if (view === 'billing') record(await Promise.allSettled([api('/billing')]).then(x => x[0]), 'Abonelik bilgisi yüklenemedi.', setBilling)
      if (view === 'team') record(await Promise.allSettled([api('/team')]).then(x => x[0]), 'Ekip bilgileri yüklenemedi.', setTeam)
      if (view === 'reports') record(await Promise.allSettled([api(`/reports/summary?from=${reportFrom}&to=${reportTo}`)]).then(x => x[0]), 'Rapor verileri yüklenemedi.', setReport)
      setLoadError(failures.join(' '))
    } finally { setLoadingData(false) }
  }, [view, search, statusFilter, listLimits, canFinance, canUseInventory, canUseTeam, closingDate, reportFrom, reportTo])
  useEffect(() => { void load() }, [load, refreshKey])
  useEffect(() => {
    const tick = () => setGreeting(greetingForNow())
    const timer = window.setInterval(tick, 60000)
    return () => window.clearInterval(timer)
  }, [])

  const changeReportFrom = (value: string) => { setReportFrom(value); if (value > reportTo) setReportTo(value) }
  const changeReportTo = (value: string) => { setReportTo(value); if (value < reportFrom) setReportFrom(value) }
  const applyReportPreset = (from: string, to: string) => { setReportFrom(from); setReportTo(to) }
  const exportReport = async () => {
    setExportBusy(true)
    try {
      await act(async () => {
        const response = await fetch(`${API}/reports/export?from=${reportFrom}&to=${reportTo}`, { credentials: 'include', cache: 'no-store' })
        if (!response.ok) throw new Error('Rapor dosyası indirilemedi; oturumunuzu yenileyip tekrar deneyin.')
        const blob = await response.blob()
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = `raporlar-${reportFrom}_${reportTo}.csv`
        document.body.appendChild(link)
        link.click()
        link.remove()
        URL.revokeObjectURL(url)
      }, 'Rapor indirildi (Excel uyumlu CSV).')
    } finally { setExportBusy(false) }
  }

  const createOrder = async (e: FormEvent<HTMLFormElement>, idempotencyKey: string) => {    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const isNewCustomer = f.get('customerMode') === 'new'
    const isNewVehicle = f.get('vehicleMode') === 'new'
    let customerId = String(f.get('customerId') || '')
    let vehicleId = String(f.get('vehicleId') || '')
    if (!isNewCustomer && isNewVehicle) {
      if (!customers.some(c => c.id === customerId)) throw new Error('Kayıtlı müşteri seçin veya yeni müşteri bilgilerini girin.')
    }
    if (!isNewVehicle) {
      const selected = vehicles.find(v => v.id === vehicleId)
      if (!selected) throw new Error('Kayıtlı araç seçilmelidir.')
      customerId = selected.customerId
    }
    const request = {
      customerId: isNewCustomer ? null : customerId,
      vehicleId: isNewVehicle ? null : vehicleId,
      newCustomer: isNewCustomer ? { firstName: f.get('customerFirstName'), lastName: f.get('customerLastName'), companyName: null, phone: f.get('phone'), email: f.get('email'), notes: '' } : null,
      newVehicle: isNewVehicle ? { plate: f.get('plate'), vin: f.get('vin') || null, make: f.get('make'), model: f.get('model'), modelYear: f.get('modelYear') ? Number(f.get('modelYear')) : null } : null,
      assignedUserId: f.get('assignedUserId') || null,
      mileage: f.get('mileage') ? Number(f.get('mileage')) : null,
      mileageOverrideReason: f.get('mileageOverrideReason') || null,
      customerComplaint: f.get('complaint'), damageNotes: f.get('damage'), internalNotes: f.get('internalNotes'),
      lines: [{ type: f.get('lineType'), description: f.get('lineDescription'), quantity: Number(f.get('quantity') || 1), unitPrice: Number(f.get('unitPrice') || 0), partId: f.get('lineType') === 'Part' ? f.get('partId') || null : null }]
    }
    const created = await api<any>('/work-orders', { ...json(request), headers: { 'Idempotency-Key': idempotencyKey } })
    let uploadState = intakeUploads.current.get(idempotencyKey)
    if (!uploadState || uploadState.orderId !== created.id) {
      uploadState = { orderId: created.id, uploadedFiles: new Set<string>() }
      intakeUploads.current.set(idempotencyKey, uploadState)
    }
    const photos = f.getAll('intakePhotos').filter((x): x is File => x instanceof File && x.size > 0)
    for (const file of photos) {
      const fileKey = `${file.name}:${file.size}:${file.lastModified}`
      if (uploadState.uploadedFiles.has(fileKey)) continue
      const query = new URLSearchParams({ fileName: file.name, category: 'VehiclePhoto', sharedWithOwner: 'false' })
      const response = await fetch(`${API}/work-orders/${created.id}/documents?${query}`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': file.type, ...csrfHeaders('POST') }, body: file })
      if (!response.ok) throw new Error(`İş emri açıldı ancak ${file.name} fotoğrafı yüklenemedi.`)
      uploadState.uploadedFiles.add(fileKey)
    }
    intakeUploads.current.delete(idempotencyKey)
    setModal('')
  }
  const openOrder = async (id: string) => { try { const [detail, documents] = await Promise.all([api(`/work-orders/${id}`), api(`/work-orders/${id}/documents`)]); setSelectedOrder({ ...detail, documents }); setModal('order') } catch (e) { await act(async () => { throw e }) } }
  const searchGlobal = useCallback((query: string) => api(`/search?q=${encodeURIComponent(query)}`), [])
  const globalSearch = <GlobalSearch
    navItems={navForSession(session).map(item => ({ key: item.key, label: item.label }))}
    onNavigate={(key, term) => { setSearch(term || ''); window.location.hash = key }}
    onOpenOrder={id => void openOrder(id)}
    onSearch={searchGlobal}
  />
  const applyOrderUpdate = (detail: any) => {
    setSelectedOrder((current: any) => current ? { ...current, ...detail, documents: current.documents || [] } : current)
    setOrders((current: any[]) => current.map(order => order.id === detail.id
      ? { ...order, status: detail.status, total: (detail.lines || []).reduce((sum: number, line: any) => sum + line.quantity * line.unitPrice, 0), assignedUserId: detail.assignedUserId, mileage: detail.mileage }
      : order))
  }
  const quickIntakeByPlate = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const plate = quickPlate.trim()
    if (!plate || quickBusy) return
    setQuickBusy(true)
    try {
      let created: any = null
      const saved = await act(async () => { created = await api('/work-orders/quick-intake', json({ plate, createClaimLink: false })) }, `${plate.toLocaleUpperCase('tr-TR')} için iş emri açıldı.`)
      if (saved) {
        setQuickPlate('')
        await load()
        if (created?.id) void openOrder(created.id)
      }
    } finally { setQuickBusy(false) }
  }
  const changeStatus = async (status: string, note?: string, paymentMethod?: string, warrantyMonths?: number | null, warrantyKmLimit?: number | null) => {
    if (!selectedOrder) return
    const success = status === 'Delivered' ? 'Araç teslim edildi; iş tutarı gelir kayıtlarına işlendi.' : status === 'AwaitingApproval' ? 'Teklif müşteri onayına gönderildi.' : 'İş emri durumu güncellendi.'
    const changed = await act(() => api(`/work-orders/${selectedOrder.id}/status`, json({ status, note, paymentMethod, warrantyMonths, warrantyKmLimit })), success)
    if (!changed) return
    const [detail, documents] = await Promise.all([api(`/work-orders/${selectedOrder.id}`), api(`/work-orders/${selectedOrder.id}/documents`)])
    setSelectedOrder({ ...detail, documents })
    void load()
  }
  const handleAppointment = async (appointment: any) => {
    if (appointment.workOrderId) { await openOrder(appointment.workOrderId); return }
    await act(async () => {
      const created = await api<any>(`/appointments/${appointment.id}/convert-to-work-order`, { method: 'POST' })
      await load()
      if (created?.id) await openOrder(created.id)
    }, 'Randevu iş emrine dönüştürüldü.')
  }
  const closeDay = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const saved = await act(() => api('/cash-entries/day-close', json({ date: closingDate, countedCash: Number(countedCash), note: closingNote.trim() || null })), 'Gün sonu kapanışı kaydedildi.')
    if (saved) { setCountedCash(''); setClosingNote(''); await load() }
  }
  const reopenDay = async (closing: any) => {
    if (await act(() => api(`/cash-entries/day-close/${closing.id}`, { method: 'DELETE' }), 'Gün sonu kapanışı yeniden açıldı.')) await load()
  }
  const printDayReport = async () => {
    if (!dayClose) return
    await act(async () => {
      const profile = await api<any>('/account/profile')
      printCashDayReport({
        report: dayClose,
        business: {
          name: profile.businessName, phone: profile.businessPhone, city: profile.businessCity,
          district: profile.businessDistrict, address: profile.businessAddress, postalCode: profile.businessPostalCode
        }
      })
    })
  }
  const visibleOrders = statusFilter ? orders.filter(order => order.status === statusFilter) : orders
  const now = Date.now()
  const isUpcomingAppointment = (appointment: any) => new Date(appointment.startsAt).getTime() >= now && appointment.status !== 'Cancelled' && appointment.status !== 'NoShow'
  const upcomingAppointments = appointments.filter(isUpcomingAppointment).sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime())
  const pastAppointments = appointments.filter(appointment => !isUpcomingAppointment(appointment)).sort((a, b) => new Date(b.startsAt).getTime() - new Date(a.startsAt).getTime())
  const todayAppointmentCount = upcomingAppointments.filter(appointment => new Date(appointment.startsAt).toDateString() === new Date().toDateString()).length
  const weekLimit = new Date(); weekLimit.setDate(weekLimit.getDate() + 7)
  const weekAppointmentCount = upcomingAppointments.filter(appointment => new Date(appointment.startsAt) < weekLimit).length
  const nextAppointment = upcomingAppointments[0]
  const purchaseItems: any[] = purchaseSuggestions?.items || []
  const purchaseOrderText = purchaseItems.map(item => `${item.supplierName || 'Tedarikçi atanmadı'}: ${item.name}${item.size ? ` (${item.size})` : ''} · ${item.suggestedQuantity} ${item.unit || 'adet'}`).join('\n')
  const purchaseGroups = purchaseItems.reduce((groups: any[], item) => {
    const key = item.supplierId || 'none'
    let group = groups.find(x => x.key === key)
    if (!group) { group = { key, label: item.supplierName || 'Tedarikçi atanmadı', items: [], total: 0 }; groups.push(group) }
    group.items.push(item)
    group.total += item.estimatedCost
    return groups
  }, [])
  const reportToday = new Date()
  const reportPresets = [
    { key: 'month', label: 'Bu ay', from: localDateInput(new Date(reportToday.getFullYear(), reportToday.getMonth(), 1)), to: localDateInput(reportToday) },
    { key: 'prev', label: 'Geçen ay', from: localDateInput(new Date(reportToday.getFullYear(), reportToday.getMonth() - 1, 1)), to: localDateInput(new Date(reportToday.getFullYear(), reportToday.getMonth(), 0)) },
    { key: 'quarter', label: 'Son 3 ay', from: localDateInput(new Date(reportToday.getFullYear(), reportToday.getMonth() - 2, 1)), to: localDateInput(reportToday) },
    { key: 'year', label: 'Bu yıl', from: localDateInput(new Date(reportToday.getFullYear(), 0, 1)), to: localDateInput(reportToday) },
  ]
  const reportActivePreset = reportPresets.find(preset => preset.from === reportFrom && preset.to === reportTo)?.key
  const reportMonths: any[] = report?.monthly || []
  const reportMax = Math.max(1, ...reportMonths.map((month: any) => Math.max(Number(month.income) || 0, Number(month.expense) || 0)))
  const reportTotals = report?.totals
  const orderDetailModal = modal === 'order' && selectedOrder
    ? <OrderDetailModal order={selectedOrder} close={() => setModal('')} changeStatus={changeStatus} act={act} session={session} parts={parts} technicians={technicians} onPartUsed={(partId, quantity) => setParts(old => old.map(part => part.id === partId ? { ...part, quantityOnHand: Math.max(0, Number(part.quantityOnHand) - quantity) } : part))} onOrderUpdated={applyOrderUpdate} onStockRefresh={() => { if (canUseInventory) void api(canFinance ? '/inventory' : '/inventory/catalog').then(setParts).catch(() => undefined) }} />
    : null

  if (view === 'overview') return <>{globalSearch}
    <PageHeading eyebrow={new Intl.DateTimeFormat('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date()).toLocaleUpperCase('tr-TR')} title={greeting} description="Servisinizde bugün olup bitenlere hızlıca göz atın." action={<button className="button button-primary" onClick={() => setModal('new-order')}><b>＋</b> Yeni iş emri</button>} />
    <LoadAlert message={loadError} busy={loadingData} retry={() => void load()} />
    <div className="stats-grid"><StatCard label="Açık iş emri" value={dashboard?.openOrders ?? '—'} delta="Servisteki araçlar" icon="▤" tone="blue" /><StatCard label="Onay bekliyor" value={dashboard?.awaitingApproval ?? '—'} delta="Müşteri yanıtı gerekli" icon="◷" tone="amber" /><StatCard label="Bugün tamamlanan" value={dashboard?.completedToday ?? '—'} delta="Teslime hazır" icon="✓" tone="green" />{canUseFinance ? <StatCard label="Bu ay tahsilat" value={dashboard?.monthIncome == null ? '—' : money(dashboard.monthIncome)} delta="Kayıtlı gelir" icon="₺" tone="purple" /> : <StatCard label="Kayıtlı müşteri" value={customers.length} delta="Müşteri ve araç kartları" icon="♙" tone="purple" />}</div>
    <div className="dashboard-grid"><div className="panel orders-panel"><div className="panel-head"><div><h2>Son iş emirleri</h2><p>Servis akışındaki güncel işler</p></div><button className="text-button" onClick={() => window.location.hash = '#orders'}>Tümünü gör <span>→</span></button></div><OrderTable orders={orders.slice(0, 6)} onOpen={id => void openOrder(id)} compact /><div className="panel-foot"><span>{orders.length} kayıt gösteriliyor</span><button className="text-button" onClick={() => setModal('new-order')}>＋ İş emri oluştur</button></div></div>
      {canUseAppointments ? <div className="panel side-panel"><div className="panel-head"><div><h2>Yaklaşan randevular</h2><p>Bugün ve sıradaki servisler</p></div><button className="text-button" onClick={() => window.location.hash = '#appointments'}>Tümünü gör</button></div>{dashboard?.nextAppointments?.length ? <div className="appointment-mini-list">{dashboard.nextAppointments.map((a: any) => { const startsAt = new Date(a.startsAt); return <div className="appointment-mini" key={a.id}><div className="date-chip"><b>{startsAt.getDate()}</b><small>{new Intl.DateTimeFormat('tr-TR', { month: 'short' }).format(startsAt)}</small></div><div><b>{a.name}</b><small>{new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' }).format(startsAt)}{a.plate ? ` · ${a.plate}` : ''} · {a.reason}</small></div><span className="mini-arrow">›</span></div> })}</div> : <div className="appointment-side-empty"><span><CalendarDays size={18} /></span><b>Yaklaşan randevu yok</b><small>İlk randevuyu oluşturarak servis takvimini başlatın.</small><button type="button" className="text-button" onClick={() => setModal('new-appointment')}>＋ Randevu oluştur</button></div>}<button className="button button-light button-wide" onClick={() => window.location.hash = '#appointments'}>Randevu takvimine git <span>→</span></button></div>
        : <div className="panel side-panel appointment-upsell">
          <div className="appointment-upsell-top"><span className="appointment-upsell-icon"><CalendarDays size={19} /></span><span className="appointment-plan-tag">PROFESYONEL</span></div>
          <h2>Randevu yönetimi</h2>
          <p>Takviminizi açın, müsait saatleri paylaşın; araç sahibi talepleri otomatik onaylansın.</p>
          <div className="appointment-preview"><span className="appointment-preview-date"><b>18</b><small>Ara</small></span><div className="appointment-preview-lines"><span /><span /><span /></div><span className="appointment-preview-chip">09:30</span></div>
          <ul className="appointment-upsell-list"><li><Check size={13} /> Haftalık randevu takvimi</li><li><Check size={13} /> Otomatik müsaitlik kontrolü</li><li><Check size={13} /> Araç sahibi randevu talepleri</li></ul>
          <button className="button button-primary button-wide" onClick={() => window.location.hash = '#billing'}>Planı yükselt <span>→</span></button>
          <small className="appointment-upsell-note">Başlangıç planında kapalı</small>
        </div>}</div>
    <MaintenancePanel rows={followUps} onOpenOrder={id => void openOrder(id)} />
    <div className="panel quick-panel"><div className="panel-head"><div><h2>Hızlı işlemler</h2><p>Sık kullanılan servis adımları</p></div></div><div className="quick-actions"><button onClick={() => setModal('instant-intake')}><span className="quick-icon quick-blue"><CarFront size={19} /></span><b>Plaka ile hızlı kabul</b><small>Tek alan: plaka. İş emri anında açılır</small></button><button onClick={() => setModal('new-customer')}><span className="quick-icon quick-green"><UserRound size={18} /></span><b>Müşteri ekle</b><small>Müşteri ve araç kartı oluşturun</small></button>{canUseInventory && canFinance && <button onClick={() => setModal('receipt')}><span className="quick-icon quick-purple"><Package size={18} /></span><b>Mal kabulü</b><small>Barkodla stok girişini hızlandırın</small></button>}{canUseAppointments && <button onClick={() => setModal('new-appointment')}><span className="quick-icon quick-orange"><CalendarDays size={18} /></span><b>Randevu planla</b><small>Servis takvimini düzenleyin</small></button>}</div></div>
    {modal === 'new-order' && <QuickIntakeModal close={() => setModal('')} customers={customers} vehicles={vehicles} parts={parts} technicians={technicians} canOverrideMileage={['Owner', 'Manager'].includes(session.membershipRole || '')} canUseInventory={canUseInventory} autoAssignee={session.maxUsers === 1 ? { userId: session.userId, displayName: session.displayName } : null} onSubmit={async (e, key) => { let succeeded = false; await act(async () => { await createOrder(e, key); succeeded = true }, 'Araç kabulü ve iş emri oluşturuldu.'); return succeeded }} />}
    {modal === 'instant-intake' && <InstantIntakeModal close={() => setModal('')} act={act} onCreated={() => void load()} vehicles={vehicles} customers={customers} />}
    {modal === 'new-customer' && <CustomerModal close={() => setModal('')} onSubmit={async payload => { if (await act(() => api('/customers', json(payload)), payload.plate ? 'Müşteri ve araç kaydedildi.' : 'Müşteri kaydedildi.')) setModal('') }} />}
    {modal === 'new-part' && <PartCardModal close={() => setModal('')} onSubmit={async payload => { await api('/inventory', json(payload)); await act(async () => undefined, 'Stok kartı oluşturuldu.'); setModal('') }} />}
    {modal === 'new-appointment' && <AppointmentModal close={() => setModal('')} customers={customers} vehicles={vehicles} onSubmit={async payload => { const saved = await act(() => api('/appointments', json(payload)), 'Randevu oluşturuldu.'); if (saved) setModal(''); return saved }} />}
    {modal === 'receipt' && <StockReceiptModal parts={parts} close={() => setModal('')} onSubmit={async payload => { await api('/inventory/receipts', json(payload)); setModal(''); await act(async () => { await load() }, 'Mal kabulü kaydedildi.') }} />}
    {orderDetailModal}
  </>

  if (view === 'orders') return <>{globalSearch}
    <PageHeading eyebrow="SERVİS OPERASYONU" title="İş emirleri" description="Araç kabulünden teslimata kadar tüm servis işlerini yönetin." action={<div className="heading-actions"><button className="button button-light" onClick={() => setModal('templates')}><Wrench size={17} /> Bakım şablonları</button><button className="button button-primary" onClick={() => setModal('new-order')}>＋ Yeni iş emri</button></div>} />
    <LoadAlert message={loadError} busy={loadingData} retry={() => void load()} />
    <section className="panel quick-intake-panel">
      <div className="quick-intake-copy"><span className="quick-intake-icon"><CarFront size={20} /></span><div><b>Plaka ile hızlı kabul</b><small>Plakayı yazıp Enter'a basın; iş emri anında açılır. Müşteri bilgileri sonra tamamlanabilir.</small></div></div>
      <form className="quick-plate-form" onSubmit={e => void quickIntakeByPlate(e)}>
        <input value={quickPlate} onChange={e => setQuickPlate(e.target.value.toLocaleUpperCase('tr-TR'))} placeholder="34 ABC 123" aria-label="Hızlı kabul plakası" list="quick-intake-plates" autoComplete="off" />
        <datalist id="quick-intake-plates">{vehicles.slice(0, 200).map(v => <option key={v.id} value={v.plate}>{`${v.make || ''} ${v.model || ''}`.trim()}</option>)}</datalist>
        <button className="button button-primary" disabled={quickBusy || !quickPlate.trim()}>{quickBusy ? 'Açılıyor…' : 'Kabul et'}</button>
      </form>
    </section>
    <section className="panel quick-intake-panel search-panel">
      <div className="quick-intake-copy"><span className="quick-intake-icon"><Search size={19} /></span><div><b>İş emirlerinde ara</b><small>İş emri numarası, müşteri adı, telefon veya plaka ile arayın.</small></div></div>
      <div className="search-form">
        <div className="search-input"><Search size={16} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Örn. Mert Kara, 34 ABC 123 veya IS-261130-0014" aria-label="İş emri, müşteri veya plaka ara" />{search && <button type="button" className="search-clear" onClick={() => setSearch('')} aria-label="Aramayı temizle"><X size={13} /></button>}</div>
        <label className="filter-select"><span>Durum</span><select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} aria-label="Durum filtresi"><option value="">Tümü</option>{Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <button type="button" className="button button-light" onClick={() => void load()} disabled={loadingData}>↻ Yenile</button>
      </div>
    </section>
    <div className="panel table-panel"><div className="panel-head"><div><h2>Tüm işler <span className="count-pill">{visibleOrders.length}</span></h2><p>{search ? `“${search}” araması · ${visibleOrders.length} sonuç` : statusFilter ? `${statusLabels[statusFilter] || statusFilter} durumundaki işler` : 'En son güncellenenler üstte'}</p></div></div><OrderTable orders={visibleOrders} onOpen={id => void openOrder(id)} emptyTitle={search ? 'Aramanızla eşleşen iş emri yok' : statusFilter ? 'Bu durumda iş emri yok' : 'Gösterilecek iş emri yok'} emptyBody={search ? `“${search}” için müşteri adı, telefon, plaka veya iş emri numarasıyla sonuç bulunamadı.` : statusFilter ? 'Farklı bir durum filtresi seçerek tekrar deneyin.' : 'Yeni bir iş emri oluşturarak servis akışını başlatın.'} />{orders.length >= listLimits.orders && <div className="panel-foot"><span>{orders.length} kayıt gösteriliyor</span><button type="button" className="text-button" disabled={loadingData} onClick={() => loadMore('orders')}>{loadingData ? 'Yükleniyor…' : 'Daha fazla yükle'}</button></div>}</div>
    {modal === 'new-order' && <QuickIntakeModal close={() => setModal('')} customers={customers} vehicles={vehicles} parts={parts} technicians={technicians} canOverrideMileage={['Owner', 'Manager'].includes(session.membershipRole || '')} canUseInventory={canUseInventory} autoAssignee={session.maxUsers === 1 ? { userId: session.userId, displayName: session.displayName } : null} onSubmit={async (e, key) => { let succeeded = false; await act(async () => { await createOrder(e, key); succeeded = true }, 'Araç kabulü ve iş emri oluşturuldu.'); return succeeded }} />}
    {modal === 'instant-intake' && <InstantIntakeModal close={() => setModal('')} act={act} onCreated={() => void load()} vehicles={vehicles} customers={customers} />}
    {modal === 'templates' && <TemplateManagerModal close={() => setModal('')} act={act} canUseInventory={canUseInventory} canManage={['Owner', 'Manager'].includes(session.membershipRole || '')} parts={parts} />}
    {orderDetailModal}
  </>

  if (view === 'customers') return <>{globalSearch}
    <PageHeading eyebrow="MÜŞTERİ & ARAÇ KAYITLARI" title="Müşteri ve araçlar" description="Müşteri ilişkilerinizi ve servis verdiğiniz araçları tek yerde tutun." action={<button className="button button-primary" onClick={() => setModal('customer')}>＋ Müşteri ekle</button>} />
    <LoadAlert message={loadError} busy={loadingData} retry={() => void load()} />
    <div className="toolbar"><div className="search-box"><span>⌕</span><input value={search} onChange={e => setSearch(e.target.value)} placeholder="İsim, telefon veya plaka ara" /></div><span className="toolbar-count">{customers.length} müşteri · {vehicles.length} araç</span></div>
    <div className="panel table-panel"><div className="panel-head"><div><h2>Müşteri listesi <span className="count-pill">{customers.length}</span></h2><p>Servisinizde kayıtlı müşteriler</p></div></div>{customers.length ? <div className="table-scroll"><table><thead><tr><th>MÜŞTERİ</th><th>TELEFON</th><th>E-POSTA</th><th>KAYITLI ARAÇLAR</th><th>İŞLEM</th></tr></thead><tbody>{customers.filter(c => !search || `${c.name} ${c.phone} ${c.email}`.toLowerCase().includes(search.toLowerCase())).map(c => <tr key={c.id}><td><div className="person-cell"><div className="person-avatar">{c.name.slice(0, 1)}</div><b>{c.name}</b></div></td><td>{c.phone || '—'}</td><td>{c.email || '—'}</td><td>{vehicles.filter(v => v.customerId === c.id).map(v => v.plate).slice(0, 2).join(', ') || '—'}</td><td><div className="row-actions">{c.anonymizedAt ? <span className="privacy-badge">Anonimleştirildi</span> : canManagePrivacy && <button className="button button-light button-small" onClick={() => setModal(`invite:${c.id}`)}>Portal daveti</button>}{canManagePrivacy && <button className="button button-light button-small" onClick={() => setModal(`privacy:${c.id}`)}>KVKK</button>}</div></td></tr>)}</tbody></table></div> : <Empty title="Henüz müşteri kaydı yok" body="İlk müşterinizi ekleyerek servis akışını başlatın." />}{customers.length >= listLimits.customers && <div className="panel-foot"><span>{customers.length} müşteri gösteriliyor</span><button type="button" className="text-button" disabled={loadingData} onClick={() => loadMore('customers')}>{loadingData ? 'Yükleniyor…' : 'Daha fazla yükle'}</button></div>}</div>
    <VehicleListPanel vehicles={vehicles.filter(v => !search || `${v.plate} ${v.vin} ${v.make} ${v.model}`.toLowerCase().includes(search.toLowerCase()))} onHistory={id => setModal(`history:${id}`)} />
    {modal === 'customer' && <CustomerModal close={() => setModal('')} onSubmit={async payload => { if (await act(() => api('/customers', json(payload)), payload.plate ? 'Müşteri ve araç kaydedildi.' : 'Müşteri kaydedildi.')) setModal('') }} />}
    {modal.startsWith('invite:') && <PortalInviteModal customer={customers.find(c => c.id === modal.slice(7))} vehicles={vehicles.filter(v => v.customerId === modal.slice(7))} close={() => setModal('')} act={act} />}
    {modal.startsWith('privacy:') && <CustomerPrivacyModal customer={customers.find(c => c.id === modal.slice('privacy:'.length))} close={() => setModal('')} act={act} />}
    {modal.startsWith('history:') && <SharedHistoryModal vehicle={vehicles.find(v => v.id === modal.slice('history:'.length))} close={() => setModal('')} />}
  </>

  if (view === 'inventory') return <>{globalSearch}
    <PageHeading eyebrow="PARÇA & DEPO" title="Stok yönetimi" description="Parça kartlarını, stok seviyelerini ve hareketleri izleyin." action={<div className="heading-actions"><button className="button button-light" onClick={() => setModal('suppliers')}><Users size={17} /> Tedarikçiler</button><button className="button button-light" onClick={() => setModal('receipt')}><ScanLine size={17} /> Mal kabulü</button><button className="button button-primary" onClick={() => setModal('part')}><Plus size={17} /> Parça ekle</button></div>} />
    <LoadAlert message={loadError} busy={loadingData} retry={() => void load()} />
    <div className="stats-grid stats-three"><StatCard label="Toplam parça kartı" value={parts.length} icon="▧" tone="blue" /><StatCard label="Kritik stok" value={parts.filter(p => p.quantityOnHand <= p.reorderLevel).length} icon="◷" tone="amber" /><StatCard label="Depo değeri" value={money(parts.reduce((sum, p) => sum + p.quantityOnHand * p.costPrice, 0))} icon="₺" tone="purple" /></div>
    {canFinance && purchaseItems.length > 0 && <section className="panel purchase-panel">
      <div className="panel-head"><div><h2>Satın alma önerileri <span className="count-pill">{purchaseSuggestions.itemCount}</span></h2><p>Kritik seviyeye inen parçalar · tahmini {money(purchaseSuggestions.estimatedCost)}</p></div><CopyButton value={purchaseOrderText} label="Sipariş listesini kopyala" copiedLabel="Liste kopyalandı ✓" className="button button-light button-small" /></div>
      <div className="purchase-list">{purchaseGroups.map(group => <div className="purchase-group" key={group.key}>
        <div className="purchase-group-head"><b>{group.label}</b><small>{group.items.length} kalem · {money(group.total)}</small></div>
        {group.items.map((item: any) => <div className="purchase-row" key={item.partId}>
          <div><b>{item.name}{item.size ? ` · ${item.size}` : ''}</b><small>{item.sku} · stok {qty(item.quantityOnHand)} {item.unit || 'adet'} / kritik {qty(item.reorderLevel)}</small></div>
          <span className="purchase-qty">{item.suggestedQuantity} {item.unit || 'adet'}</span>
          <span className="purchase-cost">{money(item.estimatedCost)}</span>
        </div>)}
      </div>)}</div>
    </section>}
    <div className="toolbar"><div className="search-box"><Search size={17} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Parça adı, boyut, stok kodu veya barkod" /></div><button className="button button-light" onClick={() => void load()}>Yenile</button></div>
    <div className="panel table-panel"><div className="panel-head"><div><h2>Parça listesi</h2><p>Stok miktarı, boyut, ambalaj ve fiyat bilgisi</p></div></div>{parts.length ? <div className="table-scroll"><table><thead><tr><th>STOK KODU</th><th>BARKOD</th><th>PARÇA</th><th>STOK</th><th>ALIŞ</th><th>SATIŞ</th><th>DURUM</th><th></th></tr></thead><tbody>{parts.map(p => <tr key={p.id}><td className="mono">{p.sku}</td><td className="mono">{p.barcode || '—'}</td><td><div className="stack-cell"><b>{p.name}</b>{partMeta(p) && <small>{partMeta(p)}</small>}{p.supplierName && <small className="supplier-hint">Tedarikçi: {p.supplierName}</small>}</div></td><td><div className="stack-cell"><b>{qty(p.quantityOnHand)} {p.unit || 'adet'}</b>{p.unitsPerPackage ? <small>{qty(Number(p.quantityOnHand) * Number(p.unitsPerPackage))} adet</small> : null}</div></td><td>{money(p.costPrice)}</td><td>{money(p.salePrice)}</td><td><span className={`stock-state ${p.quantityOnHand <= p.reorderLevel ? 'stock-low' : 'stock-ok'}`}><i />{p.quantityOnHand <= p.reorderLevel ? 'Stok az' : 'Stokta'}</span></td><td><div className="row-actions"><button className="button button-light button-small" onClick={() => setModal(`part-edit:${p.id}`)}>Düzenle</button><button className="row-more" title="Stok hareketi" aria-label={`${p.name} stok hareketi`} onClick={() => setModal(`adjust:${p.id}`)}>···</button></div></td></tr>)}</tbody></table></div> : <Empty title="Stok kartı bulunamadı" body="İlk parçanızı ekleyerek stok takibine başlayın." />}{parts.length >= listLimits.parts && <div className="panel-foot"><span>{parts.length} parça gösteriliyor</span><button type="button" className="text-button" disabled={loadingData} onClick={() => loadMore('parts')}>{loadingData ? 'Yükleniyor…' : 'Daha fazla yükle'}</button></div>}</div>
    {modal === 'part' && <PartCardModal close={() => setModal('')} suppliers={suppliers} onSubmit={async payload => { await api('/inventory', json(payload)); await act(async () => undefined, 'Stok kartı oluşturuldu.'); setModal('') }} />}
    {modal.startsWith('part-edit:') && parts.find(p => p.id === modal.slice('part-edit:'.length)) && <PartCardModal part={parts.find(p => p.id === modal.slice('part-edit:'.length))} suppliers={suppliers} close={() => setModal('')} onSubmit={async payload => { await api(`/inventory/${modal.slice('part-edit:'.length)}`, { method: 'PUT', body: JSON.stringify(payload) }); await act(async () => undefined, 'Parça kartı güncellendi.'); setModal('') }} />}
    {modal.startsWith('adjust:') && <StockModal part={parts.find(p => p.id === modal.split(':')[1])} close={() => setModal('')} onSubmit={async payload => { if (await act(() => api(`/inventory/${modal.split(':')[1]}/adjustments`, json({ ...payload, idempotencyKey: crypto.randomUUID() })), 'Stok hareketi kaydedildi.')) setModal('') }} />}
    {modal === 'suppliers' && <SupplierManagerModal close={() => setModal('')} act={act} onChanged={() => void load()} />}
    {modal === 'receipt' && <StockReceiptModal parts={parts} close={() => setModal('')} onSubmit={async payload => { await api('/inventory/receipts', json(payload)); setModal(''); await act(async () => { await load() }, 'Mal kabulü kaydedildi.') }} />}
  </>

  if (view === 'appointments') return <>{globalSearch}
    <PageHeading eyebrow="SERVİS TAKVİMİ" title="Randevular" description="Araç kabullerini planlayın ve servis yoğunluğunu görün. Dolu saatler müşteri tarafında gizlenir." action={<div className="heading-actions">{['Owner', 'Manager'].includes(session.membershipRole || '') && <button className="button button-light" onClick={() => setModal('appointment-settings')}><Settings size={17} /> Müsaitlik ayarları</button>}<button className="button button-primary" onClick={() => setModal('appointment')}>＋ Randevu oluştur</button></div>} />
    <LoadAlert message={loadError} busy={loadingData} retry={() => void load()} />
    <div className="appointment-overview">
      <div className="appointment-overview-card"><span className="appointment-overview-icon"><CalendarDays size={18} /></span><div><small>Bugün kalan</small><b>{todayAppointmentCount} randevu</b></div></div>
      <div className="appointment-overview-card"><span className="appointment-overview-icon"><CalendarDays size={18} /></span><div><small>Önümüzdeki 7 gün</small><b>{weekAppointmentCount} randevu</b></div></div>
      <div className="appointment-overview-card"><span className="appointment-overview-icon"><ClipboardCheck size={18} /></span><div><small>Sıradaki randevu</small><b>{nextAppointment ? `${new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' }).format(new Date(nextAppointment.startsAt))} · ${new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' }).format(new Date(nextAppointment.startsAt))}` : 'Henüz planlanmadı'}</b></div></div>
    </div>
    <div className="inline-note"><span>i</span> Randevu talepleri servis kapasitesine göre otomatik onaylanır. Seçilen gün veya saat doluysa sistem talebi reddeder ve en yakın uygun saatleri önerir.</div>
    <div className="appointment-toolbar">
      <div className="segmented appointment-view-switch" role="tablist" aria-label="Randevu görünümü">
        <button type="button" role="tab" aria-selected={appointmentView === 'agenda'} className={appointmentView === 'agenda' ? 'selected' : ''} onClick={() => setAppointmentView('agenda')}>Ajanda</button>
        <button type="button" role="tab" aria-selected={appointmentView === 'week'} className={appointmentView === 'week' ? 'selected' : ''} onClick={() => setAppointmentView('week')}>Haftalık takvim</button>
      </div>
      <small>Randevu kartından iş emrini tek adımda açın.</small>
    </div>
    {appointmentView === 'week'
      ? <AppointmentWeekCalendar rows={appointments} weekStart={weekStart} onShiftWeek={days => setWeekStart(current => { const next = new Date(current); next.setDate(next.getDate() + days); return next })} onToday={() => setWeekStart(startOfWeek(new Date()))} onAction={appointment => void handleAppointment(appointment)} />
      : <div className="appointment-layout">
      <section className="panel appointment-panel appointment-agenda-panel">
        <div className="panel-head"><div><h2>Yaklaşan randevular <span className="count-pill">{upcomingAppointments.length}</span></h2><p>Güne göre planlanmış araç kabulleri</p></div><button className="button button-light" onClick={() => void load()}>↻ Yenile</button></div>
        <AppointmentAgenda rows={upcomingAppointments} vehicles={vehicles} onNew={() => setModal('appointment')} onAction={appointment => void handleAppointment(appointment)} />
      </section>
      <aside className="panel appointment-side-card">
        <span className="appointment-side-icon"><Settings size={18} /></span>
        <h2>Müsaitlik ayarları</h2>
        <p>Çalışma saatlerinizi, randevu aralığını ve aynı saatte kabul edilecek araç sayısını belirleyin. Dolu saatler araç sahibine gösterilmez.</p>
        <div className="appointment-side-tip"><CalendarDays size={15} /><span>Randevular kapasiteye göre otomatik onaylanır; çakışan talepler en yakın uygun saate yönlendirilir.</span></div>
        {['Owner', 'Manager'].includes(session.membershipRole || '') && <button type="button" className="button button-light button-wide" onClick={() => setModal('appointment-settings')}>Ayarları düzenle</button>}
      </aside>
    </div>}
    <div className="panel table-panel appointment-panel appointment-panel-past"><div className="panel-head"><div><h2>Geçmiş randevular <span className="count-pill">{pastAppointments.length}</span></h2><p>Zamanı geçen, gelinmeyen veya iptal edilen kayıtlar</p></div></div><AppointmentTable rows={pastAppointments} vehicles={vehicles} emptyTitle="Geçmiş randevu yok" emptyBody="Zamanı geçen randevular burada arşivlenir." /></div>
    {modal === 'appointment' && <AppointmentModal close={() => setModal('')} customers={customers} vehicles={vehicles} onSubmit={async payload => { const saved = await act(() => api('/appointments', json(payload)), 'Randevu oluşturuldu.'); if (saved) { setModal(''); await load() } return saved }} />}
    {modal === 'appointment-settings' && <AppointmentSettingsModal close={() => setModal('')} act={act} />}
  </>

  if (view === 'finance') return <>{globalSearch}
    <PageHeading eyebrow="GÜNLÜK KASA" title="Gelir ve gider" description="Operasyonel tahsilat ve harcamalarınızı basitçe takip edin." action={<button className="button button-primary" onClick={() => setModal('cash')}>＋ Kayıt ekle</button>} />
    <LoadAlert message={loadError} busy={loadingData} retry={() => void load()} />
    <div className="stats-grid stats-three"><StatCard label="Toplam tahsilat" value={money(cash.filter(c => c.type === 'Income').reduce((a, b) => a + b.amount, 0))} icon="↗" tone="green" /><StatCard label="Toplam gider" value={money(cash.filter(c => c.type === 'Expense').reduce((a, b) => a + b.amount, 0))} icon="↙" tone="amber" /><StatCard label="Net hareket" value={money(cash.reduce((a, b) => a + (b.type === 'Income' ? b.amount : -b.amount), 0))} icon="₺" tone="blue" /></div>
    {dayClose && <section className="panel day-close-panel">
      <div className="panel-head">
        <div><h2>Gün sonu · Z raporu</h2><p>Kasada beklenen tutarı sayılan nakit ile karşılaştırın.</p></div>
        <div className="panel-head-actions">
          <input className="day-close-date" type="date" value={closingDate} max={localDateInput()} onChange={event => { setClosingDate(event.target.value); setCountedCash(''); setClosingNote('') }} aria-label="Kapanış tarihi" />
          <button type="button" className="button button-light button-small" onClick={() => void printDayReport()}>Yazdır</button>
        </div>
      </div>
      <div className="day-close-methods">{(dayClose.byMethod || []).map((method: any) => <div className={`day-close-method method-${String(method.method).toLowerCase()}`} key={method.method}>
        <small>{method.label}</small><b>{money(method.net)}</b><span>{method.income ? `+${money(method.income)}` : ''}{method.expense ? ` −${money(method.expense)}` : ''}{!method.income && !method.expense ? 'hareket yok' : ''}</span>
      </div>)}</div>
      <div className="day-close-body">
        <div className="day-close-expected"><small>Kasada beklenen nakit</small><b>{money(dayClose.expectedCash)}</b><span>Kart {money(dayClose.expectedCard)} · Havale {money(dayClose.expectedTransfer)}{Number(dayClose.expectedUnspecified) ? ` · Belirtilmedi ${money(dayClose.expectedUnspecified)}` : ''}</span></div>
        {dayClose.closing ? <div className="day-close-closed">
          <span className="day-close-badge">Gün kapatıldı</span>
          <div><small>Sayılan nakit</small><b>{money(dayClose.closing.countedCash)}</b></div>
          <div><small>Fark</small><b className={Number(dayClose.closing.difference) === 0 ? '' : Number(dayClose.closing.difference) > 0 ? 'positive' : 'negative'}>{Number(dayClose.closing.difference) > 0 ? '+' : ''}{money(dayClose.closing.difference)}</b></div>
          {dayClose.closing.note && <p>{dayClose.closing.note}</p>}
          {session.membershipRole === 'Owner' && <button type="button" className="button button-light button-small" onClick={() => void reopenDay(dayClose.closing)}>Kapanışı aç</button>}
        </div> : <form className="day-close-form" onSubmit={event => void closeDay(event)}>
          <label>Sayılan nakit (₺)<input type="number" min="0" step="100" value={countedCash} onChange={event => setCountedCash(event.target.value)} required placeholder={String(dayClose.expectedCash)} /></label>
          <label>Not<input value={closingNote} onChange={event => setClosingNote(event.target.value)} maxLength={500} placeholder="Farkın nedeni, banka yatırımı…" /></label>
          <div className="day-close-difference"><small>Fark</small><b className={countedCash === '' ? '' : Number(countedCash) - Number(dayClose.expectedCash) === 0 ? '' : Number(countedCash) - Number(dayClose.expectedCash) > 0 ? 'positive' : 'negative'}>{countedCash === '' ? '—' : money(Number(countedCash) - Number(dayClose.expectedCash))}</b></div>
          <button className="button button-primary" disabled={countedCash === ''}>Günü kapat</button>
        </form>}
      </div>
      {dayClosings.length > 0 && <div className="day-close-history"><span className="subtle-label">SON KAPANIŞLAR</span>{dayClosings.map(closing => <div className="day-close-history-row" key={closing.id}>
        <b>{dateOnly(closing.closingDate)}</b><span>Sayılan {money(closing.countedCash)}</span><span className={Number(closing.difference) === 0 ? '' : Number(closing.difference) > 0 ? 'positive' : 'negative'}>Fark {money(closing.difference)}</span>{closing.note && <small>{closing.note}</small>}
      </div>)}</div>}
    </section>}
    <div className="panel table-panel"><div className="panel-head"><div><h2>Kasa hareketleri</h2><p>Teslim edilen işlerin gelirleri otomatik olarak işlenir</p></div></div>{cash.length ? <div className="table-scroll"><table><thead><tr><th>TARİH</th><th>TÜR</th><th>YÖNTEM</th><th>KATEGORİ</th><th>İLGİLİ İŞ</th><th>AÇIKLAMA</th><th>TUTAR</th></tr></thead><tbody>{cash.map(c => <tr key={c.id}><td>{dateOnly(c.entryDate)}</td><td><span className={`cash-kind ${c.type === 'Income' ? 'cash-in' : 'cash-out'}`}>{c.type === 'Income' ? 'Gelir' : 'Gider'}</span></td><td><span className="cash-method">{c.paymentMethodLabel || 'Belirtilmedi'}</span></td><td>{c.category}{c.automatic && <span className="auto-income-tag">Otomatik</span>}</td><td>{c.workOrderNumber ? <div className="cash-work"><b>{c.workOrderNumber}</b><small>{c.customerName || '—'}{c.vehiclePlate ? ` · ${c.vehiclePlate}` : ''}</small></div> : <span className="muted">—</span>}</td><td><span className="cash-description" title={c.description}>{c.description || '—'}</span></td><td className="amount-cell">{c.type === 'Expense' ? '−' : '+'}{money(c.amount)}</td></tr>)}</tbody></table></div> : <Empty title="Henüz kasa kaydı yok" body="Tahsilat ve giderlerinizi kaydettiğinizde burada listelenir." />}</div>
    {modal === 'cash' && <CashModal close={() => setModal('')} onSubmit={async payload => { if (await act(() => api('/cash-entries', json(payload)), 'Kasa kaydı eklendi.')) { setModal(''); await load() } }} />}
  </>

  if (view === 'reports') return <>{globalSearch}
    <PageHeading eyebrow="GELİŞMİŞ RAPORLAR" title="Raporlar" description="Ciro, teknisyen performansı, parça kârı ve müşteri geri dönüşünü tek ekranda izleyin." action={<button className="button button-primary" onClick={() => void exportReport()} disabled={exportBusy}><Download size={16} /> {exportBusy ? 'Hazırlanıyor…' : 'Excel/CSV indir'}</button>} />
    <LoadAlert message={loadError} busy={loadingData} retry={() => void load()} />
    <section className="panel report-filter">
      <div className="report-preset-list" role="group" aria-label="Hazır tarih aralıkları">
        {reportPresets.map(preset => <button key={preset.key} type="button" className={`preset-chip ${reportActivePreset === preset.key ? 'selected' : ''}`} onClick={() => applyReportPreset(preset.from, preset.to)}>{preset.label}</button>)}
      </div>
      <div className="report-range">
        <label>Başlangıç<input type="date" value={reportFrom} max={reportTo} onChange={event => changeReportFrom(event.target.value)} /></label>
        <span aria-hidden="true">–</span>
        <label>Bitiş<input type="date" value={reportTo} min={reportFrom} onChange={event => changeReportTo(event.target.value)} /></label>
      </div>
    </section>
    {report && <>
      <div className="stats-grid"><StatCard label="Dönem tahsilatı" value={money(reportTotals?.income)} delta="Kasa gelir kayıtları" icon="↗" tone="green" /><StatCard label="Dönem gideri" value={money(reportTotals?.expense)} delta="Kasa gider kayıtları" icon="↙" tone="amber" /><StatCard label="Net hareket" value={money(reportTotals?.net)} delta="Tahsilat − gider" icon="₺" tone="blue" /><StatCard label="İş emri" value={reportTotals?.workOrderCount ?? 0} delta={`Ortalama ${money(reportTotals?.averageOrderValue)} · toplam ${money(reportTotals?.workOrderRevenue)}`} icon="▤" tone="purple" /></div>
      <div className="report-grid">
        <section className="panel report-trend">
          <div className="panel-head"><div><h2>Aylık ciro ve gider</h2><p>Kasa hareketleri · seçili dönem</p></div><span className="report-head-icon"><ChartColumn size={16} /></span></div>
          {reportMonths.length ? <div className="report-chart-wrap"><div className="report-chart" role="img" aria-label="Aylık gelir ve gider grafiği">
            {reportMonths.map((month: any) => <div className="report-chart-month" key={month.month}>
              <div className="report-chart-bars">
                <span className="report-bar report-bar-income" style={{ height: `${Math.max(Number(month.income) ? 3 : 0, Math.min(100, Number(month.income) / reportMax * 100))}%` }} title={`${month.label} geliri: ${money(month.income)}`} />
                <span className="report-bar report-bar-expense" style={{ height: `${Math.max(Number(month.expense) ? 3 : 0, Math.min(100, Number(month.expense) / reportMax * 100))}%` }} title={`${month.label} gideri: ${money(month.expense)}`} />
              </div>
              <b>{month.label.split(' ')[0]}</b>
              <small className={Number(month.net) < 0 ? 'negative' : ''}>{money(month.net)}</small>
              <span className="report-month-orders">{month.workOrderCount} iş</span>
            </div>)}
          </div><div className="report-legend"><span className="report-legend-income">Gelir</span><span className="report-legend-expense">Gider</span><small>Alt satır: aylık net hareket · iş emri sayısı</small></div></div> : <Empty title="Grafik için kayıt yok" body="Seçili dönemde kasa hareketi bulunmuyor." />}
        </section>
        <section className="panel report-return">
          <div className="panel-head"><div><h2>Müşteri geri dönüşü</h2><p>Dönemde servis gören müşterilerin tekrar gelme oranı</p></div><span className="report-head-icon"><RotateCcw size={16} /></span></div>
          <div className="return-hero">
            <div className="return-gauge" style={{ '--rate': Math.min(100, Number(report.customerSummary?.returnRate) || 0) } as any}><b>%{qty(report.customerSummary?.returnRate)}</b></div>
            <div className="return-copy"><b>{report.customerSummary?.returningCustomers ?? 0} / {report.customerSummary?.activeCustomers ?? 0} müşteri tekrar geldi</b><small>Dönemde iş gören bir müşteri, toplamda birden fazla iş emrine sahipse “tekrar gelen” sayılır.</small></div>
          </div>
          {report.customers.length ? <div className="return-list">{report.customers.slice(0, 5).map((customer: any) => <div className="return-row" key={customer.customerId}><span className="person-avatar">{String(customer.name || '?').slice(0, 1)}</span><div><b>{customer.name}</b><small>{customer.orderCountInRange} dönemde · {customer.totalOrderCount} toplam iş emri</small></div><strong>{money(customer.revenue)}</strong></div>)}</div> : <div className="report-empty-note">Dönemde müşteri hareketi yok.</div>}
        </section>
      </div>
      <section className="panel table-panel report-table">
        <div className="panel-head"><div><h2>Teknisyen performansı <span className="count-pill">{report.technicians.length}</span></h2><p>Dönemde açılan iş emirleri ve bu emirlerin işçilik/parça geliri</p></div></div>
        {report.technicians.length ? <div className="table-scroll"><table><thead><tr><th>TEKNİSYEN</th><th>İŞ EMRİ</th><th>İŞÇİLİK</th><th>PARÇA</th><th>TOPLAM</th></tr></thead><tbody>{report.technicians.map((technician: any) => <tr key={technician.userId || 'unassigned'}><td><div className="person-cell"><div className="person-avatar">{String(technician.name || '?').slice(0, 1)}</div><b>{technician.name}</b></div></td><td>{technician.orderCount}</td><td>{money(technician.laborRevenue)}</td><td>{money(technician.partRevenue)}</td><td className="amount-cell">{money(technician.totalRevenue)}</td></tr>)}</tbody></table></div> : <Empty title="Teknisyen verisi yok" body="Dönemde atanmış bir iş emri bulunmuyor." />}
      </section>
      <section className="panel table-panel report-table">
        <div className="panel-head"><div><h2>Parça kâr marjı <span className="count-pill">{report.parts.length}</span></h2><p>Parça satışı ve güncel maliyet fiyatına göre tahmini kâr</p></div></div>
        {report.parts.length ? <div className="table-scroll"><table><thead><tr><th>PARÇA</th><th>MİKTAR</th><th>SATIŞ</th><th>MALİYET</th><th>KÂR</th><th>MARJ</th></tr></thead><tbody>{report.parts.map((part: any, index: number) => <tr key={`${part.partId || 'manual'}-${index}`}><td><div className="stack-cell"><b>{part.name}</b><small className="mono">{part.sku}</small></div></td><td>{qty(part.quantity)}</td><td>{money(part.revenue)}</td><td>{money(part.cost)}</td><td className={`amount-cell ${Number(part.profit) < 0 ? 'negative' : ''}`}>{money(part.profit)}</td><td><span className={`margin-chip ${Number(part.marginPercent) >= 30 ? 'good' : Number(part.marginPercent) >= 10 ? 'mid' : 'low'}`}>%{qty(part.marginPercent)}</span></td></tr>)}</tbody></table></div> : <Empty title="Parça satışı yok" body="Dönemde iş emirlerine parça eklenmemiş." />}
      </section>
    </>}
    {!report && !loadingData && <div className="panel"><Empty title="Rapor verisi yok" body="Seçili dönem için kayıt bulunamadı. Farklı bir tarih aralığı deneyin." /></div>}
  </>

  if (view === 'import') return <>{globalSearch}<DataImportPage act={act} canUseInventory={canUseInventory} /></>

  if (view === 'billing') return <>{globalSearch}
    <PageHeading eyebrow="İŞLETME HESABI" title="Abonelik ve faturalar" description="Deneme sürenizi, yenileme gününüzü ve SaaS faturalarınızı takip edin." />
    <LoadAlert message={loadError} busy={loadingData} retry={() => void load()} />
    <div className="billing-banner"><div className="billing-symbol">₺</div><div className="billing-banner-copy"><small>ABONELİK DURUMU{billing?.planName ? ` · ${billing.planName.toLocaleUpperCase('tr-TR')}` : ''}</small><h2>{billing?.status === 'Trial' ? '30 günlük deneme sürüyor' : billing?.status === 'Active' ? 'Aboneliğiniz aktif' : billing?.status === 'ReadOnly' ? 'Ödeme gerekiyor' : billing?.status === 'Cancelled' ? 'Abonelik iptal edildi' : 'Ödeme bekleniyor'}</h2><p>{billing?.billingCycle === 'Yearly' ? 'Yıllık yenileme · Hatırlatma 7 gün önce · 3 gün ek süre' : 'Yenileme günü her ayın 5’i · Hatırlatma ayın 1’inde · 3 gün ek süre'}{billing?.baseMonthlyPrice > billing?.monthlyPrice ? ` · Liste fiyatı ${money(billing.baseMonthlyPrice)}` : ''}</p></div><div className="billing-price"><div className="billing-price-line"><strong>{money(billing?.monthlyPrice)}</strong><small>/ {cycleUnit(billing?.billingCycle)} · {billing?.currency || 'TRY'}</small></div>{billing?.billingCycle === 'Yearly' && <small className="billing-price-note">Aylık {money(billing?.monthlyEquivalent)} eşdeğeri</small>}<button type="button" className="button button-light button-small billing-plan-button" onClick={() => setModal('change-plan')} disabled={!billing || billing?.status === 'Cancelled' || !canChangePlan}>Planı değiştir</button></div></div>
    {billing?.pendingChange && <div className="pending-plan-banner"><div className="pending-plan-icon">◷</div><div className="pending-plan-copy"><b>Plan değişikliği planlandı</b><p>{billing.planName} → {billing.pendingChange.planName || billing.pendingChange.planCode} · {dateOnly(billing.pendingChange.effectiveOn)} tarihinden itibaren geçerli.</p><small>Mevcut planınız ve fiyatınız dönem sonuna kadar korunur. Yeni plan ve fiyat, dönem sonundan sonraki faturaya yansır.</small></div>{canChangePlan && <button type="button" className="button button-light button-small" onClick={async () => { if (await act(() => api('/billing/plan', json({ planCode: billing.planCode, billingCycle: billing.billingCycle })), result => result?.message || 'Planlanan değişiklik iptal edildi.')) await load() }}>Planlanan değişikliği iptal et</button>}</div>}
    <div className="billing-cards"><div className="panel billing-info"><span className="subtle-label">DENEME DÖNEMİ</span><h3>{date(billing?.trialEndsAt)}</h3><p>İlk 30 gün ücretsiz. Deneme 5’inden önce biterse, deneme bitişinden sonraki 5’ine kadar olan süre ilk faturada orantılı hesaplanır.</p><div className="info-line"><span>İlk hatırlatma</span><b>Ayın 1’i veya deneme bitiş günü</b></div><div className="info-line"><span>Ödeme sonrası</span><b>Ödeme doğrulanınca anında erişim</b></div></div><div className="panel invoice-panel"><div className="panel-head"><div><h2>Abonelik takvimi</h2><p>Deneme, kesilmiş faturalar ve yaklaşan dönemler</p></div><div className="panel-head-actions"><ComingSoon><button type="button" className="button button-light button-small" disabled>Online ödeme</button></ComingSoon><span className="count-pill">{billing?.schedule?.length || 0}</span></div></div>{billing?.schedule?.length ? <div className="invoice-list">{billing.schedule.map((row: any) => {
      const statusClass = row.status === 'Paid' ? 'paid' : row.status === 'Trial' ? 'trial' : row.status === 'Upcoming' ? 'scheduled' : row.status === 'Void' || row.status === 'Uncollectible' ? 'void' : 'open'
      return <div className={`invoice-row schedule-row ${row.kind}`} key={row.key}>
        <div className="invoice-file">{row.kind === 'trial' ? '★' : row.kind === 'upcoming' ? '◷' : '▤'}</div>
        <div className="invoice-copy"><b>{row.planName}{row.kind === 'trial' ? ' · Deneme' : ''}</b><small>{row.periodStart ? `${dateOnly(row.periodStart)} – ${dateOnly(row.periodEnd)}` : 'Dönem bilgisi yok'}{row.number ? ` · ${row.number}` : ''}</small><small>{row.dueAt ? `Son ödeme ${dateOnly(row.dueAt)}` : row.isFree ? 'İlk 30 gün ücretsiz' : 'Henüz faturalanmadı'}</small></div>
        <b>{row.isFree ? 'Ücretsiz' : money(row.amount)}</b>
        <span className={`invoice-status ${statusClass}`}>{row.statusLabel}</span>
        {row.checkoutUrl && <a className="button button-primary button-small" href={row.checkoutUrl}>Öde</a>}
      </div>
    })}</div> : <Empty title="Henüz fatura oluşmadı" body="Deneme dönemi ve sonraki abonelik faturaları burada listelenecek." />}</div></div>
    <div className="panel plan-scope-panel"><div className="panel-head"><div><h2>Plan kapsamı</h2><p>{billing?.planName || 'Abonelik'} planına dahil özellikler</p></div><div className="panel-head-actions"><span className="plan-limit-chip">{billing?.maxUsers ? `En fazla ${billing.maxUsers} kullanıcı` : 'Sınırsız kullanıcı'}</span></div></div><div className="plan-feature-grid">{Object.entries(planFeatureLabels).map(([key, label]) => { const included = !!billing?.planFeatures?.includes(key); return <div className={`plan-feature ${included ? 'included' : 'locked'}`} key={key}><span>{included ? '✓' : '—'}</span><b>{label}</b><small>{included ? 'Planınızda açık' : 'Plan yükseltmesi gerekir'}</small></div> })}</div>{billing?.planCode !== 'enterprise' && <div className="plan-scope-foot"><span>Araç sahibi portalı, stok, randevu ve finans özellikleri daha üst planlarda açılır.</span>{canChangePlan ? <button type="button" className="text-button" onClick={() => setModal('change-plan')}>Planları karşılaştır <span>→</span></button> : <small>Plan değişikliği için işletme sahibine başvurun.</small>}</div>}</div>
    <div className="coming-soon-note"><span className="coming-soon-ribbon">Yakında</span><div className="inline-note"><span>i</span> Resmî e-Fatura/e-Arşiv sağlayıcısı ve kesim kuralları muhasebeciyle doğrulanana kadar bu ekran SaaS abonelik kayıtlarını gösterir. Servis müşterilerine kesilen belgelerden ayrıdır.</div></div>
    {modal === 'change-plan' && billing && <ChangePlanModal billing={billing} close={() => setModal('')} onSubmit={async (planCode, billingCycle) => {
      const saved = await act(() => api('/billing/plan', json({ planCode, billingCycle })), result => result?.message || 'Abonelik planı güncellendi.')
      if (saved) {
        setModal('')
        const me = await api<Session>('/me').catch(() => null)
        if (me) onSession(me)
        await load()
      }
      return saved
    }} />}
  </>
  if (view === 'team') return <>{globalSearch}
    <PageHeading eyebrow="İŞLETME ERİŞİMİ" title="Ekip yönetimi" description="Her çalışana ayrı hesap verin; rolü gerektiğinde değiştirin veya erişimi kapatın." action={<button className="button button-primary" onClick={() => setModal('team-invite')}>＋ Ekip üyesi davet et</button>} />
    <LoadAlert message={loadError} busy={loadingData} retry={() => void load()} />
    <div className="privacy-banner"><div className="privacy-icon">♙</div><div><b>Her çalışan kendi hesabını kullanır</b><p>Yönetici ve muhasebe izinleri ayrıdır. Bir çalışanın üyeliğini kaldırdığınızda sonraki isteğinde erişimi kapanır.</p></div></div>
    <div className="panel table-panel"><div className="panel-head"><div><h2>Aktif ekip üyeleri <span className="count-pill">{team.length}</span></h2><p>İşletme hesabına erişebilen kullanıcılar</p></div></div><div className="panel-note">Rol değişikliği üyenin sonraki girişinde etkin olur; mevcut oturumunda eski yetkisi devam eder.</div>{team.length ? <div className="table-scroll"><table><thead><tr><th>ÇALIŞAN</th><th>E-POSTA</th><th>ERİŞİM YETKİSİ</th><th>MESLEK UNVANI</th><th>EKİBE KATILMA</th><th></th></tr></thead><tbody>{team.map(m => <tr key={m.userId}><td><div className="person-cell"><div className="person-avatar">{m.displayName.slice(0, 1)}</div><b>{m.displayName}</b></div></td><td>{m.email}</td><td>{m.role === 'Owner' || m.userId === session.userId ? <span className={`role-chip role-${m.role.toLowerCase()}`}>{roleLabels[m.role] || m.role}</span> : <TeamRoleSelect member={m} act={act} />}</td><td>{m.jobTitle ? jobTitleLabels[m.jobTitle] || m.jobTitle : '—'}</td><td>{date(m.joinedAt)}</td><td>{m.role !== 'Owner' && m.userId !== session.userId && <button className="button button-danger-small" onClick={() => setConfirmRequest({ title: 'Ekip erişimi kaldırılsın mı?', body: `${m.displayName} bu işletmeye bir sonraki isteğinde erişemeyecek. Geçmiş iş kayıtları ve atandığı iş emirleri korunur.`, confirmLabel: 'Erişimi kaldır', run: async () => { if (await act(() => api(`/team/${m.userId}`, { method: 'DELETE' }), 'Ekip erişimi kaldırıldı.')) await load() } })}>Erişimi kaldır</button>}</td></tr>)}</tbody></table></div> : <Empty title="Henüz ekip üyesi yok" body="İlk çalışan davetinizi oluşturarak ekibinizi kurun." />}</div>
    {modal === 'team-invite' && <Modal title="Ekip üyesi davet et" close={() => { setModal(''); setTeamInvite(null) }}><form className="modal-form" onSubmit={async e => { e.preventDefault(); const f = new FormData(e.currentTarget); let result: any; await act(async () => { result = await api('/team/invites', json({ email: f.get('email'), role: f.get('role'), jobTitle: f.get('jobTitle') })) }, 'Ekip daveti oluşturuldu.'); if (result) setTeamInvite(result) }}><label>E-posta<input name="email" type="email" required placeholder="calisan@servis.com" /></label><label>Erişim yetkisi<select name="role" required defaultValue=""><option value="" disabled>Yetki seçin</option><option value="Technician">Teknisyen</option><option value="Advisor">Servis danışmanı</option><option value="Accountant">Muhasebe</option><option value="Manager">Yönetici</option></select></label><label>Meslek unvanı<select name="jobTitle"><option value="Mechanic">Oto mekanik ustası</option><option value="Apprentice">Çırak</option><option value="Intern">Stajyer</option><option value="Journeyman">Kalfa</option><option value="AutoElectrician">Oto elektrik ustası</option><option value="BodyTechnician">Kaporta ustası</option><option value="Painter">Boya ustası</option><option value="TireTechnician">Lastik / ön düzen ustası</option><option value="DiagnosticTechnician">Diagnostik ustası</option><option value="PartsWarehouse">Depo / yedek parça sorumlusu</option><option value="ServiceAdvisor">Servis danışmanı</option><option value="ServiceManager">Servis yöneticisi</option><option value="Accountant">Muhasebe personeli</option></select></label>{teamInvite && <div className="invite-result"><b>Davet kodu hazır · {teamInvite.email}</b><small>{roleLabels[teamInvite.role] || teamInvite.role} · {jobTitleLabels[teamInvite.jobTitle] || teamInvite.jobTitle} · Son kullanım {date(teamInvite.expiresAt)}</small><code>{teamInvite.token}</code><a href={`/?teamInvite=${encodeURIComponent(teamInvite.token)}&email=${encodeURIComponent(teamInvite.email)}`} target="_blank">Davet bağlantısını aç ↗</a><CopyButton key={teamInvite.token} value={`${window.location.origin}/?teamInvite=${encodeURIComponent(teamInvite.token)}&email=${encodeURIComponent(teamInvite.email)}`} label="Bağlantıyı kopyala" copiedLabel="Davet bağlantısı kopyalandı ✓" /></div>}<div className="modal-actions"><button type="button" className="button button-light" onClick={() => { setModal(''); setTeamInvite(null) }}>Kapat</button><button className="button button-primary">Davet kodu oluştur</button></div></form></Modal>}
    {confirmRequest && <ConfirmModal request={confirmRequest} close={() => setConfirmRequest(null)} />}
  </>
  return <div />
}

type ImportKind = 'customers' | 'vehicles' | 'inventory'
type ImportManualField = { key: string; label: string; required?: boolean; type?: string; placeholder?: string; wide?: boolean; inputMode?: 'numeric' | 'decimal' | 'text' }
const importKindLabels: Record<ImportKind, string> = { customers: 'Müşteriler', vehicles: 'Araçlar', inventory: 'Stok kartları' }
const importKindHelp: Record<ImportKind, string> = {
  customers: 'Müşteri bilgileri ve varsa aracı aynı satırda aktarılır. Telefon veya e-posta ile eşleşen mevcut müşteri tekrar oluşturulmaz; yeni plaka varsa müşteriye bağlanır.',
  vehicles: 'Araçlar mevcut müşterilere bağlanır. Müşteriyi telefon veya e-posta ile belirtin; ad tek başına kullanılacaksa eşleşmenin tek olması gerekir.',
  inventory: 'Stok kodu zorunludur. Aynı stok kodu veya barkod tekrar aktarılmaz; mevcut kartlar atlanır.',
}
const importManualFields: Record<ImportKind, ImportManualField[]> = {
  customers: [
    { key: 'firstName', label: 'Ad' }, { key: 'lastName', label: 'Soyad' }, { key: 'companyName', label: 'Firma' },
    { key: 'phone', label: 'Telefon', type: 'tel', placeholder: '0532 000 00 00' }, { key: 'email', label: 'E-posta', type: 'email' },
    { key: 'plate', label: 'Plaka', placeholder: '34 ABC 123' }, { key: 'make', label: 'Marka' }, { key: 'model', label: 'Model' },
    { key: 'modelYear', label: 'Model yılı', type: 'number', inputMode: 'numeric' }, { key: 'notes', label: 'Not', wide: true },
  ],
  vehicles: [
    { key: 'plate', label: 'Plaka', required: true, placeholder: '34 ABC 123' },
    { key: 'customerPhone', label: 'Müşteri telefonu', type: 'tel' }, { key: 'customerEmail', label: 'Müşteri e-postası', type: 'email' },
    { key: 'customerName', label: 'Müşteri adı', placeholder: 'Ayşe Yılmaz' }, { key: 'make', label: 'Marka' }, { key: 'model', label: 'Model' },
    { key: 'modelYear', label: 'Model yılı', type: 'number', inputMode: 'numeric' }, { key: 'vin', label: 'Şasi / VIN', wide: true },
  ],
  inventory: [
    { key: 'sku', label: 'Stok kodu', required: true }, { key: 'name', label: 'Parça adı', required: true },
    { key: 'barcode', label: 'Barkod' }, { key: 'size', label: 'Boyut / ölçü' }, { key: 'unit', label: 'Birim', placeholder: 'Adet, takım…' },
    { key: 'unitsPerPackage', label: 'Ambalaj adedi', inputMode: 'numeric' }, { key: 'quantityOnHand', label: 'Stok miktarı', inputMode: 'decimal' },
    { key: 'reorderLevel', label: 'Kritik stok', inputMode: 'decimal' }, { key: 'costPrice', label: 'Alış fiyatı', inputMode: 'decimal' },
    { key: 'salePrice', label: 'Satış fiyatı', inputMode: 'decimal' },
  ],
}
const importStatusLabels: Record<string, string> = { ready: 'Hazır', skip: 'Atlanacak', skipped: 'Atlandı', error: 'Hatalı', created: 'Oluşturuldu', linked: 'Bağlandı', failed: 'Başarısız' }
const newImportKey = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return `imp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}
const importRowSummary = (kind: ImportKind, row: any) => {
  const values = row.values || {}
  if (kind === 'customers') return [values.firstName || values.companyName, values.lastName].filter(Boolean).join(' ') || '—'
  if (kind === 'vehicles') return values.plate || '—'
  return values.name || '—'
}
function DataImportPage({ act, canUseInventory }: { act: Act; canUseInventory: boolean }) {
  const kinds: ImportKind[] = canUseInventory ? ['customers', 'vehicles', 'inventory'] : ['customers', 'vehicles']
  const [kind, setKind] = useState<ImportKind>('customers')
  const [preview, setPreview] = useState<any>(null)
  const [mapping, setMapping] = useState<Record<string, string>>({})
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [manual, setManual] = useState<Record<string, string>>({})
  const [pasteText, setPasteText] = useState('')
  const [showPaste, setShowPaste] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [result, setResult] = useState<any>(null)
  const [history, setHistory] = useState<any[]>([])
  const lastUpload = useRef<{ file: File; fileName: string } | null>(null)

  const loadHistory = useCallback(async () => {
    try { setHistory(await api<any[]>('/imports?take=12')) } catch { /* history is optional */ }
  }, [])
  useEffect(() => { void loadHistory() }, [loadHistory])

  const resetTransient = () => {
    setPreview(null); setResult(null); setError(''); setSelected(new Set()); setMapping({}); lastUpload.current = null
  }
  const changeKind = (next: ImportKind) => {
    if (next === kind) return
    setKind(next); setManual({}); setPasteText(''); setShowPaste(false); resetTransient()
  }
  const previewUpload = async (file: File, overrideMapping?: Record<string, string>) => {
    setBusy('preview'); setError(''); setResult(null)
    try {
      const form = new FormData()
      form.append('kind', kind)
      form.append('file', file)
      if (overrideMapping) form.append('mapping', JSON.stringify(overrideMapping))
      const data = await api<any>('/imports/preview', { method: 'POST', body: form })
      setPreview(data)
      setMapping(Object.fromEntries((data.columns || []).map((column: any) => [column.header, column.field || ''])))
      const ready = (data.rows || []).map((row: any, index: number) => row.status === 'ready' ? index : -1).filter((index: number) => index >= 0)
      setSelected(new Set(ready))
      lastUpload.current = { file, fileName: file.name }
    } catch (e: any) {
      setError(e.message || 'Dosya okunamadı.')
    } finally { setBusy('') }
  }
  const chooseFile = (file?: File | null) => {
    if (!file) return
    if (file.size > 4 * 1024 * 1024) { setError('Dosya en fazla 4 MB olabilir.'); return }
    void previewUpload(file)
  }
  const previewPasted = () => {
    const text = pasteText.trim()
    if (!text) { setError('Önce tablo başlığını ve satırları yapıştırın.'); return }
    const file = new File([`\uFEFF${text}`], `manuel-${kind}.csv`, { type: 'text/csv;charset=utf-8' })
    void previewUpload(file)
  }
  const applyMapping = () => {
    if (!lastUpload.current) return
    void previewUpload(lastUpload.current.file, mapping)
  }
  const downloadTemplate = async () => {
    setError('')
    try {
      const response = await fetch(`${API}/imports/template/${kind}`, { credentials: 'include' })
      if (!response.ok) throw new Error('Şablon indirilemedi.')
      const url = URL.createObjectURL(await response.blob())
      const link = document.createElement('a')
      link.href = url
      link.download = kind === 'customers' ? 'musteriler-sablonu.csv' : kind === 'vehicles' ? 'araclar-sablonu.csv' : 'stok-sablonu.csv'
      document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(url)
    } catch (e: any) { setError(e.message || 'Şablon indirilemedi.') }
  }
  const allReady = preview ? (preview.rows || []).map((row: any, index: number) => row.status === 'ready' ? index : -1).filter((index: number) => index >= 0) : []
  const toggleRow = (index: number) => setSelected(current => {
    const next = new Set(current)
    next.has(index) ? next.delete(index) : next.add(index)
    return next
  })
  const commitPreview = async () => {
    if (!preview) return
    const rows = (preview.rows || []).filter((row: any, index: number) => selected.has(index) && row.status === 'ready')
      .map((row: any) => ({ rowNumber: row.rowNumber, values: row.values }))
    if (!rows.length) { setError('Aktarılacak hazır satır seçin.'); return }
    setBusy('commit'); setError('')
    try {
      await act(async () => {
        const data = await api<any>('/imports/commit', json({ kind, fileName: preview.fileName, idempotencyKey: newImportKey(), rows }))
        setResult(data); setPreview(null); lastUpload.current = null
        setSelected(new Set()); await loadHistory()
        return data
      }, data => data?.failedCount ? `${data.createdCount} kayıt oluşturuldu, ${data.failedCount} satır aktarılamadı.` : `${data?.createdCount || 0} kayıt oluşturuldu.`)
    } finally { setBusy('') }
  }
  const saveManual = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const values = Object.fromEntries(Object.entries(manual).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value !== ''))
    if (!Object.keys(values).length) { setError('Kaydetmek için en az bir alan doldurun.'); return }
    setBusy('manual'); setError('')
    try {
      await act(async () => {
        try {
          const data = await api<any>('/imports/commit', json({ kind, fileName: 'Manuel giriş', idempotencyKey: newImportKey(), rows: [{ rowNumber: 1, values }] }))
          setResult(data); setManual({}); await loadHistory()
          return data
        } catch (e: any) {
          const detail = e?.body?.errors?.[0]?.message
          throw detail ? new Error(detail) : e
        }
      }, 'Kayıt eklendi.')
    } finally { setBusy('') }
  }
  const fields = importManualFields[kind]

  return <>
    <PageHeading eyebrow="HIZLI KAYIT" title="Veri aktarımı" description="Excel, CSV veya elle yazdığınız listeleri önizleyerek müşteri, araç ve stok kayıtlarına dönüştürün." action={<div className="heading-actions"><button type="button" className="button button-light" onClick={() => void downloadTemplate()}>↓ Şablon indir</button><button type="button" className="button button-light" onClick={() => { resetTransient(); setManual({}); setPasteText('') }}>↻ Temizle</button></div>} />
    <div className="import-tabs" role="tablist" aria-label="Aktarım türü">
      {kinds.map(value => <button key={value} type="button" role="tab" aria-selected={kind === value} className={kind === value ? 'selected' : ''} onClick={() => changeKind(value)}>{importKindLabels[value]}<small>{value === 'customers' ? 'Müşteri + araç' : value === 'vehicles' ? 'Mevcut müşteriye araç' : 'Parça ve stok'}</small></button>)}
      {!canUseInventory && <span className="import-plan-note">Stok aktarımı planınızda kapalı.</span>}
    </div>
    <div className="inline-note"><span>i</span>{importKindHelp[kind]} Dosyalar yalnızca aktarım sırasında okunur; yüklediğiniz dosya sunucuda saklanmaz.</div>
    {error && <div className="load-alert has-error"><span>{error}</span><button type="button" className="text-button" onClick={() => setError('')}>Kapat</button></div>}
    <div className="import-layout">
      <section className="panel import-upload-panel">
        <div className="panel-head"><div><h2>Dosyadan veya yapıştırarak aktar</h2><p>.xlsx, .csv, .tsv veya .txt · en fazla 4 MB ve 2.000 satır</p></div><span className="import-file-icon">⇧</span></div>
        <div className="import-upload-body">
          <label className={`import-dropzone ${busy === 'preview' ? 'busy' : ''}`}>
            <input type="file" accept=".xlsx,.xlsm,.csv,.tsv,.txt" onChange={event => { chooseFile(event.target.files?.[0]); event.target.value = '' }} />
            <span className="import-drop-icon">⇧</span>
            <b>{busy === 'preview' ? 'Dosya okunuyor…' : 'Dosya seçin veya sürükleyin'}</b>
            <small>Excel’de “Farklı Kaydet → .xlsx” veya “CSV UTF-8” seçeneğini kullanabilirsiniz.</small>
          </label>
          <div className="import-or"><span>veya</span></div>
          <button type="button" className="button button-light button-wide" onClick={() => setShowPaste(value => !value)}>{showPaste ? 'Yapıştırma alanını kapat' : 'Tabloyu yapıştır / elle yaz'}</button>
          {showPaste && <div className="import-paste">
            <p>Başlık satırını koruyun; sütunları virgül, noktalı virgül veya sekme ile ayırabilirsiniz.</p>
            <textarea value={pasteText} onChange={event => setPasteText(event.target.value)} rows={6} placeholder={kind === 'inventory' ? 'Stok kodu;Parça adı;Stok;Alış fiyatı;Satış fiyatı\nFRN-1;Fren balatası;5;850,00;1.250,00' : 'Ad;Soyad;Telefon;Plaka\nAyşe;Yılmaz;0532 000 00 00;34 ABC 123'} />
            <button type="button" className="button button-primary button-small" disabled={!pasteText.trim() || busy !== ''} onClick={previewPasted}>Önizle</button>
          </div>}
        </div>
      </section>
      <section className="panel import-manual-panel">
        <div className="panel-head"><div><h2>Tek kayıt ekle</h2><p>Hızlı kayıt için alanları doldurun.</p></div></div>
        <form className="modal-form import-manual-form" onSubmit={saveManual}>
          <div className="form-grid">{fields.map(field => <label key={field.key} className={field.wide ? 'span-two' : ''}><FieldLabel required={field.required}>{field.label}</FieldLabel><input type={field.type || 'text'} inputMode={field.inputMode} value={manual[field.key] || ''} onChange={event => setManual(current => ({ ...current, [field.key]: event.target.value }))} placeholder={field.placeholder} required={field.required} /></label>)}</div>
          <div className="import-manual-foot"><small>Kayıt, dosya önizlemesiyle aynı doğrulamalardan geçer.</small><button className="button button-primary" disabled={busy !== ''}>{busy === 'manual' ? 'Kaydediliyor…' : 'Kaydet'}</button></div>
        </form>
      </section>
    </div>
    {result && <section className={`panel import-result ${result.failedCount ? 'has-errors' : ''}`}>
      <div className="panel-head"><div><h2>{result.failedCount ? 'Aktarım tamamlandı, bazı satırlar aktarılamadı' : 'Aktarım tamamlandı'}</h2><p>{result.fileName} · {date(result.createdAt) === '-' ? 'az önce' : date(result.createdAt)}</p></div><button type="button" className="text-button" onClick={() => setResult(null)}>Kapat</button></div>
      <div className="import-result-stats"><div><small>Oluşturulan</small><b>{result.createdCount}</b></div><div><small>Bağlanan</small><b>{result.linkedCount}</b></div><div><small>Atlanan</small><b>{result.skippedCount}</b></div><div className={result.failedCount ? 'danger' : ''}><small>Başarısız</small><b>{result.failedCount}</b></div></div>
      {!!(result.rows || []).filter((row: any) => row.status === 'failed').length && <div className="import-error-list">{result.rows.filter((row: any) => row.status === 'failed').slice(0, 20).map((row: any) => <div key={row.rowNumber}><b>Satır {row.rowNumber}</b><span>{row.message}</span></div>)}</div>}
    </section>}
    {preview && <section className="panel import-preview-panel">
      <div className="panel-head"><div><h2>Önizleme · {preview.fileName}</h2><p>{preview.totalRows} satır · {preview.readyRows} hazır · {preview.skippedRows} atlanacak · {preview.errorRows} hatalı</p></div><div className="panel-head-actions"><button type="button" className="button button-light button-small" disabled={busy !== ''} onClick={() => void previewUpload(lastUpload.current?.file || new File([''], 'empty.csv'), mapping)}>Eşleştirmeyi uygula</button><button type="button" className="button button-primary button-small" disabled={busy !== '' || !selected.size} onClick={() => void commitPreview()}>{busy === 'commit' ? 'Aktarılıyor…' : `Seçilen ${selected.size} satırı aktar`}</button></div></div>
      <div className="import-mapping">{preview.columns.map((column: any) => <label key={column.header}><span>{column.header}</span><select value={mapping[column.header] || ''} onChange={event => setMapping(current => ({ ...current, [column.header]: event.target.value }))}><option value="">Yok say</option>{(preview.fields || []).map((field: any) => <option key={field.key} value={field.key}>{field.label}{field.required ? ' *' : ''}</option>)}</select></label>)}</div>
      <div className="import-select-bar"><label><input type="checkbox" checked={allReady.length > 0 && selected.size === allReady.length} onChange={event => setSelected(event.target.checked ? new Set(allReady) : new Set())} /> Tüm hazır satırları seç</label><span>{selected.size} / {preview.readyRows} seçili</span></div>
      <div className="table-scroll import-table-scroll"><table className="import-table"><thead><tr><th></th><th>SATIR</th><th>{kind === 'inventory' ? 'STOK' : 'KAYIT'}</th><th>DETAY</th><th>DURUM</th></tr></thead><tbody>{preview.rows.map((row: any, index: number) => <tr key={row.rowNumber} className={row.status === 'error' ? 'import-row-error' : row.status === 'skip' ? 'import-row-skip' : ''}>
        <td><input type="checkbox" checked={selected.has(index)} disabled={row.status !== 'ready'} onChange={() => toggleRow(index)} aria-label={`Satır ${row.rowNumber}`} /></td>
        <td className="mono">{row.rowNumber}</td>
        <td><b>{importRowSummary(kind, row)}</b>{kind === 'customers' && <small>{[row.values.companyName, row.values.phone].filter(Boolean).join(' · ')}</small>}</td>
        <td><div className="import-detail">{kind === 'customers' && <><span>{row.values.phone || 'Telefon yok'}</span><span>{row.values.email || 'E-posta yok'}</span><span>{row.values.plate || 'Araç yok'}</span></>}{kind === 'vehicles' && <><span>{row.values.customerName || row.values.customerPhone || row.values.customerEmail || 'Müşteri belirtilmedi'}</span><span>{[row.values.make, row.values.model, row.values.modelYear].filter(Boolean).join(' · ') || 'Araç bilgisi yok'}</span></>}{kind === 'inventory' && <><span>{row.values.sku}</span><span>{[row.values.size, row.values.unit].filter(Boolean).join(' · ') || 'Birim yok'}</span><span>{row.values.quantityOnHand || '0'} adet · {row.values.salePrice ? `${row.values.salePrice} TL` : 'Fiyat yok'}</span></>}</div>{(row.errors.length > 0 || row.warnings.length > 0) && <div className="import-row-messages">{row.errors.map((message: string) => <span className="import-row-message error" key={message}>{message}</span>)}{row.warnings.map((message: string) => <span className="import-row-message" key={message}>{message}</span>)}</div>}</td>
        <td><span className={`import-status ${row.status}`}>{importStatusLabels[row.status] || row.status}</span></td>
      </tr>)}</tbody></table></div>
    </section>}
    <section className="panel import-history-panel">
      <div className="panel-head"><div><h2>Son aktarımlar</h2><p>Bu işletmede yapılan içe aktarmaların özeti</p></div><button type="button" className="text-button" onClick={() => void loadHistory()}>Yenile</button></div>
      {history.length ? <div className="table-scroll"><table><thead><tr><th>TARİH</th><th>TÜR</th><th>DOSYA</th><th>SATIR</th><th>OLUŞTURULAN</th><th>ATLANAN</th><th>BAŞARISIZ</th></tr></thead><tbody>{history.map((batch: any) => <tr key={batch.id}><td>{date(batch.createdAt)}</td><td><b>{importKindLabels[batch.kind as ImportKind] || batch.kind}</b></td><td>{batch.fileName}</td><td>{batch.totalRows}</td><td>{batch.createdCount + batch.linkedCount}</td><td>{batch.skippedCount}</td><td className={batch.failedCount ? 'import-failed-cell' : ''}>{batch.failedCount}</td></tr>)}</tbody></table></div> : <Empty title="Henüz aktarım yapılmadı" body="İlk dosyanızı yükleyerek mevcut müşteri, araç veya stok listenizi içe aktarın." />}
    </section>
  </>
}

function CreateBusinessModal({ close, plans, onCreate }: { close: () => void; plans: PlatformPlan[]; onCreate: (payload: any) => Promise<boolean> }) {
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
    <div className="form-grid"><label>{billingCycle === 'Yearly' ? 'Yıllık' : 'Aylık'} uygulanacak ücret (₺)<input name="monthlyPrice" type="number" min="0" max={listPrice} step="0.01" value={periodPrice} onChange={e => setPeriodPrice(e.target.value)} /><small>Liste fiyatı {money(listPrice)} / {unit}. İndirim için daha düşük bir tutar girin.</small></label><label>Deneme süresi (gün)<input name="trialDays" type="number" min="0" max="365" defaultValue="30" /></label></div>
    <div className="inline-note"><span>i</span> {billingCycle === 'Yearly' ? 'Yıllık planda tek fatura 12 aylık dönemi kapsar; yenileme yıldönümünde yapılır.' : 'Aylık planda fatura her ayın 5’inde yenilenir.'} Özel indirim planın liste fiyatı üzerinden hesaplanır.</div>
    <div className="form-section-title section-gap"><span>03</span><div><b>İşletme sahibi</b><small>Parola otomatik üretilir ve şifreli kasada saklanır</small></div></div>
    <div className="form-grid"><label>Ad<input name="ownerFirstName" required maxLength={80} placeholder="İşletme sahibi adı" /></label><label>Soyad<input name="ownerLastName" required maxLength={80} placeholder="Soyadı" /></label><label className="span-two">E-posta<input name="ownerEmail" required type="email" placeholder="sahip@servis.com" autoComplete="off" /></label></div>
    {error && <div className="form-error" role="alert">{error}</div>}
    <div className="inline-note"><span>i</span> İşletme oluşturulduğunda sahip hesabı için güçlü bir geçici parola üretilir. Parolayı bu ekranda bir kez görürsünüz; daha sonra kullanıcı satırından yeniden görüntüleyebilirsiniz.</div>
    <div className="modal-actions"><button type="button" className="button button-light" onClick={close}>Vazgeç</button><button className="button button-primary" disabled={busy}>{busy ? 'Oluşturuluyor…' : 'İşletmeyi oluştur'}</button></div>
  </form></Modal>
}

function ChangePlanModal({ billing, close, onSubmit }: { billing: any; close: () => void; onSubmit: (code: string, cycle: string) => Promise<boolean> }) {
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

function AuditLogPanel({ businesses, initialTenantId, onClose }: { businesses: any[]; initialTenantId?: string; onClose: () => void }) {
  const [tenantId, setTenantId] = useState(initialTenantId || '')
  const [events, setEvents] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    setLoading(true); setError('')
    try {
      const query = new URLSearchParams({ limit: '200' })
      if (tenantId) query.set('tenantId', tenantId)
      setEvents(await api<any[]>(`/platform/audit?${query.toString()}`))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Denetim kayıtları yüklenemedi.')
      setEvents([])
    } finally { setLoading(false) }
  }, [tenantId])
  useEffect(() => { void load() }, [load])
  return <section className="panel audit-panel">
    <div className="panel-head"><div><h2>Denetim kaydı <span className="count-pill">{events.length}</span></h2><p>PostgreSQL AuditEvents tablosundaki son kritik işlemler</p></div><div className="panel-head-actions"><label className="audit-filter">İşletme<select value={tenantId} onChange={e => setTenantId(e.target.value)} aria-label="İşletmeye göre filtrele"><option value="">Tüm işletmeler</option>{businesses.map(business => <option key={business.id} value={business.id}>{business.name}</option>)}</select></label><button type="button" className="button button-light button-small" onClick={() => void load()} disabled={loading}>↻ Yenile</button><button type="button" className="button button-light button-small" onClick={onClose}>Kapat</button></div></div>
    <div className="audit-note"><span>i</span> Parola görüntüleme, destek girişi, plan değişikliği, iş emri durumu, iş emri bilgi ve kalem değişiklikleri ve müşteri/araç düzenlemeleri burada izlenir. Kayıtlar yalnızca platform sahibi tarafından görülebilir.</div>
    {error && <div className="form-error" role="alert">{error}</div>}
    {loading ? <div className="platform-loading">Denetim kayıtları yükleniyor…</div> : events.length ? <div className="table-scroll"><table className="responsive-table audit-table"><thead><tr><th>ZAMAN</th><th>İŞLETME</th><th>KULLANICI</th><th>KAYIT</th><th>ALAN</th><th>DEĞİŞİM</th><th>AÇIKLAMA</th></tr></thead><tbody>{events.map(event => <tr key={event.id}>
      <td data-label="Zaman">{date(event.changedAt)}</td>
      <td data-label="İşletme">{event.tenantName || 'Platform'}</td>
      <td data-label="Kullanıcı">{event.userName || 'Sistem'}</td>
      <td data-label="Kayıt"><div className="stack-cell"><b>{event.entityType}</b><small>{String(event.entityId || '').slice(0, 8)}</small></div></td>
      <td data-label="Alan">{event.fieldName || '—'}</td>
      <td data-label="Değişim"><div className="audit-change">{event.beforeValue && <small>{event.beforeValue}</small>}{event.beforeValue && <span>→</span>}<b>{event.afterValue || '—'}</b></div></td>
      <td data-label="Açıklama"><span className="audit-reason" title={event.reason || ''}>{event.reason || '—'}</span></td>
    </tr>)}</tbody></table></div> : <Empty title="Denetim kaydı bulunamadı" body="Seçili işletme için henüz kritik bir işlem kaydedilmedi." />}
  </section>
}

function PlatformPage({ act, session }: { act: Act; session: Session }) {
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
  const [auditOpen, setAuditOpen] = useState(false)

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
    setSelected(business)
    setUsers([])
    setUserError('')
    setModal('')
  }

  const showCredential = (title: string, person: any, password: string | null, message: string) => {
    setCredential({ title, ...person, password, message })
    setModal('credential')
  }

  const revealPassword = async (user: any) => {
    setBusy(true); setUserError('')
    try {
      const result = await api<any>(`/platform/users/${user.userId}/password/reveal`, { method: 'POST' })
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

  const supportLogin = async (user: any) => {
    if (!selected) return
    const ok = await act(() => api('/platform/users/' + user.userId + '/support-login', json({ tenantId: selected.id })))
    if (ok) window.location.assign('/')
  }

  const activeUsers = businesses.reduce((sum, business) => sum + Number(business.userCount || 0), 0)
  const trialCount = businesses.filter(business => business.subscription?.status === 'Trial').length

  return <>
    <PageHeading eyebrow="PLATFORM YÖNETİMİ" title="İşletme ve hesap yönetimi" description="Yeni işletmeleri siz açarsınız; geçici parolaları güvenli kanaldan iletebilir, gerektiğinde yeniden görüntüleyebilirsiniz." action={<div className="heading-actions"><button className="button button-light" onClick={() => setAuditOpen(open => !open)}><ClipboardList size={17} /> Denetim kaydı</button><button className="button button-light" onClick={() => void loadBusinesses()} disabled={loading}>↻ Yenile</button><button className="button button-primary" onClick={() => { setCredential(null); setModal('business') }}>＋ İşletme oluştur</button></div>} />
    {loadError && <div className="form-error" role="alert">{loadError}</div>}
    <div className="stats-grid stats-three">
      <StatCard label="İşletme" value={businesses.length} delta="Platforma bağlı servisler" icon="⌂" tone="blue" />
      <StatCard label="Kullanıcı" value={activeUsers} delta="Etkin işletme üyelikleri" icon="♙" tone="green" />
      <StatCard label="Deneme süresi" value={trialCount} delta="Trial aboneliği olanlar" icon="◷" tone="amber" />
    </div>
    <div className="platform-grid">
      <section className="panel platform-businesses">
        <div className="panel-head"><div><h2>İşletmeler <span className="count-pill">{businesses.length}</span></h2><p>Servis hesapları ve sahipleri</p></div></div>
        {loading ? <div className="platform-loading">İşletmeler yükleniyor…</div> : businesses.length ? <div className="platform-business-list">
          {businesses.map(business => <button type="button" key={business.id} className={`platform-business-row${selected?.id === business.id ? ' selected' : ''}`} onClick={() => openBusiness(business)}>
            <span className="platform-business-avatar">{business.name.slice(0, 1).toUpperCase()}</span>
            <span className="platform-business-copy"><b>{business.name}</b><small>{business.ownerName || 'Sahip atanmadı'} · {business.ownerEmail || '—'}</small><small>{business.city}{business.district ? ` / ${business.district}` : ''} · {business.userCount} kullanıcı</small><small>{business.subscription?.planName || 'Plan seçilmedi'} · {money(business.subscription?.periodPrice ?? business.subscription?.monthlyPrice)}/{cycleUnit(business.subscription?.billingCycle)}{business.subscription?.baseMonthlyPrice > business.subscription?.monthlyPrice ? ` · liste ${money(business.subscription.baseMonthlyPrice)}` : ''}</small></span>
            <span className={`platform-subscription ${String(business.subscription?.status || '').toLowerCase()}`}>{business.subscription?.status === 'Active' ? 'Aktif' : business.subscription?.status === 'Trial' ? 'Deneme' : business.subscription?.status === 'ReadOnly' ? 'Salt okunur' : 'Abonelik yok'}</span>
          </button>)}
        </div> : <Empty title="Henüz işletme yok" body="İlk servis hesabını oluşturarak platformu kullanmaya başlayın." />}
      </section>
      <section className="panel platform-users">
        {!selected ? <Empty title="Bir işletme seçin" body="Kullanıcıları, parola işlemlerini ve destek girişini görmek için soldaki listeden bir işletme seçin." /> : <>
          <div className="panel-head"><div><h2>{selected.name} <span className="count-pill">{users.length}</span></h2><p>{selected.ownerEmail || 'Sahip e-postası yok'} · {selected.slug}</p></div><button className="button button-primary button-small" onClick={() => { setCredential(null); setModal('user') }}>＋ Kullanıcı ekle</button></div>
          <div className="platform-security-note"><span>⌘</span><p>Parola görüntüleme varsayılan olarak kapalıdır; gerektiğinde sıfırlama akışını kullanın. MFA sıfırlama ve destek girişi dahil tüm kritik işlemler denetim kaydına yazılır. Destek girişi işletme sahibinin hesabına erişir; işiniz bitince çıkış yapın.</p></div>
          {userError && <div className="form-error" role="alert">{userError}</div>}
          {usersLoading ? <div className="platform-loading">Kullanıcılar yükleniyor…</div> : users.length ? <div className="table-scroll"><table className="responsive-table platform-users-table"><thead><tr><th>KULLANICI</th><th>YETKİ</th><th>MESLEK</th><th>PAROLA</th><th>İŞLEM</th></tr></thead><tbody>{users.map(user => <tr key={user.userId}>
            <td data-label="Kullanıcı"><div className="person-cell"><div className="person-avatar">{user.displayName.slice(0, 1)}</div><div><b>{user.displayName}</b><small>{user.email}{user.isPlatformOwner ? ' · Platform sahibi' : ''}</small></div></div></td>
            <td data-label="Yetki"><span className={`role-chip role-${String(user.role).toLowerCase()}`}>{roleLabels[user.role] || user.role}</span></td>
            <td data-label="Meslek">{user.jobTitle ? jobTitleLabels[user.jobTitle] || user.jobTitle : '—'}</td>
            <td data-label="Güvenlik"><div className="security-flags"><span className={`stock-state ${user.mfaEnabled ? 'stock-ok' : 'stock-low'}`}><i />{user.mfaEnabled ? 'MFA açık' : 'MFA kapalı'}</span>{user.lockedUntil && new Date(user.lockedUntil).getTime() > Date.now() && <span className="stock-state stock-low"><i />Kilitli</span>}{user.hasStoredPassword ? <span className="stock-state stock-ok"><i />Parola kasada</span> : <span className="stock-state stock-low"><i />Parola yok</span>}</div></td>
            <td data-label="İşlem"><div className="platform-row-actions">
              {user.passwordRevealEnabled === true && <button type="button" className="button button-light button-small" disabled={busy || !user.hasStoredPassword} onClick={() => void revealPassword(user)}>Parolayı göster</button>}
              <button type="button" className="button button-light button-small" disabled={busy} onClick={() => setConfirmRequest({ title: 'Parola sıfırlansın mı?', body: `${user.displayName} için yeni bir geçici parola üretilecek ve açık oturumları kapatılacak. Yeni parolayı güvenli bir kanaldan iletin.`, confirmLabel: 'Parolayı sıfırla', run: () => resetPassword(user) })}>Sıfırla</button>
              {(user.mfaEnabled || user.lockedUntil) && <button type="button" className="button button-light button-small" disabled={busy} onClick={() => setConfirmRequest({ title: 'MFA sıfırlansın mı?', body: `${user.displayName} için authenticator kaydı ve varsa hesap kilidi kaldırılacak. Kullanıcı bir sonraki girişinde MFA’yı yeniden kuracak.`, confirmLabel: 'MFA’yı sıfırla', run: () => resetMfa(user) })}>MFA sıfırla</button>}
              {!user.isPlatformOwner && <button type="button" className="button button-primary button-small" disabled={busy || !user.isActive} onClick={() => setConfirmRequest({ title: 'Destek girişi yapılsın mı?', body: `${selected.name} işletmesine ${user.displayName} hesabıyla destek girişi yapılacak. Bu işlem denetim kaydına yazılır; işiniz bitince çıkış yapın.`, confirmLabel: 'Destek girişi yap', run: () => supportLogin(user) })}>Destek girişi</button>}
            </div></td>
          </tr>)}</tbody></table></div> : <Empty title="Bu işletmede kullanıcı yok" body="İşletme sahibi veya ekip üyesi ekleyin." />}
        </>}
      </section>
    </div>
    {auditOpen && <AuditLogPanel businesses={businesses} initialTenantId={selected?.id} onClose={() => setAuditOpen(false)} />}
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
    {confirmRequest && <ConfirmModal request={confirmRequest} close={() => setConfirmRequest(null)} />}
  </>
}

function OrderTable({ orders, onOpen, compact = false, emptyTitle = 'Gösterilecek iş emri yok', emptyBody = 'Yeni bir iş emri oluşturarak servis akışını başlatın.' }: { orders: any[]; onOpen: (id: string) => void; compact?: boolean; emptyTitle?: string; emptyBody?: string }) {
  if (!orders.length) return <Empty title={emptyTitle} body={emptyBody} />
  return <div className="table-scroll"><table className="responsive-table orders-table"><thead><tr><th>İŞ EMRİ</th><th>MÜŞTERİ / ARAÇ</th><th>GELİŞ TARİHİ</th><th>DURUM</th><th>{compact ? 'TUTAR' : 'TOPLAM'}</th><th></th></tr></thead><tbody>{orders.map(o => <tr key={o.id} onClick={() => onOpen(o.id)} className="click-row"><td data-label="İş emri"><b className="order-number">{o.number}</b></td><td data-label="Müşteri / araç"><div className="stack-cell"><b>{o.customer?.name || o.customer}</b><small>{o.vehicle?.plate || o.plate}{o.vehicle?.make ? ` · ${o.vehicle.make} ${o.vehicle.model || ''}` : ''}</small></div></td><td data-label="Geliş tarihi">{date(o.openedAt)}</td><td data-label="Durum"><StatusBadge value={o.status} stockWaiting={Boolean(o.stockShortages?.length)} /></td><td data-label={compact ? 'Tutar' : 'Toplam'} className="amount-cell">{money(o.total)}</td><td data-label="İşlem"><button className="row-more" onClick={e => { e.stopPropagation(); onOpen(o.id) }}>···</button></td></tr>)}</tbody></table></div>
}

function NewOrderModal({ close, customers, parts, onSubmit }: { close: () => void; customers: any[]; parts: any[]; onSubmit: (e: FormEvent<HTMLFormElement>) => void }) {
  const [mode, setMode] = useState('existing'); const [lineType, setLineType] = useState('Labor')
  return <Modal title="Yeni iş emri" close={close} wide><form className="modal-form" onSubmit={onSubmit}>
    <div className="form-section-title"><span>01</span><div><b>Müşteri ve araç</b><small>Araç kabul bilgilerini girin</small></div></div>
    <div className="segmented"><button type="button" className={mode === 'existing' ? 'selected' : ''} onClick={() => setMode('existing')}>Kayıtlı müşteri</button><button type="button" className={mode === 'new' ? 'selected' : ''} onClick={() => setMode('new')}>Yeni müşteri</button></div>
    {mode === 'existing' ? <label>Müşteri<select name="customerId" required defaultValue=""><option value="" disabled>Müşteri seçin</option>{customers.map(c => <option key={c.id} value={c.id}>{c.name} · {c.phone || 'telefon yok'}</option>)}</select></label> : <div className="form-grid"><label>Ad<input name="customerFirstName" required placeholder="Müşteri adı" /></label><label>Soyad<input name="customerLastName" placeholder="Soyadı" /></label><label>Telefon<input name="phone" placeholder="05xx xxx xx xx" /></label><label>E-posta<input name="email" type="email" placeholder="ornek@eposta.com" /></label></div>}
    <div className="form-grid"><label>Plaka<input name="plate" required placeholder="34 ABC 123" /></label><label>Şasi no (VIN)<input name="vin" placeholder="İsteğe bağlı" /></label><label>Marka<input name="make" placeholder="Örn. Renault" /></label><label>Model<input name="model" placeholder="Örn. Clio" /></label><label>Model yılı<input name="modelYear" type="number" min="1950" max="2035" placeholder="2022" /></label><label>Kilometre<input name="mileage" type="number" min="0" placeholder="128.500" /></label></div>
    <div className="form-grid"><label className="span-two">Müşteri şikâyeti<input name="complaint" placeholder="Araç kabulünde aktarılan şikâyet" /></label><label className="span-two">Hasar / kabul notu<input name="damage" placeholder="Görülen hasar ve teslim alınan eşyalar" /></label><label className="span-two">Servis içi not <span className="optional">Müşteriye gösterilmez</span><input name="internalNotes" placeholder="Usta veya servis ekibi için" /></label></div>
    <div className="form-section-title section-gap"><span>02</span><div><b>İlk iş kalemi</b><small>Teklif ve tahmini tutar</small></div></div>
    <div className="form-grid"><label>İşlem türü<select name="lineType" value={lineType} onChange={e => setLineType(e.target.value)}><option value="Labor">İşçilik</option><option value="Part">Parça</option></select></label>{lineType === 'Part' && <label>Stoktan parça<select name="partId" defaultValue=""><option value="">Parça seçin</option>{parts.map(p => <option key={p.id} value={p.id}>{partOptionLabel(p)}</option>)}</select></label>}<label className="span-two">Açıklama<input name="lineDescription" required placeholder="Örn. Periyodik bakım" /></label><label>Miktar<StepperInput name="quantity" label="Miktar" min={1} initial={1} step={1} /></label><label>Birim fiyat (₺)<StepperInput name="unitPrice" label="Birim fiyat" min={0} initial={0} step={100} /></label></div>
    <div className="modal-actions"><button type="button" className="button button-light" onClick={close}>Vazgeç</button><button className="button button-primary">İş emri oluştur <span>→</span></button></div>
  </form></Modal>
}
function QuickIntakeModal({ close, customers, vehicles, parts, technicians, canOverrideMileage, canUseInventory, autoAssignee, onSubmit }: { close: () => void; customers: any[]; vehicles: any[]; parts: any[]; technicians: any[]; canOverrideMileage: boolean; canUseInventory: boolean; autoAssignee?: { userId: string; displayName: string } | null; onSubmit: (e: FormEvent<HTMLFormElement>, idempotencyKey: string) => Promise<boolean> }) {
  const [step, setStep] = useState(1)
  const [plate, setPlate] = useState('')
  const [customerId, setCustomerId] = useState('')
  const [customerPick, setCustomerPick] = useState(false)
  const [forceNewCustomer, setForceNewCustomer] = useState(false)
  const [newFirstName, setNewFirstName] = useState('')
  const [newPhone, setNewPhone] = useState('')
  const [newEmail, setNewEmail] = useState('')
  const [showVehicleDetails, setShowVehicleDetails] = useState(false)
  const [showOptional, setShowOptional] = useState(false)
  const [lineType, setLineType] = useState('Labor')
  const [selectedPartId, setSelectedPartId] = useState('')
  const [complaint, setComplaint] = useState('')
  const [lineDescription, setLineDescription] = useState('')
  const [busy, setBusy] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const selectedPart = parts.find(p => p.id === selectedPartId)
  const submission = useRef({ signature: '', key: '' })
  const normalizedPlate = plate.replace(/\s+/g, '').toLocaleUpperCase('tr-TR')
  const matchedVehicle = normalizedPlate.length >= 4
    ? vehicles.find(v => String(v.plate || '').replace(/\s+/g, '').toLocaleUpperCase('tr-TR') === normalizedPlate)
    : undefined
  const matchedCustomer = matchedVehicle ? customers.find(c => c.id === matchedVehicle.customerId) : undefined
  const automaticCustomerId = !forceNewCustomer && matchedCustomer ? matchedVehicle?.customerId || '' : ''
  const effectiveCustomerId = customerId || automaticCustomerId
  const selectedCustomer = customers.find(c => c.id === effectiveCustomerId)
  const customerMode = effectiveCustomerId ? 'existing' : 'new'
  useEffect(() => { setCustomerId(''); setForceNewCustomer(false); setCustomerPick(false) }, [normalizedPlate])
  const normalizedPhone = newPhone.replace(/\D/g, '')
  const normalizedEmail = newEmail.trim().toLowerCase()
  const possibleDuplicates = customerMode === 'new' ? customers.filter(c =>
    (normalizedPhone.length >= 7 && String(c.phone || '').replace(/\D/g, '') === normalizedPhone) ||
    (normalizedEmail.includes('@') && String(c.email || '').trim().toLowerCase() === normalizedEmail)
  ) : []
  const submitForm = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (busy) return
    setSubmitError('')
    const fields: string[] = []
    new FormData(e.currentTarget).forEach((value, name) => fields.push(`${name}:${value instanceof File ? `${value.name}:${value.size}:${value.lastModified}` : String(value)}`))
    const signature = JSON.stringify(fields)
    if (submission.current.signature !== signature) submission.current = { signature, key: crypto.randomUUID() }
    setBusy(true)
    try {
      const succeeded = await onSubmit(e, submission.current.key)
      if (!succeeded) setSubmitError('Kayıt tamamlanamadı. Bilgileri kontrol edip tekrar deneyin; formunuz korunuyor.')
    } catch (error) { setSubmitError(error instanceof Error ? error.message : 'Kayıt tamamlanamadı. Formunuz korunuyor.') }
    finally { setBusy(false) }
  }
  const goNext = () => {
    setSubmitError('')
    if (step === 1) {
      if (normalizedPlate.length < 4) { setSubmitError('Geçerli bir plaka girin.'); return }
      if (!effectiveCustomerId && !newFirstName.trim()) { setSubmitError('Müşteri adı girin veya kayıtlı bir müşteri seçin.'); return }
    }
    setStep(current => Math.min(3, current + 1))
  }
  const stepNames = ['Araç & müşteri', 'Kabul bilgileri', 'İş emri']
  const presets = [['Periyodik bakım', 'Periyodik bakım talebi', 'Periyodik bakım işçiliği'], ['Arıza tespiti', 'Arıza tespiti talebi', 'Arıza tespit işçiliği'], ['Fren', 'Fren sistemi kontrolü / onarımı', 'Fren sistemi işçiliği'], ['Lastik', 'Lastik ve basınç kontrolü', 'Lastik işçiliği']]
  return <Modal title="Yeni iş emri" close={close} wide><form className="modal-form intake-form intake-wizard" onSubmit={e => void submitForm(e)} onKeyDown={event => {
    if (event.key !== 'Enter' || step === 3) return
    const tag = (event.target as HTMLElement).tagName
    if (tag === 'TEXTAREA' || tag === 'BUTTON' || tag === 'SELECT') return
    event.preventDefault()
    goNext()
  }}>
    <input type="hidden" name="customerMode" value={customerMode} />
    <input type="hidden" name="vehicleMode" value="new" />
    {effectiveCustomerId && <input type="hidden" name="customerId" value={effectiveCustomerId} />}
    <div className="intake-wizard-head">
      {[1, 2, 3].map(number => <button type="button" key={number} className={`intake-wizard-step ${step === number ? 'active' : ''} ${step > number ? 'done' : ''}`} disabled={number >= step} onClick={() => setStep(number)}>
        <span>{step > number ? '✓' : number}</span><b>{stepNames[number - 1]}</b>
      </button>)}
    </div>
    <div className="intake-wizard-progress"><i style={{ width: `${((step - 1) / 2) * 100}%` }} /></div>

    <section className={`intake-step ${step === 1 ? 'active' : ''}`}>
      <div className="intake-step-title"><span>01</span><div><b>Araç ve müşteri</b><small>Plakayı yazın; kayıtlı araç ve müşteri otomatik önerilir.</small></div></div>
      <label className="intake-plate-field">Plaka
        <input className="quick-plate-input" name="plate" value={plate} onChange={e => setPlate(e.target.value.toLocaleUpperCase('tr-TR'))} required maxLength={20} placeholder="34 ABC 123" autoFocus autoComplete="off" />
      </label>
      {matchedVehicle
        ? <div className="intake-match"><Check size={17} /><div><b>Kayıtlı araç bulundu</b><small>{matchedVehicle.plate} · {[matchedVehicle.make, matchedVehicle.model].filter(Boolean).join(' ') || 'araç bilgisi yok'}</small></div></div>
        : normalizedPlate.length >= 4 ? <div className="intake-match is-new"><CarFront size={17} /><div><b>Yeni plaka</b><small>Araç kaydı kabul sırasında oluşturulur.</small></div></div> : null}
      <div className="intake-customer-block">
        <div className="intake-block-head"><b>Müşteri</b><span className={`intake-chip ${effectiveCustomerId ? 'existing' : 'new'}`}>{effectiveCustomerId ? 'Kayıtlı müşteri' : 'Yeni müşteri'}</span></div>
        {effectiveCustomerId ? <>
          <div className="intake-selected-customer">
            <div className="person-avatar">{String(selectedCustomer?.name || '?').slice(0, 1)}</div>
            <div><b>{selectedCustomer?.name}</b><small>{[selectedCustomer?.phone, selectedCustomer?.email].filter(Boolean).join(' · ') || 'İletişim bilgisi yok'}</small></div>
            <button type="button" className="text-button" onClick={() => setCustomerPick(value => !value)}>{customerPick ? 'Kapat' : 'Değiştir'}</button>
          </div>
          {customerPick && <label>Kayıtlı müşteri<select value={effectiveCustomerId} onChange={e => { setCustomerId(e.target.value); setForceNewCustomer(false) }}><option value="">Müşteri seçin</option>{customers.map(c => <option key={c.id} value={c.id}>{c.name} · {c.phone || 'telefon yok'}</option>)}</select></label>}
          <button type="button" className="text-button" onClick={() => { setForceNewCustomer(true); setCustomerId(''); setCustomerPick(false) }}>Bu araç için yeni müşteri oluştur</button>
        </> : <div className="form-grid">
          <label>Ad<input name="customerFirstName" value={newFirstName} onChange={e => setNewFirstName(e.target.value)} required placeholder="Müşteri adı" /></label>
          <label>Soyad<input name="customerLastName" placeholder="Soyadı" /></label>
          <label>Telefon<input name="phone" value={newPhone} onChange={e => setNewPhone(e.target.value)} placeholder="05xx xxx xx xx" /></label>
          <label>E-posta<input name="email" type="email" value={newEmail} onChange={e => setNewEmail(e.target.value)} placeholder="ornek@servis.com" /></label>
          {possibleDuplicates.length > 0 && <div className="duplicate-suggestions span-two" role="status"><b>Benzer müşteri kayıtları bulundu</b><small>Aynı telefon veya e-posta kullanılıyor. İsterseniz mevcut kaydı seçin; hiçbir kayıt otomatik birleştirilmez.</small>{possibleDuplicates.map(c => <button type="button" key={c.id} className="button button-light button-small" onClick={() => { setCustomerId(c.id); setForceNewCustomer(false); setCustomerPick(false) }}>{c.name}{c.phone ? ` · ${c.phone}` : ''} — mevcut müşteriyi kullan</button>)}</div>}
        </div>}
      </div>
      <button type="button" className="intake-more-toggle" onClick={() => setShowVehicleDetails(value => !value)}>{showVehicleDetails ? '− Araç bilgilerini gizle' : '＋ VIN, marka, model ve yıl ekle'}</button>
      {showVehicleDetails && <div className="form-grid"><label>Şasi no (VIN)<input name="vin" placeholder="İsteğe bağlı" /></label><label>Marka<input name="make" placeholder="Örn. Renault" /></label><label>Model<input name="model" placeholder="Örn. Clio" /></label><label>Model yılı<input name="modelYear" type="number" min="1950" max="2035" placeholder="2022" /></label></div>}
    </section>

    <section className={`intake-step ${step === 2 ? 'active' : ''}`}>
      <div className="intake-step-title"><span>02</span><div><b>Kabul bilgileri</b><small>Şikâyeti ve ilk izlenimi kaydedin; hepsi sonradan düzenlenebilir.</small></div></div>
      <div className="form-grid">
        <label>Kilometre<input name="mileage" type="number" min="0" step="1" placeholder="128500" /></label>
        {canOverrideMileage && <label>Kilometre düzeltme gerekçesi<input name="mileageOverrideReason" maxLength={500} placeholder="Örn. sayaç değiştirildi" /><small className="field-hint">Yalnızca önceki kayıttan düşükse gerekir.</small></label>}
      </div>
      <div className="preset-list">{presets.map(([label, issue, line]) => <button type="button" key={label} className={`preset-chip ${lineDescription === line ? 'selected' : ''}`} onClick={() => { setComplaint(issue); setLineDescription(line); setLineType('Labor') }}><Wrench size={15} />{label}</button>)}</div>
      <label>Müşteri şikâyeti<textarea name="complaint" rows={2} value={complaint} onChange={e => setComplaint(e.target.value)} placeholder="Araç kabulünde aktarılan şikâyet" /></label>
      <button type="button" className="intake-more-toggle" onClick={() => setShowOptional(value => !value)}>{showOptional ? '− İsteğe bağlı alanları gizle' : '＋ Hasar notu, servis içi not ve fotoğraf ekle'}</button>
      {showOptional && <div className="form-grid">
        <label className="span-two">Hasar / kabul notu<input name="damage" placeholder="Görülen hasar ve teslim alınan eşyalar" /></label>
        <label className="span-two">Servis içi not <span className="optional">Müşteriye gösterilmez</span><input name="internalNotes" placeholder="Usta veya servis ekibi için" /></label>
        <div className="span-two upload-field"><span className="upload-field-title">İlk durum fotoğrafları <span className="optional">İsteğe bağlı</span></span><FilePicker name="intakePhotos" accept="image/jpeg,image/png,image/webp" multiple hint="JPG, PNG veya WEBP · birden fazla seçebilirsiniz" /><small>Fotoğraflar başlangıçta servis içinde kalır; araç sahibiyle paylaşım daha sonra seçilir.</small></div>
      </div>}
    </section>

    <section className={`intake-step ${step === 3 ? 'active' : ''}`}>
      <div className="intake-step-title"><span>03</span><div><b>İş emri ve usta</b><small>{autoAssignee ? 'Tek kullanıcılı pakette işler otomatik olarak hesabınıza atanır.' : 'İlk kalemi ve sorumlu ustayı belirleyin.'}</small></div></div>
      <div className="form-grid">
        {autoAssignee ? <>
          <input type="hidden" name="assignedUserId" value={autoAssignee.userId} />
          <div className="auto-assignee span-two"><span className="field-label">Usta ataması</span><b>{autoAssignee.displayName}</b><small>Bu hesap tek kullanıcılı olduğu için iş emri otomatik olarak size atanır.</small></div>
        </> : <label className="span-two">Usta ataması<select name="assignedUserId" defaultValue=""><option value="">Henüz atanmadı</option>{technicians.map(t => <option key={t.userId} value={t.userId}>{t.displayName}</option>)}</select></label>}
      </div>
      <div className="intake-line-card">
        <div className="intake-block-head"><b>İlk kalem</b><div className="segmented"><button type="button" className={lineType === 'Labor' ? 'selected' : ''} onClick={() => { setLineType('Labor'); setSelectedPartId(''); setLineDescription('') }}>İşçilik</button><button type="button" className={lineType === 'Part' ? 'selected' : ''} onClick={() => setLineType('Part')}>Parça</button></div></div>
        <input type="hidden" name="lineType" value={lineType} />
        <div className="form-grid">
          {lineType === 'Part' && canUseInventory && <label className="span-two">Stoktan parça<select name="partId" value={selectedPartId} onChange={e => { const id = e.target.value; setSelectedPartId(id); const part = parts.find(p => p.id === id); setLineDescription(part ? partDisplayName(part) : '') }} required><option value="">Parça seçin</option>{parts.map(p => <option key={p.id} value={p.id}>{partOptionLabel(p)}</option>)}</select></label>}
          {lineType === 'Part' && !canUseInventory && <label className="span-two">Değişen parça adı<input name="lineDescription" value={lineDescription} onChange={e => setLineDescription(e.target.value)} required placeholder="Örn. Ön fren balatası" /></label>}
          {lineType === 'Labor' && <label className="span-two">İşçilik açıklaması<input name="lineDescription" value={lineDescription} onChange={e => setLineDescription(e.target.value)} required placeholder="Örn. Periyodik bakım işçiliği" /></label>}
          {lineType === 'Part' && canUseInventory && <label className="span-two">Açıklama<input name="lineDescription" value={lineDescription} onChange={e => setLineDescription(e.target.value)} required placeholder="Parça açıklaması" /></label>}
          {lineType === 'Part' && !canUseInventory && <div className="span-two stock-pick-note">Bu planda stok takibi kapalı. Parçayı elle yazabilirsiniz; stok düşümü yapılmaz.</div>}
          <label>Miktar{selectedPart && isPackageUnit(selectedPart.unit) ? ` (${selectedPart.unit})` : ''}<StepperInput name="quantity" label="Miktar" min={1} initial={1} step={1} /></label>
          <label>Birim fiyat (₺)<StepperInput name="unitPrice" label="Birim fiyat" min={0} initial={0} step={100} /></label>
          {lineType === 'Part' && selectedPart && isPackageUnit(selectedPart.unit) && selectedPart.unitsPerPackage && <div className="span-two stock-pick-note">1 {selectedPart.unit} = {qty(selectedPart.unitsPerPackage)} adet. Stokta {qty(selectedPart.quantityOnHand)} {selectedPart.unit} var; miktarı {selectedPart.unit} cinsinden girin.</div>}
        </div>
      </div>
      <div className="intake-summary">
        <div><small>Araç</small><b>{normalizedPlate || 'Plaka girilmedi'}</b></div>
        <div><small>Müşteri</small><b>{selectedCustomer?.name || newFirstName || 'Yeni müşteri'}</b></div>
        <div><small>Şikâyet</small><b>{complaint || 'Belirtilmedi'}</b></div>
      </div>
    </section>

    {submitError && <div className="form-error" role="alert">{submitError}</div>}
    <div className="intake-wizard-actions">
      <button type="button" className="button button-light" disabled={busy} onClick={() => step === 1 ? close() : setStep(step - 1)}>{step === 1 ? 'Vazgeç' : '← Geri'}</button>
      <span className="intake-wizard-hint">{step === 1 ? 'Plaka yeterli; geri kalanı isteğe bağlı.' : step === 2 ? 'Şikâyet ve fotoğraflar sonradan da eklenebilir.' : 'İlk kalemi şimdi ekleyin veya sonra düzenleyin.'}</span>
      {step < 3
        ? <button type="button" className="button button-primary" onClick={goNext}>Devam →</button>
        : <button className="button button-primary" disabled={busy}><CarFront size={17} /> {busy ? 'Kaydediliyor…' : 'İş emrini aç'}</button>}
    </div>
  </form></Modal>
}

function InstantIntakeModal({ close, act, onCreated, vehicles, customers }: { close: () => void; act: Act; onCreated: () => void; vehicles: any[]; customers: any[] }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<any>(null)
  const [formKey, setFormKey] = useState(0)
  const [plate, setPlate] = useState('')
  const [showDetails, setShowDetails] = useState(false)
  const normalizedPlate = plate.replace(/\s+/g, '').toLocaleUpperCase('tr-TR')
  const matchedVehicle = normalizedPlate.length >= 4
    ? vehicles.find(v => String(v.plate || '').replace(/\s+/g, '').toLocaleUpperCase('tr-TR') === normalizedPlate)
    : undefined
  const matchedCustomer = matchedVehicle ? customers.find(c => c.id === matchedVehicle.customerId) : undefined
  const claimUrl = result?.claimToken
    ? `${window.location.origin}/?portalInvite=${encodeURIComponent(result.claimToken)}${result.customerEmail ? `&email=${encodeURIComponent(result.customerEmail)}` : ''}`
    : ''
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (busy) return
    setBusy(true); setError('')
    const form = e.currentTarget
    const f = new FormData(form)
    let created: any = null
    try {
      const saved = await act(async () => {
        created = await api('/work-orders/quick-intake', json({
          plate: f.get('plate'), vin: f.get('vin'), make: f.get('make'), model: f.get('model'),
          modelYear: f.get('modelYear') ? Number(f.get('modelYear')) : null,
          mileage: f.get('mileage') ? Number(f.get('mileage')) : null,
          complaint: f.get('complaint'), customerName: f.get('customerName'), phone: f.get('phone'), email: f.get('email'),
          internalNotes: f.get('internalNotes'), createClaimLink: f.get('createClaimLink') === 'on'
        }))
      }, 'Plaka ile iş emri açıldı.')
      if (!saved || !created) return
      setResult(created)
      onCreated()
      const photos = f.getAll('photos').filter((x): x is File => x instanceof File && x.size > 0)
      for (const file of photos) {
        const query = new URLSearchParams({ fileName: file.name, category: 'VehiclePhoto', sharedWithOwner: 'false' })
        const response = await fetch(`${API}/work-orders/${created.id}/documents?${query}`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': file.type, ...csrfHeaders('POST') }, body: file })
        if (!response.ok) throw new Error(`${file.name} yüklenemedi; iş emri ve bağlantı yine de oluşturuldu.`)
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Hızlı kabul tamamlanamadı.') }
    finally { setBusy(false) }
  }
  if (result) return <Modal title={`${result.number} açıldı`} close={close} insetFeedback><div className="instant-result">
    <div className="instant-result-head"><span className="instant-result-icon"><Check size={22} /></span><div><b>{result.plate} kabul edildi</b><small>İş emri {result.number} · İlk durum: Kabul edildi</small></div></div>
    {claimUrl ? <>
      <div className="claim-link-panel">
        <div><span className="subtle-label">ARAÇ SAHİBİ BAĞLANTISI</span><p>Bu bağlantı 7 gün geçerlidir ve tek kullanımlıdır. Araç sahibi hesap açarak aracı ve servis geçmişini sahiplenebilir; müşteri kaydındaki ad soyad ve e-posta bilgileri hesabıyla güncellenir.</p></div>
        <code>{claimUrl}</code>
        <div className="claim-link-actions"><CopyButton value={claimUrl} label="Bağlantıyı kopyala" copiedLabel="Bağlantı kopyalandı ✓" className="button button-primary" />{result.claimEmailRequired && <small>Bağlantı {result.customerEmail} e-postasına bağlı. Araç sahibi bu e-postayla giriş yapmalıdır.</small>}</div>
      </div>
      <div className="inline-note"><span>i</span> Bağlantıyı SMS, e-posta veya yazdırarak güvenli bir kanaldan iletin. Aynı bağlantıyı iş emri detayından yeniden oluşturabilirsiniz.</div>
    </> : <div className="inline-note"><span>i</span> Bu kabulde araç sahibi bağlantısı oluşturulmadı. İş emri detayından daha sonra oluşturabilirsiniz.</div>}
    {error && <div className="form-error" role="alert">{error}</div>}
    <div className="modal-actions"><button type="button" className="button button-light" onClick={() => { setResult(null); setError(''); setPlate(''); setShowDetails(false); setFormKey(key => key + 1) }}>Yeni hızlı kabul</button><button type="button" className="button button-primary" onClick={close}>İş emirlerine dön</button></div>
  </div></Modal>
  return <Modal title="Plaka ile hızlı kabul" close={close} wide><form key={formKey} className="modal-form" onSubmit={e => void submit(e)}>
    <div className="quick-intake-hero">
      <label className="quick-plate-label">Plaka
        <input className="quick-plate-input" name="plate" value={plate} onChange={e => setPlate(e.target.value.toLocaleUpperCase('tr-TR'))} required maxLength={20} placeholder="34 ABC 123" autoFocus autoComplete="off" />
      </label>
      {matchedVehicle ? <div className="quick-match"><Check size={17} /><div><b>Kayıtlı araç bulundu{matchedCustomer ? ` · son müşteri ${matchedCustomer.name}` : ''}</b><small>{matchedVehicle.plate} · {[matchedVehicle.make, matchedVehicle.model].filter(Boolean).join(' ') || 'Araç bilgisi'} · Araç kaydı korunur, iş emri bu ziyaretin müşterisiyle açılır.</small></div></div>
        : <div className="quick-match"><CarFront size={17} /><div><b>{normalizedPlate.length >= 4 ? 'Yeni plaka' : 'Plakayı yazın'}</b><small>{normalizedPlate.length >= 4 ? 'Araç ve müşteri kaydı gerekirse otomatik oluşturulacak.' : 'Enter veya Kabul et ile iş emri anında açılır.'}</small></div></div>}
    </div>
    {matchedVehicle?.warranty?.active && <div className="warranty-inline">
      <span>◈</span>
      <div><b>Aktif garanti kapsamında</b><small>{matchedVehicle.warranty.workOrderNumber} · {matchedVehicle.warranty.endsAt ? `${dateOnly(matchedVehicle.warranty.endsAt)} tarihine kadar` : 'Süre sınırı yok'}{matchedVehicle.warranty.kmLimit ? ` · ${matchedVehicle.warranty.kmLimit.toLocaleString('tr-TR')} km` : ''}{matchedVehicle.warranty.remainingKm != null ? ` · kalan ${matchedVehicle.warranty.remainingKm.toLocaleString('tr-TR')} km` : ''}</small></div>
    </div>}
    <div className="inline-note"><span>i</span> Hızlı kabul için yalnızca plaka yeterli. Aynı plaka farklı bir müşteri adına geliyorsa “Ayrıntı ekle” bölümüne o kişinin adını ve telefonunu yazın; araç kaydı korunur ve iş emri bu ziyaretin müşterisiyle açılır.</div>
    <button type="button" className="button button-light button-small quick-details-toggle" onClick={() => setShowDetails(!showDetails)}>{showDetails ? 'Ayrıntıları gizle' : 'Ayrıntı ekle (isteğe bağlı)'}</button>
    <input type="hidden" name="createClaimLink" value="on" />
    {showDetails && <div className="quick-intake-optional">
      <div className="form-grid"><label>Müşteri adı<input name="customerName" maxLength={160} placeholder="Ad soyad" /></label><label>Telefon<input name="phone" maxLength={32} placeholder="05xx xxx xx xx" /></label><label className="span-two">E-posta <span className="optional">Bağlantıyı bu adrese bağlar</span><input name="email" type="email" placeholder="aracsahibi@eposta.com" /></label><label>Şasi no (VIN)<input name="vin" maxLength={32} placeholder="İsteğe bağlı" /></label><label>Marka<input name="make" maxLength={80} placeholder="Örn. Renault" /></label><label>Model<input name="model" maxLength={80} placeholder="Örn. Clio" /></label><label>Model yılı<input name="modelYear" type="number" min="1950" max="2036" placeholder="2022" /></label><label>Kilometre<input name="mileage" type="number" min="0" step="1" placeholder="128500" /></label><label className="span-two">Müşteri şikâyeti<input name="complaint" maxLength={2000} placeholder="Araç kabulünde aktarılan şikâyet" /></label><label className="span-two">Servis içi not <span className="optional">Müşteriye gösterilmez</span><input name="internalNotes" maxLength={2000} placeholder="Usta veya servis ekibi için" /></label><label className="span-two upload-field"><span className="upload-field-title">Kabul fotoğrafları <span className="optional">İsteğe bağlı</span></span><FilePicker name="photos" accept="image/jpeg,image/png,image/webp" multiple hint="JPG, PNG veya WEBP · birden fazla seçebilirsiniz" /><small>Fotoğraflar başlangıçta servis içinde kalır; araç sahibiyle paylaşım sonradan seçilir.</small></label></div>
    </div>}
    {error && <div className="form-error" role="alert">{error}</div>}
    <div className="modal-actions"><button type="button" className="button button-light" disabled={busy} onClick={close}>Vazgeç</button><button className="button button-primary" disabled={busy || !plate.trim()}><CarFront size={17} /> {busy ? 'Kabul ediliyor…' : 'Plakayı kabul et ve iş emri aç'}</button></div>
  </form></Modal>
}

function CustomerModal({ close, onSubmit }: { close: () => void; onSubmit: (payload: any) => void }) {
  return <Modal title="Yeni müşteri" close={close}><form className="modal-form" onSubmit={e => {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    onSubmit({
      firstName: f.get('firstName'), lastName: f.get('lastName'), companyName: null, phone: f.get('phone'), email: f.get('email'), notes: f.get('notes'),
      plate: f.get('plate') || null, vin: f.get('vin') || null, make: f.get('make') || null, model: f.get('model') || null,
      modelYear: f.get('modelYear') ? Number(f.get('modelYear')) : null,
    })
  }}>
    <div className="customer-kind-row">
      <div className="segmented"><button type="button" className="selected">Bireysel müşteri</button><ComingSoon className="segmented-coming"><button type="button" disabled>Firma</button></ComingSoon></div>
    </div>
    <div className="inline-note customer-kind-note"><span>i</span> Firma/filo müşteri kartları; kurumsal yetkili kişi, vergi bilgileri ve e-fatura akışıyla birlikte yakında açılacak. Şimdilik bireysel müşteri kartı oluşturabilirsiniz.</div>
    <div className="form-section-title"><span>01</span><div><b>Müşteri bilgisi</b><small>İletişim bilgileri ve servis notu</small></div></div>
    <div className="form-grid"><label>Ad<input name="firstName" required maxLength={80} placeholder="Müşteri adı" /></label><label>Soyad<input name="lastName" maxLength={80} placeholder="Soyadı" /></label></div>
    <label>Telefon<input name="phone" maxLength={32} placeholder="05xx xxx xx xx" /></label>
    <label>E-posta<input name="email" type="email" placeholder="ornek@eposta.com" /></label>
    <label>Not<textarea name="notes" rows={3} placeholder="İsteğe bağlı müşteri notu" /></label>
    <div className="form-section-title section-gap"><span>02</span><div><b>Araç bilgisi</b><small>Plaka girerseniz araç kartı müşteriye bağlanır</small></div></div>
    <div className="form-grid">
      <label><span className="field-label-line">Plaka <span className="optional">İsteğe bağlı</span></span><input name="plate" maxLength={20} placeholder="34 ABC 123" autoComplete="off" /></label>
      <label>Şasi no (VIN)<input name="vin" maxLength={32} placeholder="İsteğe bağlı" /></label>
      <label>Marka<input name="make" maxLength={80} placeholder="Örn. Renault" /></label>
      <label>Model<input name="model" maxLength={80} placeholder="Örn. Clio" /></label>
      <label>Model yılı<input name="modelYear" type="number" min="1950" max={new Date().getFullYear() + 1} placeholder="2022" /></label>
    </div>
    <div className="inline-note"><span>i</span> Plaka boş bırakılırsa yalnızca müşteri kartı oluşturulur. Plaka girildiğinde araç, aynı plaka daha önce kaydedilmişse mevcut kayıtla eşleştirilir.</div>
    <div className="modal-actions"><button type="button" className="button button-light" onClick={close}>Vazgeç</button><button className="button button-primary">Müşteriyi kaydet</button></div>
  </form></Modal>
}
function CustomerPrivacyModal({ customer, close, act }: { customer: any; close: () => void; act: Act }) {
  const [reason, setReason] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [confirmation, setConfirmation] = useState('')
  const [busy, setBusy] = useState(false)
  if (!customer) return null
  const anonymized = Boolean(customer.anonymizedAt)
  const canAnonymize = !anonymized && !busy && reason.trim().length >= 10 && confirmed && confirmation.trim() === 'ANONİMLEŞTİR'
  const download = async () => {
    setBusy(true)
    await act(async () => {
      const data = await api(`/customers/${customer.id}/privacy/export`)
      downloadJsonFile(`kvkk-veri-ozeti-${customer.id}.json`, data)
    }, 'KVKK veri özeti indirildi.')
    setBusy(false)
  }
  const anonymize = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!canAnonymize) return
    setBusy(true)
    const saved = await act(
      () => api(`/customers/${customer.id}/privacy/anonymize`, json({ reason: reason.trim(), confirmation: confirmation.trim() })),
      'Müşteri verileri anonimleştirildi. Yasal saklama kapsamındaki kayıtlar korunuyor.')
    setBusy(false)
    if (saved) close()
  }
  return <Modal title="KVKK veri işlemleri" close={close} wide><div className="modal-form privacy-modal">
    <div className="privacy-summary">
      <div><span className="eyebrow text-eyebrow">VERİ SAHİBİ</span><b>{customer.name}</b><small>{[customer.email, customer.phone].filter(Boolean).join(' · ') || 'İletişim bilgisi yok'}</small></div>
      {anonymized && <span className="privacy-badge">Anonimleştirildi</span>}
    </div>
    <section className="privacy-section">
      <h4>Veri özetini indir</h4>
      <p>Müşteri kartı, bağlı araçlar, iş emirleri, randevular, portal davetleri, belge listesi ve denetim kayıtları JSON olarak indirilir. Belge dosyaları arşive eklenmez; kayıtlı belgeleri iş emri ekranından indirebilirsiniz.</p>
      <button type="button" className="button button-light" disabled={busy} onClick={() => void download()}>{busy ? 'Hazırlanıyor…' : 'Veri özetini indir (JSON)'}</button>
    </section>
    <div className="inline-note"><span>i</span><div><b>Yasal saklama:</b> İş emirleri, kasa/finans kayıtları, servis belgeleri ve denetim kayıtları 10 yıl saklanır. Araç kaydı işletmeler arası ortak olduğu için silinmez. Yedek kopyalar en geç 90 gün içinde temizlenir.</div></div>
    {anonymized ? <section className="privacy-section privacy-done"><h4>Anonimleştirme tamamlandı</h4><p>Bu müşteri {date(customer.anonymizedAt)} tarihinde anonimleştirildi. İş emri, finans ve belge kayıtları yasal saklama kapsamında korunuyor; portal erişimi kapatıldı.</p></section> : <form className="privacy-danger" onSubmit={e => void anonymize(e)}>
      <div className="privacy-danger-head"><div><b>Müşteriyi anonimleştir</b><small>Ad, telefon, e-posta, not ve portal davetleri silinir; serbest metinlerdeki kimlik bilgileri gizlenir. İşlem geri alınamaz.</small></div><span>Geri alınamaz</span></div>
      <label>Talep gerekçesi<textarea value={reason} onChange={e => setReason(e.target.value)} rows={3} minLength={10} maxLength={1000} required placeholder="Örn. Veri sahibi 10.12.2026 tarihli e-posta ile silme talebinde bulundu." /></label>
      <label className="checkbox-field"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} /><span>Yasal saklama kapsamındaki kayıtların korunacağını ve işlemin geri alınamayacağını anladım.</span></label>
      <label>Onaylamak için <b>ANONİMLEŞTİR</b> yazın<input value={confirmation} onChange={e => setConfirmation(e.target.value)} autoComplete="off" placeholder="ANONİMLEŞTİR" /></label>
      <button type="submit" className="button button-danger" disabled={!canAnonymize}>{busy ? 'İşleniyor…' : 'Müşteriyi anonimleştir'}</button>
    </form>}
    <div className="modal-actions"><button type="button" className="button button-light" onClick={close}>Kapat</button></div>
  </div></Modal>
}
function PortalInviteModal({ customer, vehicles, close, act }: { customer: any; vehicles: any[]; close: () => void; act: Act }) {
  const [invite, setInvite] = useState<any>(null)
  return <Modal title="Araç sahibi portal daveti" close={close}><form className="modal-form" onSubmit={async e => { e.preventDefault(); const f = new FormData(e.currentTarget); let result: any; const email = String(f.get('email') || ''); await act(async () => { result = await api('/portal-invites', json({ customerId: customer.id, vehicleId: f.get('vehicleId'), email })) }, 'Portal daveti oluşturuldu.'); if (result) setInvite({ ...result, email }) }}><div className="part-summary"><b>{customer?.name}</b><span>Araç sahibinin e-posta adresine tek kullanımlı hesap daveti oluşturun.</span></div><label>Araç<select name="vehicleId" required><option value="">Araç seçin</option>{vehicles.map(v => <option key={v.id} value={v.id}>{v.plate} · {v.make} {v.model}</option>)}</select></label><label>E-posta<input name="email" type="email" required defaultValue={customer?.email || ''} placeholder="aracsahibi@eposta.com" /></label>{invite && <div className="invite-result"><b>Davet hazır · 7 gün geçerli</b><small>Bağlantıyı araç sahibine güvenli kanaldan iletin.</small><code>{invite.token}</code><a href={`/?portalInvite=${encodeURIComponent(invite.token)}&email=${encodeURIComponent(invite.email)}`} target="_blank">Portal kayıt bağlantısını aç ↗</a><button type="button" className="button button-light" onClick={() => void navigator.clipboard?.writeText(`${window.location.origin}/?portalInvite=${encodeURIComponent(invite.token)}&email=${encodeURIComponent(invite.email)}`)}>Bağlantıyı kopyala</button></div>}<div className="modal-actions"><button type="button" className="button button-light" onClick={close}>Kapat</button>{!invite && <button className="button button-primary">Davet oluştur</button>}</div></form></Modal>
}
function PartCardModal({ close, onSubmit, initialBarcode = '', part, suppliers = [] }: { close: () => void; onSubmit: (payload: any) => Promise<void> | void; initialBarcode?: string; part?: any; suppliers?: any[] }) {
  const editing = Boolean(part)
  const initialUnit = String(part?.unit || 'Adet')
  const [unit, setUnit] = useState(isPackageUnit(initialUnit) ? 'Kutu / Paket' : initialUnit)
  const [unitsPerPackage, setUnitsPerPackage] = useState(part?.unitsPerPackage ? String(part.unitsPerPackage) : '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const packaged = isPackageUnit(unit)
  const unitOptions = ['Adet', 'Litre', 'Set', 'Kutu / Paket', 'Metre']
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (busy) return
    setError('')
    if (packaged && Number(unitsPerPackage) < 1) { setError('Kutu veya paket için içindeki adet en az 1 olmalı.'); return }
    setBusy(true)
    const f = new FormData(e.currentTarget)
    try {
      await onSubmit({
        sku: f.get('sku'),
        barcode: f.get('barcode'),
        name: f.get('name'),
        size: f.get('size'),
        unit,
        unitsPerPackage: packaged ? Number(unitsPerPackage) : null,
        reorderLevel: Number(f.get('reorder')),
        costPrice: Number(f.get('cost')),
        salePrice: Number(f.get('sale')),
        supplierId: f.get('supplierId') || null,
        ...(editing ? {} : { initialQuantity: Number(f.get('quantity')) }),
      })
    } catch (e) { setError(e instanceof Error ? e.message : 'Parça kartı kaydedilemedi.') } finally { setBusy(false) }
  }
  return <Modal title={editing ? 'Parça kartını düzenle' : 'Yeni parça kartı'} close={close}><form className="modal-form" onSubmit={e => void submit(e)}>
    {editing && <div className="part-summary"><b>{partDisplayName(part)}</b><span>{part.sku} · Mevcut stok: {qty(part.quantityOnHand)} {part.unit || 'adet'}{part.unitsPerPackage ? ` · ${qty(Number(part.quantityOnHand) * Number(part.unitsPerPackage))} adet` : ''}</span></div>}
    <div className="form-grid">
      <label><FieldLabel required>Stok kodu</FieldLabel><input name="sku" required maxLength={60} placeholder="YAG-5W30" defaultValue={part?.sku || initialBarcode} /></label>
      <label>Barkod / QR kodu<input name="barcode" maxLength={120} defaultValue={part?.barcode || initialBarcode} placeholder="EAN, Code 128 veya QR metni" /></label>
      <label className="span-two"><FieldLabel required>Parça adı</FieldLabel><input name="name" required maxLength={200} defaultValue={part?.name || ''} placeholder="Motor Yağı" /></label>
      <label><FieldLabel optional="İsteğe bağlı">Boyut / varyant</FieldLabel><input name="size" maxLength={60} defaultValue={part?.size || ''} placeholder="Örn. 5W-30, 1/2 inç, M8x20" /></label>
      <label>Birim<select name="unit" value={unit} onChange={e => setUnit(e.target.value)}>{unitOptions.map(option => <option key={option} value={option}>{option}</option>)}{!unitOptions.includes(unit) && <option value={unit}>{unit}</option>}</select></label>
      <label className="span-two">Tedarikçi<select name="supplierId" defaultValue={part?.supplierId || ''}><option value="">Tedarikçi seçilmedi</option>{suppliers.map((supplier: any) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select></label>
      {packaged && <label><FieldLabel required>Paket içi adet</FieldLabel><input name="unitsPerPackage" type="number" min="1" max="100000" step="1" required value={unitsPerPackage} onChange={e => setUnitsPerPackage(e.target.value)} placeholder="Örn. 12" /><small className="field-hint">1 {unit} içinde kaç adet olduğunu yazın.</small></label>}
      {!editing && <label><FieldLabel optional={packaged ? `${unit} cinsinden` : undefined}>Başlangıç stoku</FieldLabel><StepperInput name="quantity" label="Başlangıç stoku" min={0} initial={0} step={1} /></label>}
      <label>Minimum seviye<StepperInput name="reorder" label="Minimum seviye" min={0} initial={Number(part?.reorderLevel ?? 2)} step={1} /></label>
      <label>Alış fiyatı<StepperInput name="cost" label="Alış fiyatı" min={0} initial={Number(part?.costPrice ?? 0)} step={50} /></label>
      <label>Satış fiyatı<StepperInput name="sale" label="Satış fiyatı" min={0} initial={Number(part?.salePrice ?? 0)} step={50} /></label>
    </div>
    <div className="inline-note"><span>i</span> Aynı ürünün farklı boyutu veya ambalajı için ayrı stok koduyla kart açın. Kutu/paket seçildiğinde stok seçilen birimde tutulur; içindeki adet toplam parça sayısını gösterir.</div>
    {error && <div className="form-error">{error}</div>}
    <div className="modal-actions"><button type="button" className="button button-light" onClick={close}>Vazgeç</button><button className="button button-primary" disabled={busy}>{busy ? 'Kaydediliyor…' : editing ? 'Değişiklikleri kaydet' : 'Parça kartını kaydet'}</button></div>
  </form></Modal>
}

function StockReceiptModal({ parts, close, onSubmit }: { parts: any[]; close: () => void; onSubmit: (payload: any) => Promise<void> }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const controlsRef = useRef<IScannerControls | null>(null)
  const lastScanRef = useRef({ code: '', at: 0 })
  const [lines, setLines] = useState<{ part: any; quantity: number }[]>([])
  const [code, setCode] = useState('')
  const [supplier, setSupplier] = useState('')
  const [reference, setReference] = useState('')
  const [cameraOn, setCameraOn] = useState(false)
  const [cameraError, setCameraError] = useState('')
  const [message, setMessage] = useState('')
  const [unknownCode, setUnknownCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [idempotencyKey] = useState(() => crypto.randomUUID())
  useEffect(() => () => controlsRef.current?.stop(), [])
  const addPart = (part: any) => { setLines(old => { const found = old.find(x => x.part.id === part.id); return found ? old.map(x => x.part.id === part.id ? { ...x, quantity: x.quantity + 1 } : x) : [...old, { part, quantity: 1 }] }); setMessage(`${partDisplayName(part)} mal kabul listesine eklendi.`); setUnknownCode('') }
  const lookup = async (rawCode: string) => {
    const value = rawCode.trim()
    if (!value) return
    setMessage('Kod aranıyor…'); setCameraError('')
    try { const part = await api<any>(`/inventory/lookup?code=${encodeURIComponent(value)}`); addPart(part); setCode('') }
    catch (e) { if ((e as { status?: number }).status === 404) { setUnknownCode(value); setMessage('Bu kod katalogda yok. Yeni parça kartı oluşturabilir veya SKU alanıyla eşleştirebilirsiniz.') } else setCameraError(e instanceof Error ? e.message : 'Barkod aranamadı.') }
  }
  useEffect(() => {
    if (!cameraOn || !videoRef.current) return
    let stopped = false
    let localControls: IScannerControls | undefined
    void import('@zxing/browser').then(({ BarcodeFormat, BrowserMultiFormatReader }) => {
      if (stopped || !videoRef.current) return
      const reader = new BrowserMultiFormatReader()
      reader.possibleFormats = [BarcodeFormat.QR_CODE, BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E, BarcodeFormat.CODE_128, BarcodeFormat.CODE_39, BarcodeFormat.ITF]
      return reader.decodeFromConstraints({ video: { facingMode: { ideal: 'environment' } }, audio: false }, videoRef.current, result => {
        if (!result) return
        const scanned = result.getText().trim()
        if (lastScanRef.current.code === scanned && Date.now() - lastScanRef.current.at < 1200) return
        lastScanRef.current = { code: scanned, at: Date.now() }
        void lookup(scanned)
      })
    }).then(controls => { if (!controls) return; localControls = controls; if (stopped) controls.stop(); else controlsRef.current = controls })
      .catch(() => { if (!stopped) { setCameraOn(false); setCameraError('Kamera açılamadı. Kamera iznini kontrol edin veya kodu elle girin.') } })
    return () => { stopped = true; localControls?.stop(); if (controlsRef.current === localControls) controlsRef.current = null }
  }, [cameraOn])
  const startCamera = () => { setCameraError(''); setCameraOn(true) }
  const stopCamera = () => { controlsRef.current?.stop(); controlsRef.current = null; setCameraOn(false) }
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); if (!lines.length) return
    setBusy(true); setCameraError('')
    try { await onSubmit({ idempotencyKey, supplierName: supplier || null, reference: reference || null, lines: lines.map(x => ({ partId: x.part.id, quantity: x.quantity })) }) }
    catch (e) { setCameraError(e instanceof Error ? e.message : 'Mal kabulü kaydedilemedi.') }
    finally { setBusy(false) }
  }
  return <Modal title="Barkodla mal kabulü" close={() => { stopCamera(); close() }} wide><form className="modal-form receipt-form" onSubmit={e => void submit(e)}>
    <div className="receipt-intro"><div className="receipt-icon"><ScanLine /></div><div><b>Gelen parçaları tek listede toplayın</b><small>Kamera, el tipi okuyucu veya elle kod girişi kullanabilirsiniz. Stok yalnızca kaydettiğinizde artar.</small></div></div>
    {cameraOn && <div className="scanner-frame"><video ref={videoRef} autoPlay playsInline muted /><span className="scanner-guide" /><button type="button" className="scanner-stop" onClick={stopCamera}>Taramayı durdur</button></div>}
    <div className="scan-controls"><button type="button" className="button button-light" onClick={cameraOn ? stopCamera : () => void startCamera()}><ScanLine size={17} />{cameraOn ? 'Kamerayı kapat' : 'Kamerayla tara'}</button><div className="scan-manual"><input value={code} onChange={e => setCode(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void lookup(code) } }} placeholder="Barkod / QR / SKU girin" aria-label="Barkod, QR veya stok kodu" /><button type="button" className="button button-primary" onClick={() => void lookup(code)}><Search size={16} /> Kodu ekle</button></div></div>
    {(cameraError || message) && <div className={cameraError ? 'form-error' : 'scan-message'}>{cameraError || message}</div>}
    {unknownCode && <div className="unknown-code"><div><b>Kod eşleşmedi</b><small>{unknownCode}</small></div><button type="button" className="button button-light" onClick={() => setUnknownCode('')}>Vazgeç</button><button type="button" className="button button-primary" onClick={() => setUnknownCode(`create:${unknownCode}`)}>Yeni parça kartı</button></div>}
    {unknownCode.startsWith('create:') && <PartCardModal initialBarcode={unknownCode.slice(7)} close={() => setUnknownCode(unknownCode.slice(7))} onSubmit={async payload => { const created = await api('/inventory', json({ ...payload, initialQuantity: 0 })); addPart(created) }} />}
    <div className="form-grid"><label><FieldLabel optional="İsteğe bağlı">Tedarikçi</FieldLabel><input value={supplier} onChange={e => setSupplier(e.target.value)} placeholder="Firma adı" /></label><label><FieldLabel optional="İsteğe bağlı">İrsaliye / belge no</FieldLabel><input value={reference} onChange={e => setReference(e.target.value)} placeholder="Örn. IRS-2026-001" /></label></div>
    <div className="receipt-list panel"><div className="receipt-list-head"><div><b>Mal kabul satırları</b><small>{lines.length} farklı parça</small></div><b>{lines.reduce((n, x) => n + x.quantity, 0)} toplam birim</b></div>{lines.length ? lines.map(line => <div className="receipt-line" key={line.part.id}><div><b>{partDisplayName(line.part)}</b><small>{line.part.sku} · {line.part.barcode || 'barkod yok'} · mevcut {qty(line.part.quantityOnHand)} {line.part.unit || 'adet'}{line.part.unitsPerPackage ? ` (${qty(Number(line.part.quantityOnHand) * Number(line.part.unitsPerPackage))} adet)` : ''}</small></div><label>Miktar<input type="number" min="0.001" step="0.001" value={line.quantity} onChange={e => setLines(old => old.map(x => x.part.id === line.part.id ? { ...x, quantity: Number(e.target.value) } : x))} /></label><button type="button" className="icon-button" aria-label="Satırı kaldır" onClick={() => setLines(old => old.filter(x => x.part.id !== line.part.id))}><X size={17} /></button></div>) : <div className="receipt-empty">Taradığınız veya girdiğiniz parçalar burada listelenir.</div>}</div>
    <div className="modal-actions"><button type="button" className="button button-light" onClick={() => { stopCamera(); close() }}>Vazgeç</button><button className="button button-primary" disabled={!lines.length || busy}>{busy ? 'Stok işleniyor…' : `Mal kabulünü kaydet · ${lines.length}`}</button></div>
  </form></Modal>
}

function StockModal({ part, close, onSubmit }: { part?: any; close: () => void; onSubmit: (payload: any) => void }) {
  return <Modal title="Stok hareketi" close={close}><form className="modal-form" onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); onSubmit({ quantityDelta: Number(f.get('quantity')), reason: f.get('reason'), idempotencyKey: '' }) }}>
    <div className="part-summary"><b>{partDisplayName(part)}</b><span>{part?.sku} · Mevcut: {qty(part?.quantityOnHand)} {part?.unit || 'adet'}{part?.unitsPerPackage ? ` · ${qty(Number(part.quantityOnHand) * Number(part.unitsPerPackage))} adet` : ''}</span></div>
    <label><FieldLabel required>Miktar değişimi{part && isPackageUnit(part.unit) ? ` (${part.unit})` : ''}</FieldLabel><input name="quantity" type="number" step="0.001" required placeholder="Giriş için 5, çıkış için -1" /></label>
    <label><FieldLabel required>Gerekçe</FieldLabel><input name="reason" required placeholder="Sayım düzeltmesi / mal kabulü" /></label>
    <div className="modal-actions"><button type="button" className="button button-light" onClick={close}>Vazgeç</button><button className="button button-primary">Hareketi kaydet</button></div>
  </form></Modal>
}
function AppointmentTable({ rows, vehicles, emptyTitle, emptyBody }: { rows: any[]; vehicles: any[]; emptyTitle: string; emptyBody: string }) {
  if (!rows.length) return <Empty title={emptyTitle} body={emptyBody} />
  const statusLabels: Record<string, string> = { Scheduled: 'Onaylandı', Arrived: 'Araç geldi', Completed: 'Tamamlandı', Cancelled: 'İptal', NoShow: 'Gelmedi' }
  return <div className="table-scroll"><table className="responsive-table appointment-table"><thead><tr><th>TARİH & SAAT</th><th>MÜŞTERİ</th><th>ARAÇ</th><th>AÇIKLAMA</th><th>DURUM</th></tr></thead><tbody>{rows.map(a => {
    const startsAt = new Date(a.startsAt)
    const plate = vehicles.find(v => v.id === a.vehicleId)?.plate
    return <tr key={a.id}>
      <td data-label="Tarih & saat"><div className="appointment-when"><b>{new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' }).format(startsAt)}</b><small>{dateOnly(a.startsAt)}</small></div></td>
      <td data-label="Müşteri"><div className="appointment-person"><b>{a.customer}</b>{a.phone && <small>{a.phone}</small>}</div></td>
      <td data-label="Araç">{plate ? <span className="agenda-plate">{plate}</span> : <span className="muted">—</span>}</td>
      <td data-label="Açıklama"><span className="appointment-reason">{a.reason}</span></td>
      <td data-label="Durum"><span className={`appointment-status ${a.status === 'Arrived' || a.status === 'Completed' ? 'arrived' : a.status === 'NoShow' || a.status === 'Cancelled' ? 'missed' : 'scheduled'}`}>{statusLabels[a.status] || a.status}</span></td>
    </tr>
  })}</tbody></table></div>
}
function appointmentDayLabel(value: Date) {
  const today = new Date()
  const tomorrow = new Date(); tomorrow.setDate(today.getDate() + 1)
  if (value.toDateString() === today.toDateString()) return 'Bugün'
  if (value.toDateString() === tomorrow.toDateString()) return 'Yarın'
  return new Intl.DateTimeFormat('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' }).format(value)
}
function AppointmentAgenda({ rows, vehicles, onNew, onAction }: { rows: any[]; vehicles: any[]; onNew: () => void; onAction: (appointment: any) => void }) {
  if (!rows.length) return <div className="appointment-empty"><span className="appointment-empty-icon"><CalendarDays size={19} /></span><b>Yaklaşan randevu yok</b><small>Yeni bir randevu oluşturarak servis takvimini planlamaya başlayın.</small><button type="button" className="button button-light button-small" onClick={onNew}>＋ Randevu oluştur</button></div>
  const groups: { key: string; label: string; rows: any[] }[] = []
  rows.forEach(row => {
    const startsAt = new Date(row.startsAt)
    const key = startsAt.toDateString()
    let group = groups.find(item => item.key === key)
    if (!group) { group = { key, label: appointmentDayLabel(startsAt), rows: [] }; groups.push(group) }
    group.rows.push(row)
  })
  return <div className="appointment-agenda">{groups.map(group => <section className="agenda-day" key={group.key}>
    <div className="agenda-day-head"><b>{group.label}</b><small>{group.rows.length} randevu</small></div>
    {group.rows.map(appointment => {
      const startsAt = new Date(appointment.startsAt)
      const plate = appointment.plate || vehicles.find(vehicle => vehicle.id === appointment.vehicleId)?.plate
      const statusLabel = appointment.workOrderId ? 'İş emri açıldı' : appointment.status === 'Arrived' ? 'Araç geldi' : appointment.status === 'Completed' ? 'Tamamlandı' : 'Onaylandı'
      return <div className="agenda-card" key={appointment.id}>
        <div className="agenda-time">{new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' }).format(startsAt)}</div>
        <div className="agenda-card-main"><div className="agenda-card-top"><b>{appointment.customer}</b><span className={`agenda-status${appointment.workOrderId || appointment.status === 'Arrived' || appointment.status === 'Completed' ? ' arrived' : ''}`}>{statusLabel}</span></div><div className="agenda-card-meta">{plate && <span className="agenda-plate">{plate}</span>}<span>{appointment.reason}</span>{appointment.phone && <span>· {appointment.phone}</span>}</div><div className="agenda-card-actions"><button type="button" className="button button-light button-small" onClick={() => onAction(appointment)}>{appointment.workOrderId ? 'İş emrini aç' : 'İş emri aç'}</button></div></div>
      </div>
    })}
  </section>)}</div>
}
const startOfWeek = (value: Date) => {
  const day = new Date(value)
  const offset = (day.getDay() + 6) % 7
  day.setDate(day.getDate() - offset)
  day.setHours(0, 0, 0, 0)
  return day
}

function AppointmentWeekCalendar({ rows, weekStart, onShiftWeek, onToday, onAction }: { rows: any[]; weekStart: Date; onShiftWeek: (days: number) => void; onToday: () => void; onAction: (appointment: any) => void }) {
  const days = Array.from({ length: 7 }, (_, index) => { const day = new Date(weekStart); day.setDate(day.getDate() + index); return day })
  const dayKey = (value: Date) => `${value.getFullYear()}-${value.getMonth()}-${value.getDate()}`
  const today = new Date()
  const grouped = new Map<string, any[]>()
  rows.forEach(row => {
    const key = dayKey(new Date(row.startsAt))
    grouped.set(key, [...(grouped.get(key) || []), row])
  })
  const weekLabel = `${new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' }).format(days[0])} – ${new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' }).format(days[6])}`
  return <section className="panel week-calendar-panel">
    <div className="panel-head">
      <div><h2>Haftalık takvim</h2><p>{weekLabel} · randevular güne göre</p></div>
      <div className="week-calendar-nav">
        <button type="button" className="button button-light button-small" onClick={() => onShiftWeek(-7)} aria-label="Önceki hafta">←</button>
        <button type="button" className="button button-light button-small" onClick={onToday}>Bu hafta</button>
        <button type="button" className="button button-light button-small" onClick={() => onShiftWeek(7)} aria-label="Sonraki hafta">→</button>
      </div>
    </div>
    <div className="week-calendar-grid">{days.map(day => {
      const dayRows = (grouped.get(dayKey(day)) || []).sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime())
      return <div className={`week-day${day.toDateString() === today.toDateString() ? ' today' : ''}`} key={dayKey(day)}>
        <div className="week-day-head"><b>{new Intl.DateTimeFormat('tr-TR', { weekday: 'short' }).format(day)}</b><span>{day.getDate()}</span></div>
        <div className="week-day-body">{dayRows.length ? dayRows.map(row => {
          const startsAt = new Date(row.startsAt)
          return <button type="button" key={row.id} className={`week-event${row.workOrderId ? ' converted' : row.status === 'Arrived' ? ' arrived' : ''}`} onClick={() => onAction(row)} title={`${row.customer} · ${row.reason || ''}`}>
            <b>{new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' }).format(startsAt)}</b>
            <span>{row.customer}</span>
            <small>{[row.plate, row.reason].filter(Boolean).join(' · ')}</small>
            {row.workOrderId && <i>İş emri açık</i>}
          </button>
        }) : <small className="week-empty">Randevu yok</small>}</div>
      </div>
    })}</div>
  </section>
}

function AppointmentModal({ close, customers, vehicles, onSubmit }: { close: () => void; customers: any[]; vehicles: any[]; onSubmit: (payload: any) => Promise<boolean> }) {
  const [customerId, setCustomerId] = useState('')
  const [vehicleId, setVehicleId] = useState('')
  const [date, setDate] = useState(localDateInput())
  const [startsAt, setStartsAt] = useState('')
  const [availabilityVersion, setAvailabilityVersion] = useState(0)
  const filteredVehicles = vehicles.filter(v => v.customerId === customerId)
  const endpoint = date ? `/appointments/availability?date=${encodeURIComponent(date)}&_=${availabilityVersion}${vehicleId ? `&vehicleId=${vehicleId}` : ''}` : null
  const { data, loading, error } = useAvailability(endpoint)
  useEffect(() => { setStartsAt('') }, [endpoint])
  useEffect(() => { if (vehicleId && !filteredVehicles.some(v => v.id === vehicleId)) setVehicleId('') }, [customerId, vehicleId, filteredVehicles])
  return <Modal title="Randevu oluştur" close={close}><form className="modal-form" onSubmit={async e => { e.preventDefault(); if (!startsAt) return; const f = new FormData(e.currentTarget); const saved = await onSubmit({ customerId, vehicleId, startsAt, reason: f.get('reason') }); if (!saved) setAvailabilityVersion(value => value + 1) }}>
    <div className="form-grid"><label>Müşteri<select required value={customerId} onChange={e => { setCustomerId(e.target.value); setVehicleId('') }}><option value="">Müşteri seçin</option>{customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label>Araç<select required value={vehicleId} onChange={e => setVehicleId(e.target.value)} disabled={!customerId}><option value="">Araç seçin</option>{filteredVehicles.map(v => <option value={v.id} key={v.id}>{v.plate} · {v.make} {v.model}</option>)}</select></label></div>
    <label>Tarih<input type="date" value={date} min={localDateInput()} max={inDaysInput(90)} required onChange={e => setDate(e.target.value)} /></label>
    <SlotPicker data={data} loading={loading} error={error} selected={startsAt} onSelect={setStartsAt} />
    <label>Servis nedeni<input name="reason" required placeholder="Periyodik bakım" /></label>
    <div className="inline-note"><span>i</span> Liste yalnızca o gün gerçekten müsait olan saatleri gösterir. Dolu saatler seçilemez.</div>
    <div className="modal-actions"><button type="button" className="button button-light" onClick={close}>Vazgeç</button><button className="button button-primary" disabled={!startsAt}>Randevuyu kaydet</button></div>
  </form></Modal>
}
function PortalAppointmentModal({ vehicles, shops, close, act, onSaved }: { vehicles: any[]; shops: any[]; close: () => void; act: Act; onSaved: () => void }) {
  const [vehicleId, setVehicleId] = useState('')
  const [shopSlug, setShopSlug] = useState('')
  const [dateValue, setDateValue] = useState(localDateInput())
  const [startsAt, setStartsAt] = useState('')
  const [availabilityVersion, setAvailabilityVersion] = useState(0)
  const endpoint = shopSlug && dateValue ? `/portal/shops/${encodeURIComponent(shopSlug)}/availability?date=${encodeURIComponent(dateValue)}&_=${availabilityVersion}${vehicleId ? `&vehicleId=${vehicleId}` : ''}` : null
  const { data, loading, error } = useAvailability(endpoint)
  useEffect(() => { setStartsAt('') }, [endpoint])
  return <Modal title="Servisten randevu iste" close={close}><form className="modal-form" onSubmit={async e => {
    e.preventDefault()
    if (!startsAt) return
    const f = new FormData(e.currentTarget)
    const saved = await act(() => api('/portal/appointments', json({ vehicleId, shopSlug, startsAt, reason: f.get('reason') })), 'Randevunuz servis müsaitliğine göre onaylandı.')
    if (saved) { close(); onSaved() } else setAvailabilityVersion(value => value + 1)
  }}>
    <div className="form-grid">
      <label>Araç<select required value={vehicleId} onChange={e => setVehicleId(e.target.value)}><option value="">Araç seçin</option>{vehicles.map(v => <option key={v.id} value={v.id}>{v.plate} · {v.make} {v.model}</option>)}</select></label>
      <label>Servis<select required value={shopSlug} onChange={e => setShopSlug(e.target.value)}><option value="">Servis seçin</option>{shops.map(s => <option key={s.id} value={s.slug}>{s.name}{s.district ? ` · ${s.district}` : ''}{s.city ? ` / ${s.city}` : ''}</option>)}</select></label>
    </div>
    <label>Tarih<input type="date" value={dateValue} min={localDateInput()} max={inDaysInput(90)} required onChange={e => setDateValue(e.target.value)} /></label>
    <SlotPicker data={data} loading={loading} error={error} selected={startsAt} onSelect={setStartsAt} emptyMessage="Önce servis seçin; yalnızca o servisin uygun saatleri listelenir." />
    <label>İşlem nedeni<input name="reason" required placeholder="Periyodik bakım, arıza kontrolü…" /></label>
    <div className="inline-note"><span>i</span> Seçtiğiniz saat servis kapasitesine göre anında onaylanır. Dolu gün ve saatler listede görünmez; sistem sizi en yakın uygun saate yönlendirir.</div>
    <div className="modal-actions"><button type="button" className="button button-light" onClick={close}>Vazgeç</button><button className="button button-primary" disabled={!startsAt || !vehicleId || !shopSlug}>Randevuyu onayla</button></div>
  </form></Modal>
}

function AppointmentSettingsModal({ close, act }: { close: () => void; act: Act }) {
  const [settings, setSettings] = useState<any>(null)
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5, 6])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  useEffect(() => {
    let alive = true
    setLoading(true); setError('')
    void api<any>('/appointments/settings')
      .then(value => {
        if (!alive) return
        setSettings(value)
        const parsed = String(value.workingDays || '').split(',').map(Number).filter((day: number) => day >= 1 && day <= 7)
        setDays(parsed.length ? parsed : [1, 2, 3, 4, 5, 6])
      })
      .catch(e => { if (alive) setError(e instanceof Error ? e.message : 'Müsaitlik ayarları yüklenemedi.') })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [])
  const toggleDay = (day: number) => setDays(old => old.includes(day) ? old.filter(value => value !== day) : [...old, day].sort((a, b) => a - b))
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const saved = await act(() => api('/appointments/settings', {
      method: 'PUT',
      body: JSON.stringify({
        openTime: data.get('openTime'),
        closeTime: data.get('closeTime'),
        slotMinutes: Number(data.get('slotMinutes')),
        capacityPerSlot: Number(data.get('capacityPerSlot')),
        workingDays: days,
      }),
    }), 'Randevu müsaitlik ayarları kaydedildi.')
    if (saved) close()
  }
  return <Modal title="Randevu müsaitlik ayarları" close={close}>
    {loading ? <div className="empty">Ayarlar yükleniyor…</div> : error ? <div className="modal-form"><div className="form-error" role="alert">{error}</div></div> : settings && <form className="modal-form" onSubmit={e => void submit(e)}>
      <div className="form-grid">
        <label>Açılış saati<input name="openTime" type="time" required defaultValue={settings.openTime || '09:00'} /></label>
        <label>Kapanış saati<input name="closeTime" type="time" required defaultValue={settings.closeTime || '18:00'} /></label>
        <label>Randevu aralığı<select name="slotMinutes" defaultValue={String(settings.slotMinutes || 30)}><option value="15">15 dakika</option><option value="30">30 dakika</option><option value="45">45 dakika</option><option value="60">60 dakika</option><option value="90">90 dakika</option><option value="120">120 dakika</option></select></label>
        <label>Aynı saatte kapasite<input name="capacityPerSlot" type="number" min="1" max="20" step="1" required defaultValue={settings.capacityPerSlot || 2} /></label>
      </div>
      <div className="settings-day-picker">
        <span>Çalışma günleri</span>
        <div className="day-chips">{appointmentWeekdays.map(day => <button type="button" key={day.value} className={`day-chip ${days.includes(day.value) ? 'selected' : ''}`} onClick={() => toggleDay(day.value)}>{day.label}</button>)}</div>
      </div>
      <div className="inline-note"><span>i</span> Aynı saat diliminde en fazla kapasite kadar araç randevu alabilir. Dolu dilimler müşteri portalında hiç gösterilmez; kapasite dolduğunda sistem en yakın uygun saatleri önerir.</div>
      <div className="modal-actions"><button type="button" className="button button-light" onClick={close}>Vazgeç</button><button className="button button-primary" disabled={!days.length}>Ayarları kaydet</button></div>
    </form>}
  </Modal>
}

function CashModal({ close, onSubmit }: { close: () => void; onSubmit: (payload: any) => void }) { return <Modal title="Kasa kaydı ekle" close={close}><form className="modal-form" onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); onSubmit({ type: f.get('type'), category: f.get('category'), description: f.get('description'), amount: Number(f.get('amount')), entryDate: f.get('entryDate') || new Date().toISOString().slice(0, 10), paymentMethod: f.get('paymentMethod') }) }}><label>Kayıt türü<select name="type"><option value="Income">Gelir / tahsilat</option><option value="Expense">Gider</option></select></label><label>Kategori<input name="category" required placeholder="İşçilik tahsilatı / kira" /></label><label>Açıklama<input name="description" placeholder="İsteğe bağlı detay" /></label><label>Tutar (₺)<input name="amount" required type="number" min="0.01" step="0.01" /></label><label>Ödeme yöntemi<select name="paymentMethod" defaultValue="Cash"><option value="Cash">Nakit</option><option value="Card">Kart</option><option value="Transfer">Havale / EFT</option><option value="Other">Diğer</option></select></label><label>Tarih<input name="entryDate" type="date" defaultValue={new Date().toISOString().slice(0, 10)} /></label><div className="modal-actions"><button type="button" className="button button-light" onClick={close}>Vazgeç</button><button className="button button-primary">Kaydı ekle</button></div></form></Modal> }

function WorkOrderServiceLog({ order, canDiagnose, canUseInventory, parts, onPartUsed, onOrderUpdated }: { order: any; canDiagnose: boolean; canUseInventory: boolean; parts: any[]; onPartUsed?: (partId: string, quantity: number) => void; onOrderUpdated?: (detail: any) => void }) {
  const [diagnoses, setDiagnoses] = useState<any[]>(order.diagnoses || [])
  const [activities, setActivities] = useState<any[]>(order.activities || [])
  const [diagError, setDiagError] = useState('')
  const [activityError, setActivityError] = useState('')
  const [diagBusy, setDiagBusy] = useState(false)
  const [activityBusy, setActivityBusy] = useState(false)
  const [outcome, setOutcome] = useState('Found')
  const [activityType, setActivityType] = useState('WorkPerformed')
  const [partId, setPartId] = useState('')
  const [partQuantity, setPartQuantity] = useState('1')
  const selectedPart = parts.find(part => part.id === partId)
  const partQuantityNumber = Number(partQuantity) || 0
  const insufficientStock = activityType === 'PartReplaced' && canUseInventory && Boolean(selectedPart) && partQuantityNumber > Number(selectedPart?.quantityOnHand || 0)
  useEffect(() => { setDiagnoses(order.diagnoses || []); setActivities(order.activities || []) }, [order.id, order.diagnoses, order.activities])
  useEffect(() => { if (activityType !== 'PartReplaced') { setPartId(''); setPartQuantity('1') } }, [activityType])
  const refresh = async () => {
    const detail = await api<any>(`/work-orders/${order.id}`)
    setDiagnoses(detail.diagnoses || [])
    setActivities(detail.activities || [])
    onOrderUpdated?.(detail)
    return detail
  }
  const saveDiagnosis = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (diagBusy) return
    const form = event.currentTarget
    const data = new FormData(form)
    setDiagBusy(true); setDiagError('')
    try {
      await api(`/work-orders/${order.id}/diagnoses`, json({ vehicleArea: data.get('vehicleArea'), issueType: data.get('issueType'), outcome, note: data.get('diagnosisNote'), shareWithOwner: data.get('shareDiagnosis') === 'on' }))
      await refresh()
      form.reset(); setOutcome('Found')
    } catch (error) { setDiagError(error instanceof Error ? error.message : 'Arıza tespiti kaydedilemedi.') }
    finally { setDiagBusy(false) }
  }
  const saveActivity = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (activityBusy) return
    const form = event.currentTarget
    const data = new FormData(form)
    const type = activityType
    const quantity = type === 'PartReplaced' ? Number(partQuantity) || 0 : 1
    const manualPartName = String(data.get('partName') || '').trim()
    if (type === 'PartReplaced' && canUseInventory && (!partId || quantity <= 0)) { setActivityError('Değişen parça için stoktan bir parça ve sıfırdan büyük miktar seçin.'); return }
    if (type === 'PartReplaced' && !canUseInventory && !manualPartName) { setActivityError('Değişen parçanın adını girin.'); return }
    if (type === 'PartReplaced' && insufficientStock) { setActivityError('Seçilen miktar stokta mevcut değil.'); return }
    const dueAtMileage = data.get('dueAtMileage')
    const dueAt = data.get('dueAt')
    if (type === 'FollowUp' && !dueAtMileage && !dueAt) { setActivityError('Sonraki bakım için kilometre veya tarih girin.'); return }
    const summaryInput = String(data.get('activitySummary') || '').trim()
    const summary = type === 'PartReplaced' && !canUseInventory
      ? summaryInput || `${manualPartName} değiştirildi`
      : summaryInput || (type === 'PartReplaced' && selectedPart ? `${partDisplayName(selectedPart)} değiştirildi` : '')
    if (!summary) { setActivityError('Kısa bir açıklama girin.'); return }
    setActivityBusy(true); setActivityError('')
    try {
      await api(`/work-orders/${order.id}/activities`, json({
        type,
        summary,
        note: data.get('activityNote'),
        shareWithOwner: data.get('shareActivity') === 'on',
        dueAtMileage: type === 'FollowUp' && dueAtMileage ? Number(dueAtMileage) : null,
        dueAt: type === 'FollowUp' && dueAt ? new Date(String(dueAt)).toISOString() : null,
        partId: type === 'PartReplaced' && canUseInventory ? partId : null,
        quantity,
      }))
      if (type === 'PartReplaced' && canUseInventory) onPartUsed?.(partId, quantity)
      await refresh()
      form.reset()
      setActivityType('WorkPerformed'); setPartId(''); setPartQuantity('1')
    } catch (error) { setActivityError(error instanceof Error ? error.message : 'Servis günlüğü kaydedilemedi.') }
    finally { setActivityBusy(false) }
  }
  const activityTypes = ['WorkPerformed', 'PartReplaced', 'Finding', 'Note', 'FollowUp']
  return <section className="workorder-service-log">
    {order.status === 'Diagnosis' && <section className="service-log-block">
      <div className="panel-head"><div><h3>Arıza tespiti</h3><p>Araç bölümünü ve belirtiyi seçin, ardından gerçek sonucu işaretleyin.</p></div></div>
      {canDiagnose ? <form className="service-log-form" onSubmit={e => void saveDiagnosis(e)}>
        <div className="form-grid">
          <label>Araç bölümü<select name="vehicleArea" required><option>Motor</option><option>Şanzıman / aktarma</option><option>Fren</option><option>Elektrik / elektronik</option><option>Soğutma</option><option>Süspansiyon / direksiyon</option><option>Lastik / ön düzen</option><option>Yakıt / egzoz</option><option>Kaporta / gövde</option><option>Diğer</option></select></label>
          <label>Belirti / sorun<select name="issueType" required><option>Ses</option><option>Titreşim</option><option>Yağ veya sıvı kaçağı</option><option>Uyarı lambası</option><option>Aşırı ısınma</option><option>Marş almıyor</option><option>Performans kaybı</option><option>Aşınma / hasar</option><option>Belirsiz</option></select></label>
        </div>
        <div className="span-two diagnosis-outcome-field">
          <span className="field-label">Sonuç</span>
          <div className="diagnosis-outcomes">
            <button type="button" className={`outcome-card ${outcome === 'Found' ? 'selected found' : ''}`} onClick={() => setOutcome('Found')}><b>Arıza bulundu</b><small>Tespit edilen bir sorun var; işlem veya parça gerekiyor.</small></button>
            <button type="button" className={`outcome-card ${outcome === 'NotFound' ? 'selected notfound' : ''}`} onClick={() => setOutcome('NotFound')}><b>Bulunamadı ama nedeni var</b><small>Kontroller yapıldı, arıza doğrulanamadı. Nedenini açıklayın.</small></button>
            <button type="button" className={`outcome-card ${outcome === 'NoFault' ? 'selected nofault' : ''}`} onClick={() => setOutcome('NoFault')}><b>Arıza yok</b><small>Kontrollerde herhangi bir arıza belirtisi bulunmadı.</small></button>
          </div>
        </div>
        <div className="form-grid">
          <label className="span-two">{outcome === 'NotFound' ? 'Neden bulunamadı? (zorunlu)' : outcome === 'NoFault' ? 'Kontrol notu (isteğe bağlı)' : 'Tanı notu (isteğe bağlı)'}<textarea name="diagnosisNote" rows={2} required={outcome === 'NotFound'} placeholder={outcome === 'NotFound' ? 'Hangi kontroller yapıldı, neden arıza doğrulanamadı?' : outcome === 'NoFault' ? 'Örn. Şikâyet test sürüşünde tekrar etmedi.' : 'Tespit edilen arıza, önerilen işlem veya parça'} /></label>
          <label className="checkbox-row span-two"><input type="checkbox" name="shareDiagnosis" /> Araç sahibiyle paylaş</label>
        </div>
        {diagError && <div className="form-error" role="alert">{diagError}</div>}
        <div className="modal-actions"><button className="button button-primary" disabled={diagBusy}>{diagBusy ? 'Kaydediliyor…' : 'Arıza tespitini kaydet'}</button></div>
      </form> : <div className="inline-note">Arıza tespitini yalnızca teknisyen, yönetici veya işletme sahibi kaydedebilir.</div>}
    </section>}
    {diagnoses.length > 0 && <section className="service-log-block">
      <div className="panel-head"><div><h3>Arıza tespitleri</h3><p>Tamamlanan kontroller ve sonuçları</p></div></div>
      <div className="service-log-list">{diagnoses.map(item => <article key={item.id}>
        <div className="service-log-item-head"><b>{item.vehicleArea} · {item.issueType}</b><span className={`outcome-tag outcome-${String(item.outcome || '').toLowerCase()}`}>{diagnosisOutcomeLabels[item.outcome] || item.outcome}</span></div>
        <small>{date(item.createdAt)}{item.actorName ? ` · ${item.actorName}` : ''}{item.actorJobTitle ? ` · ${jobTitleLabels[item.actorJobTitle] || item.actorJobTitle}` : ''}{item.shareWithOwner ? ' · Araç sahibiyle paylaşılıyor' : ''}</small>
        {item.note && <p>{item.note}</p>}
      </article>)}</div>
    </section>}
    {activities.length > 0 && <section className="service-log-block">
      <div className="panel-head"><div><h3>Servis günlüğü</h3><p>Yapılan işlemler, değişen parçalar ve takip notları</p></div></div>
      <div className="service-log-list">{activities.map(item => <article key={item.id}>
        <div className="service-log-item-head"><b>{activityTypeLabels[item.type] || item.type}</b>{item.type === 'PartReplaced' && (item.partName || Number(item.quantity) > 1) && <span className="part-usage-tag">{item.partName ? `${item.partName} × ${item.quantity}` : `${item.quantity} adet`}</span>}</div>
        <p className="activity-summary">{item.summary}</p>
        <small>{date(item.createdAt)}{item.actorName ? ` · ${item.actorName}` : ''}{item.actorJobTitle ? ` · ${jobTitleLabels[item.actorJobTitle] || item.actorJobTitle}` : ''}{item.shareWithOwner ? ' · Araç sahibiyle paylaşılıyor' : ''}</small>
        {item.note && <p>{item.note}</p>}
        {item.type === 'PartReplaced' && item.partName && <small className="stock-deduct-note">Stoktan düşüldü: {item.partName} × {item.quantity}</small>}
        {item.type === 'FollowUp' && <p>Takip: {item.dueAtMileage ? `${item.dueAtMileage.toLocaleString('tr-TR')} km` : ''}{item.dueAt ? `${item.dueAtMileage ? ' · ' : ''}${date(item.dueAt)}` : ''}</p>}
      </article>)}</div>
    </section>}
    {(order.status === 'InProgress' || order.status === 'QualityCheck') && <section className="service-log-block">
      <div className="panel-head"><div><h3>Günlüğe işlem ekle</h3><p>{canUseInventory ? 'İşlem türünü seçin; değişen parça seçildiğinde stok otomatik düşülür.' : 'İşlem türünü seçin; değişen parçayı serbest metinle kaydedin, stok düşümü yapılmaz.'}</p></div></div>
      <form className="service-log-form" onSubmit={e => void saveActivity(e)}>
        <div className="activity-types">{activityTypes.map(type => <button type="button" key={type} className={`activity-type-chip ${activityType === type ? 'selected' : ''}`} onClick={() => setActivityType(type)}>{activityTypeLabels[type]}</button>)}</div>
        <div className="form-grid">
          {activityType === 'PartReplaced' && (canUseInventory ? <>
            <label>Stoktan parça<select value={partId} onChange={e => setPartId(e.target.value)} required><option value="">Parça seçin</option>{parts.map((part: any) => <option key={part.id} value={part.id} disabled={Number(part.quantityOnHand) <= 0}>{partOptionLabel(part)}</option>)}</select></label>
            <label>Miktar<input name="partQuantity" type="number" min="0.001" step="any" value={partQuantity} onChange={e => setPartQuantity(e.target.value)} required /></label>
            {selectedPart && <div className="span-two stock-pick-note">Stokta <b>{qty(selectedPart.quantityOnHand)} {selectedPart.unit}</b>{selectedPart.unitsPerPackage ? ` (${qty(Number(selectedPart.quantityOnHand) * Number(selectedPart.unitsPerPackage))} adet)` : ''} var. Kaydettiğinizde <b>{qty(partQuantityNumber)} {selectedPart.unit}</b> stoktan düşülecek.</div>}
            {insufficientStock && <div className="form-warning span-two">Seçilen miktar stokta yok. Miktarı azaltın veya stok girişi yapın.</div>}
          </> : <>
            <label className="span-two">Değişen parça adı<input name="partName" required placeholder="Örn. Ön fren balatası" /></label>
            <label>Miktar<input name="partQuantity" type="number" min="0.001" step="any" value={partQuantity} onChange={e => setPartQuantity(e.target.value)} required /></label>
            <div className="span-two stock-pick-note">Stok takibi bu planda kapalı. Parça adı servis günlüğüne yazılır; stok düşümü yapılmaz.</div>
          </>)}
          <label className="span-two">{activityType === 'FollowUp' ? 'Takip açıklaması' : 'Özet'}<input name="activitySummary" placeholder={activityType === 'PartReplaced' ? 'Boş bırakırsanız “parça değiştirildi” olarak kaydedilir' : activityType === 'FollowUp' ? 'Örn. 15.000 km sonra bakım' : 'Örn. Ön fren balataları kontrol edildi'} /></label>
          <label className="span-two">Not<textarea name="activityNote" rows={2} placeholder="Ölçüm, kalan ömür veya dikkat edilmesi gerekenler" /></label>
          {activityType === 'FollowUp' && <>
            <label>Sonraki bakım km<input name="dueAtMileage" type="number" min="0" step="1" placeholder="İsteğe bağlı" /></label>
            <label>Sonraki bakım tarihi<input name="dueAt" type="date" /></label>
          </>}
          <label className="checkbox-row span-two"><input type="checkbox" name="shareActivity" /> Araç sahibiyle paylaş</label>
        </div>
        {activityError && <div className="form-error" role="alert">{activityError}</div>}
        <div className="modal-actions"><button className="button button-primary" disabled={activityBusy || insufficientStock}>{activityBusy ? 'Kaydediliyor…' : activityType === 'PartReplaced' ? (canUseInventory ? 'Parçayı uygula ve stoktan düş' : 'Değişen parçayı kaydet') : 'Günlüğe ekle'}</button></div>
      </form>
    </section>}
  </section>
}

function OrderDetailModal({ order, close, changeStatus, act, session, parts, technicians, onPartUsed, onOrderUpdated, onStockRefresh }: { order: any; close: () => void; changeStatus: (status: string, note?: string, paymentMethod?: string, warrantyMonths?: number | null, warrantyKmLimit?: number | null) => Promise<void>; act: Act; session: Session; parts: any[]; technicians: any[]; onPartUsed?: (partId: string, quantity: number) => void; onOrderUpdated?: (detail: any) => void; onStockRefresh?: () => void }) {
  const total = order.lines.reduce((s: number, l: any) => s + l.quantity * l.unitPrice, 0)
  const currentIndex = workOrderFlow.indexOf(order.status)
  const canManuallyApprove = ['Owner', 'Manager'].includes(session.membershipRole || '')
  const [approvalNote, setApprovalNote] = useState('')
  const [approvalBusy, setApprovalBusy] = useState(false)
  const [documents, setDocuments] = useState<any[]>(order.documents || [])
  const beforeDocuments = documents.filter((document: any) => !String(document.category || '').startsWith('AfterService'))
  const afterDocuments = documents.filter((document: any) => String(document.category || '').startsWith('AfterService'))
  const isReceived = order.status === 'Received'
  const isCancelled = order.status === 'Cancelled'
  const diagnosisCount = (order.diagnoses?.length || 0) + (order.activities?.length || 0)
  const showDiagnosis = diagnosisCount > 0 || (!isReceived && !isCancelled)
  const showLines = order.lines.length > 0 || (!isReceived && !isCancelled)
  const showAfterDocuments = ['QualityCheck', 'Completed', 'Delivered'].includes(order.status)
  const showChangeHistory = order.changeHistory?.length > 0
  const documentRows = (items: any[]) => <div className="doc-list">{items.map((document: any) => <div className="doc-row" key={document.id}><span className="doc-icon">{document.contentType.startsWith('image/') ? '▧' : '▤'}</span><b>{document.fileName}</b><small>{documentCategoryLabels[document.category] || document.category} · {(document.sizeBytes / 1024).toFixed(0)} KB</small>{document.sharedWithOwner && <span className="shared-tag">Araç sahibiyle paylaşılıyor</span>}<a href={`/api/v1/work-orders/${order.id}/documents/${document.id}`} target="_blank">Aç ↗</a></div>)}</div>
  const [portalInvite, setPortalInvite] = useState<any>(null)
  const [qualityChecks, setQualityChecks] = useState<any[]>([])
  const [qualityError, setQualityError] = useState('')
  const [qualitySaved, setQualitySaved] = useState(false)
  const [qualityBusy, setQualityBusy] = useState(false)
  useEffect(() => { setApprovalNote('') }, [order.id, order.status])
  useEffect(() => {
    if (order.status !== 'QualityCheck') { setQualityChecks([]); setQualitySaved(false); return }
    let alive = true
    setQualityError('')
    void api<any[]>(`/work-orders/${order.id}/quality-check`).then(items => {
      if (!alive) return
      setQualityChecks(items)
      setQualitySaved(items.length === 5 && items.every(x => Boolean(x.checkedAt)))
    }).catch(e => { if (alive) setQualityError(e instanceof Error ? e.message : 'Kalite kontrolü yüklenemedi.') })
    return () => { alive = false }
  }, [order.id, order.status])
  const saveQuality = async () => {
    setQualityBusy(true); setQualityError('')
    try {
      const result = await api<any[]>(`/work-orders/${order.id}/quality-check`, { method: 'PUT', body: JSON.stringify({ items: qualityChecks.map(x => ({ code: x.code, result: x.result, note: x.note || null, shareWithOwner: Boolean(x.shareWithOwner) })) }) })
      setQualityChecks(result); setQualitySaved(true)
    } catch (e) { setQualityError(e instanceof Error ? e.message : 'Kontrol listesi kaydedilemedi.') }
    finally { setQualityBusy(false) }
  }
  const [published, setPublished] = useState(Boolean(order.historyPublished))
  useEffect(() => setPublished(Boolean(order.historyPublished)), [order.id, order.historyPublished])
  const [claimLink, setClaimLink] = useState<any>(null)
  const [claimBusy, setClaimBusy] = useState(false)
  const [claimError, setClaimError] = useState('')
  const [claimCopied, setClaimCopied] = useState(false)
  useEffect(() => { setClaimLink(null); setClaimError(''); setClaimCopied(false) }, [order.id])
  const claimUrl = claimLink?.token
    ? `${window.location.origin}/?portalInvite=${encodeURIComponent(claimLink.token)}${claimLink.customerEmail ? `&email=${encodeURIComponent(claimLink.customerEmail)}` : ''}`
    : ''
  const createClaimLink = async () => {
    setClaimBusy(true); setClaimError('')
    try { setClaimLink(await api(`/work-orders/${order.id}/claim-link`, { method: 'POST' })); setClaimCopied(false) }
    catch (e) { setClaimError(e instanceof Error ? e.message : 'Araç sahibi bağlantısı oluşturulamadı.') }
    finally { setClaimBusy(false) }
  }
  const publishHistory = async () => {
    if (published) return
    const saved = await act(() => api(`/work-orders/${order.id}/publish-history`, json({ summary: order.lines.map((x: any) => x.description).join(', '), documentsShared: documents.some(d => d.sharedWithOwner) })), 'Servis ziyareti araç geçmişine eklendi.')
    if (saved) setPublished(true)
  }
  const approveManually = async () => {
    if (!approvalNote.trim() || approvalBusy) return
    setApprovalBusy(true)
    try { await changeStatus('Approved', approvalNote.trim()) }
    finally { setApprovalBusy(false) }
  }
  const actionLabel = (target: string) => {
    if (target === 'Cancelled') return 'İptal et'
    if (target === 'Diagnosis') return 'Arıza tespitine al'
    if (target === 'AwaitingApproval') return 'Onaya gönder'
    if (target === 'InProgress') return order.status === 'QualityCheck' ? 'İşleme geri gönder' : 'İşleme başla'
    if (target === 'QualityCheck') return 'Kalite kontrolüne al'
    if (target === 'Completed') return 'İşi tamamla'
    if (target === 'Delivered') return 'Teslim edildi'
    return statusLabels[target] || target
  }
  const incomeMessage = order.deliveryIncomeRecorded
    ? `${order.number} · ${order.customer.name} · ${order.vehicle.plate} bilgileriyle “Servis geliri” olarak gelir & gider ekranına işlendi.`
    : order.status === 'Delivered'
      ? 'Gelir kaydı henüz görünmüyor. Sayfayı yenileyerek kontrol edin.'
      : total > 0
        ? 'Araç teslim edildiğinde bu tutar; iş emri, müşteri ve araç bilgileriyle otomatik gelir kaydına eklenir.'
        : 'İş emri tutarı sıfır olduğu için gelir kaydı oluşturulmayacak.'
  const canUseInventory = planAllows(session, 'inventory')
  const canManagePayments = ['Owner', 'Manager', 'Accountant'].includes(session.membershipRole || '') && planAllows(session, 'finance')
  const canManageWarranty = ['Owner', 'Manager'].includes(session.membershipRole || '')
  const canAddLine = !['Completed', 'Delivered', 'Cancelled'].includes(order.status)
  const canEditHeader = !['Delivered', 'Cancelled'].includes(order.status)
  const canOverrideMileage = ['Owner', 'Manager'].includes(session.membershipRole || '')
  const assigneeOptions = [...technicians]
  if (order.assignedUserId && !assigneeOptions.some((item: any) => item.userId === order.assignedUserId))
    assigneeOptions.push({ userId: order.assignedUserId, displayName: order.assignedUserName || 'Atanmış usta' })
  const [editingHeader, setEditingHeader] = useState(false)
  const [headerBusy, setHeaderBusy] = useState(false)
  const [headerError, setHeaderError] = useState('')
  const [headerMileage, setHeaderMileage] = useState('')
  const [headerComplaint, setHeaderComplaint] = useState('')
  const [headerDamage, setHeaderDamage] = useState('')
  const [headerInternal, setHeaderInternal] = useState('')
  const [headerAssignee, setHeaderAssignee] = useState('')
  const [headerReason, setHeaderReason] = useState('')
  const [headerMileageReason, setHeaderMileageReason] = useState('')
  useEffect(() => { setEditingHeader(false); setHeaderError('') }, [order.id])
  const startHeaderEdit = () => {
    setEditingHeader(true); setHeaderError('')
    setHeaderMileage(order.mileage == null ? '' : String(order.mileage))
    setHeaderComplaint(order.customerComplaint || '')
    setHeaderDamage(order.damageNotes || '')
    setHeaderInternal(order.internalNotes || '')
    setHeaderAssignee(order.assignedUserId || '')
    setHeaderReason('')
    setHeaderMileageReason('')
  }
  const saveHeader = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (headerBusy) return
    const mileage = headerMileage.trim() === '' ? null : Number(headerMileage)
    if (mileage !== null && (!Number.isFinite(mileage) || mileage < 0)) { setHeaderError('Kilometre sıfırdan küçük olamaz.'); return }
    setHeaderBusy(true); setHeaderError('')
    const saved = await act(async () => {
      await api(`/work-orders/${order.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          mileage: mileage === null ? null : Math.trunc(mileage),
          customerComplaint: headerComplaint.trim() || null,
          damageNotes: headerDamage.trim() || null,
          internalNotes: headerInternal.trim() || null,
          assignedUserId: headerAssignee || null,
          changeReason: headerReason.trim() || null,
          mileageOverrideReason: headerMileageReason.trim() || null
        })
      })
      const detail = await api(`/work-orders/${order.id}`)
      onOrderUpdated?.(detail)
    }, 'İş emri bilgileri güncellendi.')
    if (saved) setEditingHeader(false)
    setHeaderBusy(false)
  }
  const [lineFormType, setLineFormType] = useState<'Part' | 'Labor' | ''>('')
  const [lineBusy, setLineBusy] = useState(false)
  const [lineError, setLineError] = useState('')
  const [newLinePartId, setNewLinePartId] = useState('')
  const [newLineDescription, setNewLineDescription] = useState('')
  const [newLineQuantity, setNewLineQuantity] = useState('1')
  const [newLinePrice, setNewLinePrice] = useState('0')
  const [templates, setTemplates] = useState<any[]>([])
  const [selectedTemplate, setSelectedTemplate] = useState('')
  const [templateBusy, setTemplateBusy] = useState(false)
  const [printing, setPrinting] = useState(false)
  const [printingDoc, setPrintingDoc] = useState('')
  const [paymentAmount, setPaymentAmount] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('Cash')
  const [paymentBusy, setPaymentBusy] = useState(false)
  const [deliveryOpen, setDeliveryOpen] = useState(false)
  const [deliveryMethod, setDeliveryMethod] = useState('Cash')
  const [deliveryWarrantyMonths, setDeliveryWarrantyMonths] = useState('')
  const [deliveryWarrantyKm, setDeliveryWarrantyKm] = useState('')
  const [warrantyBusy, setWarrantyBusy] = useState(false)
  const [tab, setTab] = useState<'work' | 'lines' | 'documents' | 'history' | 'contact'>('work')
  useEffect(() => { setTab('work') }, [order.id])
  useEffect(() => {
    let alive = true
    if (!canAddLine) { setTemplates([]); return () => { alive = false } }
    void api<any[]>('/work-order-templates').then(rows => { if (alive) setTemplates(rows) }).catch(() => undefined)
    return () => { alive = false }
  }, [order.id, canAddLine])
  const startLine = (type: 'Part' | 'Labor') => {
    setLineFormType(current => current === type ? '' : type)
    setNewLinePartId(''); setNewLineDescription(''); setNewLineQuantity('1'); setNewLinePrice('0'); setLineError('')
  }
  const pickNewLinePart = (id: string) => {
    setNewLinePartId(id)
    const part = parts.find((item: any) => item.id === id)
    if (part) {
      setNewLineDescription(partDisplayName(part))
      setNewLinePrice(String(part.salePrice ?? 0))
    } else {
      setNewLineDescription('')
      setNewLinePrice('0')
    }
  }
  const addLine = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (lineBusy || !lineFormType) return
    const description = newLineDescription.trim()
    const quantity = Number(newLineQuantity) || 0
    const unitPrice = Number(newLinePrice) || 0
    if (!description) { setLineError('Kalem açıklaması girin.'); return }
    if (quantity <= 0) { setLineError('Miktar sıfırdan büyük olmalı.'); return }
    if (unitPrice < 0) { setLineError('Birim fiyat negatif olamaz.'); return }
    if (lineFormType === 'Part' && canUseInventory && !newLinePartId) { setLineError('Stoktan bir parça seçin.'); return }
    setLineBusy(true); setLineError('')
    const saved = await act(async () => {
      await api(`/work-orders/${order.id}/lines`, json({ type: lineFormType, description, quantity, unitPrice, partId: lineFormType === 'Part' && canUseInventory ? newLinePartId || null : null }))
      if (lineFormType === 'Part' && canUseInventory && newLinePartId && ['InProgress', 'QualityCheck'].includes(order.status)) onPartUsed?.(newLinePartId, quantity)
      const detail = await api(`/work-orders/${order.id}`)
      onOrderUpdated?.(detail)
    }, 'İş kalemi eklendi.')
    if (saved) {
      setLineFormType(''); setNewLinePartId(''); setNewLineDescription(''); setNewLineQuantity('1'); setNewLinePrice('0')
    }
    setLineBusy(false)
  }
  const applyTemplate = async () => {
    if (!selectedTemplate || templateBusy) return
    setTemplateBusy(true)
    const saved = await act(async () => {
      await api(`/work-orders/${order.id}/apply-template`, json({ templateId: selectedTemplate }))
      const detail = await api(`/work-orders/${order.id}`)
      onOrderUpdated?.(detail)
      onStockRefresh?.()
    }, 'Şablon iş emrine uygulandı.')
    if (saved) setSelectedTemplate('')
    setTemplateBusy(false)
  }
  const printReceipt = async () => {
    if (printing) return
    setPrinting(true)
    try {
      await act(async () => {
        const profile = await api<any>('/account/profile')
        printDeliveryReceipt({
          order,
          business: {
            name: profile.businessName, phone: profile.businessPhone, city: profile.businessCity,
            district: profile.businessDistrict, address: profile.businessAddress, postalCode: profile.businessPostalCode
          }
        })
      })
    } finally { setPrinting(false) }
  }
  const printDocument = async (kind: 'intake' | 'quote' | 'payment') => {
    if (printingDoc) return
    setPrintingDoc(kind)
    await act(async () => {
      const profile = await api<any>('/account/profile')
      const business = {
        name: profile.businessName, phone: profile.businessPhone, city: profile.businessCity,
        district: profile.businessDistrict, address: profile.businessAddress, postalCode: profile.businessPostalCode
      }
      if (kind === 'intake') printIntakeReceipt({ order, business })
      else if (kind === 'quote') printQuote({ order, business })
      else {
        const entries = await api<any[]>('/cash-entries')
        printPaymentReceipt({ order, business, payments: entries.filter((entry: any) => entry.workOrderId === order.id && entry.type === 'Income') })
      }
    })
    setPrintingDoc('')
  }
  const savePayment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (paymentBusy) return
    const amount = Number(paymentAmount)
    if (!Number.isFinite(amount) || amount <= 0) return
    setPaymentBusy(true)
    await act(async () => {
      await api(`/work-orders/${order.id}/payments`, json({ amount, paymentMethod }))
      const detail = await api(`/work-orders/${order.id}`)
      onOrderUpdated?.(detail)
      setPaymentAmount('')
    }, 'Tahsilat kaydedildi.')
    setPaymentBusy(false)
  }
  const saveWarranty = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (warrantyBusy) return
    const form = new FormData(event.currentTarget)
    setWarrantyBusy(true)
    await act(async () => {
      await api(`/work-orders/${order.id}/warranty`, {
        method: 'PUT',
        body: JSON.stringify({
          months: form.get('months') ? Number(form.get('months')) : null,
          kmLimit: form.get('km') ? Number(form.get('km')) : null
        })
      })
      const detail = await api(`/work-orders/${order.id}`)
      onOrderUpdated?.(detail)
    }, 'Garanti bilgisi kaydedildi.')
    setWarrantyBusy(false)
  }
  const [editingLineId, setEditingLineId] = useState('')
  const [editType, setEditType] = useState<'Part' | 'Labor'>('Part')
  const [editBusy, setEditBusy] = useState(false)
  const [editError, setEditError] = useState('')
  const [editPartId, setEditPartId] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [editQuantity, setEditQuantity] = useState('1')
  const [editPrice, setEditPrice] = useState('0')
  const newLinePart = parts.find((item: any) => item.id === newLinePartId)
  const editPart = parts.find((item: any) => item.id === editPartId)
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null)
  const startEditLine = (line: any) => {
    setLineFormType(''); setLineError('')
    setEditingLineId(line.id)
    setEditType(line.type === 'Labor' ? 'Labor' : 'Part')
    setEditPartId(line.partId || '')
    setEditDescription(line.description || '')
    setEditQuantity(String(line.quantity ?? 1))
    setEditPrice(String(line.unitPrice ?? 0))
    setEditError('')
  }
  const cancelEditLine = () => { setEditingLineId(''); setEditError('') }
  const pickEditPart = (id: string) => {
    setEditPartId(id)
    const part = parts.find((item: any) => item.id === id)
    if (part) {
      setEditDescription(partDisplayName(part))
      setEditPrice(String(part.salePrice ?? 0))
    }
  }
  const saveLine = async (event: FormEvent<HTMLFormElement>, line: any) => {
    event.preventDefault()
    if (editBusy) return
    const description = editDescription.trim()
    const quantity = Number(editQuantity) || 0
    const unitPrice = Number(editPrice) || 0
    if (!description) { setEditError('Kalem açıklaması girin.'); return }
    if (quantity <= 0) { setEditError('Miktar sıfırdan büyük olmalı.'); return }
    if (unitPrice < 0) { setEditError('Birim fiyat negatif olamaz.'); return }
    if (editType === 'Part' && canUseInventory && !editPartId) { setEditError('Stoktan bir parça seçin.'); return }
    setEditBusy(true); setEditError('')
    const saved = await act(async () => {
      await api(`/work-orders/${order.id}/lines/${line.id}`, { method: 'PUT', body: JSON.stringify({ type: editType, description, quantity, unitPrice, partId: editType === 'Part' && canUseInventory ? editPartId || null : null }) })
      const detail = await api(`/work-orders/${order.id}`)
      onOrderUpdated?.(detail)
      onStockRefresh?.()
    }, 'İş kalemi güncellendi.')
    if (saved) setEditingLineId('')
    setEditBusy(false)
  }
  const removeLine = (line: any) => {
    setConfirmRequest({
      title: 'İş kalemi silinsin mi?',
      body: `“${line.description}” kalemi iş emrinden kaldırılacak.${line.stockDeducted ? ' Kalemde kullanılan stok stoğa geri eklenecek.' : ''} Bu işlem geri alınamaz.`,
      confirmLabel: 'Kalemi sil',
      run: async () => {
        if (await act(async () => {
          await api(`/work-orders/${order.id}/lines/${line.id}`, { method: 'DELETE' })
          const detail = await api(`/work-orders/${order.id}`)
          onOrderUpdated?.(detail)
          onStockRefresh?.()
        }, 'İş kalemi silindi.')) {
          setEditingLineId('')
        }
      }
    })
  }
  return <><Modal title={order.number} close={close} wide><div className="order-detail order-detail-v2" data-tab={tab}>
    <div className="order-detail-top">
      <div><span className="subtle-label">MÜŞTERİ / ARAÇ</span><h2>{order.customer.name}</h2><p>{order.vehicle.plate} · {order.vehicle.make} {order.vehicle.model} · {order.mileage ? `${order.mileage.toLocaleString('tr-TR')} km` : 'km girilmedi'}</p></div>
      <div className="order-detail-status"><StatusBadge value={order.status} stockWaiting={Boolean(order.stockShortages?.length)} /><b>{money(total)}</b></div>
    </div>
    <div className="order-facts">
      <div><span>Açılış</span><b>{date(order.openedAt)}</b></div>
      <div><span>Usta</span><b>{order.assignedUserName || 'Atanmadı'}</b></div>
      <div><span>İş kalemi</span><b>{order.lines.length}</b></div>
    </div>
    {order.vehicleWarranty?.active && <div className="warranty-banner">
      <span className="warranty-banner-icon">◈</span>
      <div><b>Bu araçta aktif garanti var</b><p>{order.vehicleWarranty.workOrderNumber} · {order.vehicleWarranty.endsAt ? `${dateOnly(order.vehicleWarranty.endsAt)} tarihine kadar` : 'Süre sınırı yok'}{order.vehicleWarranty.kmLimit ? ` · ${order.vehicleWarranty.kmLimit.toLocaleString('tr-TR')} km` : ''}{order.vehicleWarranty.latestMileage != null ? ` · son ${order.vehicleWarranty.latestMileage.toLocaleString('tr-TR')} km` : ''}{order.vehicleWarranty.remainingKm != null ? ` · kalan ${order.vehicleWarranty.remainingKm.toLocaleString('tr-TR')} km` : ''}</p></div>
    </div>}
    {order.stockShortages?.length > 0 && <div className="stock-shortages"><b>Stok bekliyor</b><span>İşlem başlamadan önce aşağıdaki parçalar tamamlanmalı:</span>{order.stockShortages.map((item: any) => <small key={item.partId || item.partName}>{item.partName}: gerekli {item.requiredQuantity}, mevcut {item.availableQuantity}, eksik {item.missingQuantity}</small>)}</div>}
    <div className="order-tabs" role="tablist" aria-label="İş emri bölümleri">
      {([['work', 'İş'], ['lines', `Kalemler${order.lines.length ? ` (${order.lines.length})` : ''}`], ['documents', `Belgeler${documents.length ? ` (${documents.length})` : ''}`], ['history', 'Geçmiş'], ['contact', 'İletişim']] as const).map(([key, label]) =>
        <button key={key} type="button" role="tab" aria-selected={tab === key} className={`order-tab ${tab === key ? 'active' : ''}`} onClick={() => setTab(key)}>{label}</button>)}
    </div>
    <DetailSection title="Süreç takibi" subtitle={statusLabels[order.status] || order.status} icon={<ClipboardList size={16} />} badge={order.status === 'Cancelled' ? 'İptal' : `${currentIndex + 1} / ${workOrderFlow.length}`} defaultOpen={isReceived} className="order-tab-pane tab-work">
      <section className="order-roadmap-panel">
        <div className="roadmap-head"><div><span className="subtle-label">İŞ EMRİ YOL HARİTASI</span><h3>{statusLabels[order.status] || order.status}</h3></div></div>
        <div className={`order-roadmap${order.status === 'Cancelled' ? ' is-cancelled' : ''}`}>{workOrderFlow.map((step, index) => {
          const done = order.status !== 'Cancelled' && index < currentIndex
          const current = order.status !== 'Cancelled' && index === currentIndex
          return <div className={`roadmap-step${done ? ' done' : ''}${current ? ' current' : ''}`} key={step}><span className="roadmap-dot">{done ? '✓' : index + 1}</span><b>{statusLabels[step]}</b></div>
        })}</div>
        <div className={`roadmap-hint${order.status === 'Cancelled' ? ' cancelled' : ''}`}><span>i</span><p>{workOrderStepHints[order.status]}</p></div>
      </section>
    </DetailSection>
    <DetailSection title="Servis özeti" subtitle="Şikâyet, kabul notu ve servis içi not" icon={<CarFront size={16} />} defaultOpen={isReceived} className="order-tab-pane tab-work">
      {editingHeader ? <form className="header-edit-form" onSubmit={e => void saveHeader(e)}>
        <div className="header-edit-head"><b>İş emri bilgilerini düzenle</b><small>Değişiklikler kim, ne zaman ve önce/sonra değerleriyle denetim kaydına yazılır.</small></div>
        <div className="form-grid">
          <label>Kilometre<input type="number" min="0" step="1" value={headerMileage} onChange={e => setHeaderMileage(e.target.value)} placeholder="128500" /></label>
          {session.maxUsers === 1 ? <div className="auto-assignee"><span className="field-label">Usta ataması</span><b>{session.displayName}</b><small>Tek kullanıcılı pakette işler otomatik olarak size atanır.</small></div>
            : <label>Usta ataması<select value={headerAssignee} onChange={e => setHeaderAssignee(e.target.value)}><option value="">Henüz atanmadı</option>{assigneeOptions.map((item: any) => <option key={item.userId} value={item.userId}>{item.displayName}</option>)}</select></label>}
          <label className="span-two">Müşteri şikâyeti<textarea rows={2} maxLength={2000} value={headerComplaint} onChange={e => setHeaderComplaint(e.target.value)} placeholder="Araç kabulünde aktarılan şikâyet" /></label>
          <label className="span-two">Hasar / kabul notu<textarea rows={2} maxLength={2000} value={headerDamage} onChange={e => setHeaderDamage(e.target.value)} placeholder="Görülen hasar ve teslim alınan eşyalar" /></label>
          <label className="span-two">Servis içi not <span className="optional">Müşteriye gösterilmez</span><textarea rows={2} maxLength={2000} value={headerInternal} onChange={e => setHeaderInternal(e.target.value)} placeholder="Usta veya servis ekibi için" /></label>
          {canOverrideMileage && <label className="span-two">Kilometre düzeltme gerekçesi <span className="optional">Yalnızca önceki kayıttan düşükse zorunlu</span><input maxLength={500} value={headerMileageReason} onChange={e => setHeaderMileageReason(e.target.value)} placeholder="Örn. kilometre sayacı değiştirildi" /></label>}
          <label className="span-two">Değişiklik notu <span className="optional">Denetim kaydına eklenir</span><input maxLength={500} value={headerReason} onChange={e => setHeaderReason(e.target.value)} placeholder="Örn. müşteri telefonla şikâyetini güncelledi" /></label>
        </div>
        {headerError && <div className="form-error" role="alert">{headerError}</div>}
        <div className="line-add-actions"><button type="button" className="button button-light" disabled={headerBusy} onClick={() => setEditingHeader(false)}>Vazgeç</button><button className="button button-primary" disabled={headerBusy}>{headerBusy ? 'Kaydediliyor…' : 'Bilgileri kaydet'}</button></div>
      </form> : <>
        <div className="detail-columns"><div><span className="subtle-label">MÜŞTERİ ŞİKÂYETİ</span><p>{order.customerComplaint || 'Belirtilmedi'}</p></div><div><span className="subtle-label">HASAR / KABUL</span><p>{order.damageNotes || 'Belirtilmedi'}</p></div></div>
        {order.internalNotes && <div className="internal-note"><b>🔒 Servis içi not</b><p>{order.internalNotes}</p></div>}
        {canEditHeader && <div className="detail-edit-bar"><button type="button" className="button button-light button-small" onClick={startHeaderEdit}>✎ Bilgileri düzenle</button><small>Kilometre, şikâyet, notlar ve usta ataması</small></div>}
      </>}
    </DetailSection>
    <DetailSection title="Yazdırılabilir belgeler" subtitle="Kabul fişi, fiyat teklifi ve tahsilat makbuzu" icon={<Package size={16} />} defaultOpen={false} className="order-tab-pane tab-documents">
      <div className="print-doc-list">
        <button type="button" className="print-doc-card" onClick={() => void printDocument('intake')} disabled={printingDoc !== ''}>
          <span className="print-doc-icon">▤</span><span className="print-doc-copy"><b>Araç kabul fişi</b><small>Müşteri ve araç bilgileri, teslim imzası</small></span><i>{printingDoc === 'intake' ? '…' : '↗'}</i>
        </button>
        <button type="button" className="print-doc-card" onClick={() => void printDocument('quote')} disabled={printingDoc !== '' || !order.lines.length}>
          <span className="print-doc-icon">₺</span><span className="print-doc-copy"><b>Fiyat teklifi</b><small>Kalem dökümü, toplam ve onay alanı</small></span><i>{printingDoc === 'quote' ? '…' : '↗'}</i>
        </button>
        <button type="button" className="print-doc-card" onClick={() => void printDocument('payment')} disabled={printingDoc !== '' || !Number(order.collectedAmount) || !canManagePayments}>
          <span className="print-doc-icon">✓</span><span className="print-doc-copy"><b>Tahsilat makbuzu</b><small>Tahsil edilen tutarlar ve kalan bakiye</small></span><i>{printingDoc === 'payment' ? '…' : '↗'}</i>
        </button>
      </div>
    </DetailSection>
    <DetailSection title="Belgeler ve fotoğraflar (işlem öncesi)" subtitle="Kabul fotoğrafları, teklifler ve servis raporları" icon={<Package size={16} />} badge={`${beforeDocuments.length} dosya`} defaultOpen={isReceived} className="order-tab-pane tab-documents">
      <div className="docs-block docs-block-inline">
        {beforeDocuments.length > 0
          ? documentRows(beforeDocuments)
          : <div className="line-empty">Henüz işlem öncesi belge yok. Fotoğraf veya belge eklemek isteğe bağlıdır.</div>}
        <DocumentUploader orderId={order.id} phase="before" act={act} onUploaded={setDocuments} />
      </div>
    </DetailSection>
    {showDiagnosis && <DetailSection title="Arıza tespiti ve servis günlüğü" subtitle="Kontroller, yapılan işlemler ve değişen parçalar" icon={<ClipboardList size={16} />} badge={`${diagnosisCount} kayıt`} defaultOpen={['Diagnosis', 'InProgress'].includes(order.status)} className="order-tab-pane tab-work">
      <WorkOrderServiceLog order={order} canDiagnose={['Owner', 'Manager', 'Technician'].includes(session.membershipRole || '')} canUseInventory={canUseInventory} parts={parts} onPartUsed={onPartUsed} onOrderUpdated={onOrderUpdated} />
    </DetailSection>}
    {showLines && <DetailSection title="İş kalemleri ve tutar" subtitle={`${order.lines.length} kalem · birden fazla parça ekleyebilirsiniz`} icon={<Wrench size={16} />} badge={`${order.lines.length} kalem`} defaultOpen={!isReceived && !isCancelled} className="order-tab-pane tab-lines">
      <div className="line-list line-list-v2">{order.lines.map((l: any) => editingLineId === l.id
        ? <form className="line-add-form line-edit-form" key={l.id} onSubmit={e => void saveLine(e, l)}>
            <div className="line-edit-head"><span className={`line-type line-type-${editType.toLowerCase()}`}>{editType === 'Labor' ? 'İşçilik' : 'Parça'}</span><b>Kalemi düzenle</b></div>
            <div className="form-grid">
              {editType === 'Part' && canUseInventory && <label className="span-two">Stoktan parça<select value={editPartId} onChange={e => pickEditPart(e.target.value)} required><option value="">Parça seçin</option>{parts.map((part: any) => <option key={part.id} value={part.id}>{partOptionLabel(part)}</option>)}</select></label>}
              <label className="span-two">{editType === 'Part' && !canUseInventory ? 'Parça adı' : 'Açıklama'}<input value={editDescription} onChange={e => setEditDescription(e.target.value)} required /></label>
              <label>Miktar{editPart && isPackageUnit(editPart.unit) ? ` (${editPart.unit})` : ''}<input type="number" min="0.001" step="any" value={editQuantity} onChange={e => setEditQuantity(e.target.value)} required /></label>
              <label>Birim fiyat (₺)<input type="number" min="0" step="0.01" value={editPrice} onChange={e => setEditPrice(e.target.value)} required /></label>
            </div>
            {editType === 'Part' && canUseInventory && editPart && isPackageUnit(editPart.unit) && editPart.unitsPerPackage && <div className="stock-pick-note">1 {editPart.unit} = {qty(editPart.unitsPerPackage)} adet. Miktarı {editPart.unit} cinsinden girin.</div>}
            {editType === 'Part' && !canUseInventory && <div className="stock-pick-note">Bu planda stok takibi kapalı. Parça adı ve fiyatı elle girilir; stok düşümü yapılmaz.</div>}
            {l.stockDeducted && <div className="stock-pick-note">Bu kalemin stoğu daha önce düşüldü. Kaydettiğinizde eski miktar stoğa geri eklenir, yeni miktar yeniden düşülür.</div>}
            {editError && <div className="form-error" role="alert">{editError}</div>}
            <div className="line-add-actions"><button type="button" className="button button-light" disabled={editBusy} onClick={cancelEditLine}>Vazgeç</button><button className="button button-primary" disabled={editBusy}>{editBusy ? 'Kaydediliyor…' : 'Değişikliği kaydet'}</button></div>
          </form>
        : <div className="line-row" key={l.id}>
            <span className={`line-type line-type-${String(l.type).toLowerCase()}`}>{l.type === 'Labor' ? 'İşçilik' : 'Parça'}</span>
            <div className="line-description"><b>{l.description}</b>{l.type === 'Part' && <small>{l.partId ? (l.stockDeducted ? 'Stoktan düşüldü' : 'Stoktan düşülecek') : 'Stok dışı / elle girilen parça'}</small>}</div>
            <span className="line-qty">{l.quantity} × {money(l.unitPrice)}</span>
            <strong>{money(l.quantity * l.unitPrice)}</strong>
            <div className="line-actions">{canAddLine && <>
              <button type="button" className="line-action" title="Kalemi düzenle" aria-label={`${l.description} kalemini düzenle`} onClick={() => startEditLine(l)}>✎</button>
              <button type="button" className="line-action line-action-danger" title="Kalemi sil" aria-label={`${l.description} kalemini sil`} onClick={() => removeLine(l)}>✕</button>
            </>}</div>
          </div>)}</div>
      {order.lines.length === 0 && <div className="line-empty">Henüz iş kalemi yok.{canAddLine ? ' Aşağıdan parça veya işçilik ekleyin.' : ''}</div>}
      <div className="detail-total"><span>Genel toplam</span><b>{money(total)}</b></div>
      {canManagePayments && <div className="payment-panel">
        <div className="payment-summary">
          <div><small>Toplam</small><b>{money(total)}</b></div>
          <div><small>Tahsil edilen</small><b>{money(order.collectedAmount)}</b></div>
          <div><small>Kalan</small><b>{money(order.remainingAmount)}</b></div>
        </div>
        {Number(order.remainingAmount) > 0 ? <form className="payment-form" onSubmit={event => void savePayment(event)}>
          <label>Tahsilat tutarı (₺)<input type="number" min="0.01" step="0.01" max={Number(order.remainingAmount)} value={paymentAmount} onChange={event => setPaymentAmount(event.target.value)} required placeholder={String(order.remainingAmount)} /></label>
          <label>Ödeme yöntemi<select value={paymentMethod} onChange={event => setPaymentMethod(event.target.value)}><option value="Cash">Nakit</option><option value="Card">Kart</option><option value="Transfer">Havale / EFT</option><option value="Other">Diğer</option></select></label>
          <button className="button button-primary button-small" disabled={paymentBusy}>{paymentBusy ? 'Kaydediliyor…' : 'Tahsilat kaydet'}</button>
        </form> : <span className="payment-complete">Tahsilat tamamlandı ✓</span>}
      </div>}
      {(order.status === 'Completed' || order.status === 'Delivered') && <div className={`delivery-income-panel ${order.deliveryIncomeRecorded ? 'recorded' : 'pending'}`}><span className="delivery-income-icon">₺</span><div><b>{order.deliveryIncomeRecorded ? 'Gelir kaydı oluşturuldu' : 'Teslimatta otomatik gelir'}</b><p>{incomeMessage}</p></div><strong>{money(total)}</strong></div>}
      {canAddLine && <div className="line-add-block">
        {templates.length > 0 && <div className="template-apply-row">
          <select value={selectedTemplate} onChange={e => setSelectedTemplate(e.target.value)} aria-label="Bakım şablonu">
            <option value="">Bakım şablonu seçin</option>
            {templates.map(template => <option key={template.id} value={template.id}>{template.name} · {template.lines.length} kalem</option>)}
          </select>
          <button type="button" className="button button-light button-small" disabled={!selectedTemplate || templateBusy} onClick={() => void applyTemplate()}>{templateBusy ? 'Uygulanıyor…' : 'Şablonu uygula'}</button>
        </div>}
        <div className="line-add-buttons">
          <button type="button" className={`button button-small ${lineFormType ? 'button-primary' : 'button-light'}`} onClick={() => { setEditingLineId(''); if (lineFormType) { setLineFormType(''); setLineError('') } else startLine('Labor') }}>＋ Kalem ekle</button>
        </div>
        {lineFormType && <form className="line-add-form" onSubmit={e => void addLine(e)}>
          <div className="segmented line-kind-switch" role="group" aria-label="Kalem türü">
            <button type="button" className={lineFormType === 'Labor' ? 'selected' : ''} onClick={() => { setLineFormType('Labor'); setNewLinePartId('') }}>İşçilik</button>
            <button type="button" className={lineFormType === 'Part' ? 'selected' : ''} onClick={() => setLineFormType('Part')}>Parça</button>
          </div>
          <div className="form-grid">
            {lineFormType === 'Part' && canUseInventory && <label className="span-two">Stoktan parça<select value={newLinePartId} onChange={e => pickNewLinePart(e.target.value)} required><option value="">Parça seçin</option>{parts.map((part: any) => <option key={part.id} value={part.id} disabled={Number(part.quantityOnHand) <= 0}>{partOptionLabel(part)}</option>)}</select></label>}
            <label className="span-two">{lineFormType === 'Part' && !canUseInventory ? 'Parça adı' : 'Açıklama'}<input value={newLineDescription} onChange={e => setNewLineDescription(e.target.value)} required placeholder={lineFormType === 'Part' && !canUseInventory ? 'Örn. Ön fren balatası' : 'Örn. Fren sistemi işçiliği'} /></label>
            <label>Miktar{newLinePart && isPackageUnit(newLinePart.unit) ? ` (${newLinePart.unit})` : ''}<input type="number" min="0.001" step="any" value={newLineQuantity} onChange={e => setNewLineQuantity(e.target.value)} required /></label>
            <label>Birim fiyat (₺)<input type="number" min="0" step="0.01" value={newLinePrice} onChange={e => setNewLinePrice(e.target.value)} required /></label>
          </div>
          {lineFormType === 'Part' && canUseInventory && newLinePart && isPackageUnit(newLinePart.unit) && newLinePart.unitsPerPackage && <div className="stock-pick-note">1 {newLinePart.unit} = {qty(newLinePart.unitsPerPackage)} adet. Miktarı {newLinePart.unit} cinsinden girin.</div>}
          {lineFormType === 'Part' && !canUseInventory && <div className="stock-pick-note">Bu planda stok takibi kapalı. Parça adı ve fiyatı elle girilir; stok düşümü yapılmaz.</div>}
          {lineError && <div className="form-error" role="alert">{lineError}</div>}
          <div className="line-add-actions"><button type="button" className="button button-light" disabled={lineBusy} onClick={() => setLineFormType('')}>Vazgeç</button><button className="button button-primary" disabled={lineBusy}>{lineBusy ? 'Ekleniyor…' : 'Kalemi ekle'}</button></div>
        </form>}
      </div>}
    </DetailSection>}
    {order.status === 'Delivered' && <DetailSection title="Garanti" subtitle="Teslim sonrası garanti koşulları" icon={<ClipboardCheck size={16} />} badge={order.warranty ? `${order.warranty.months ? `${order.warranty.months} ay` : 'süre yok'}${order.warranty.kmLimit ? ` · ${order.warranty.kmLimit.toLocaleString('tr-TR')} km` : ''}` : 'Kayıt yok'} defaultOpen={false}>
      <div className="warranty-editor">
        <div className="warranty-editor-summary">
          <div><small>Garanti süresi</small><b>{order.warranty?.months ? `${order.warranty.months} ay` : 'Süre yok'}</b></div>
          <div><small>Kilometre limiti</small><b>{order.warranty?.kmLimit ? `${order.warranty.kmLimit.toLocaleString('tr-TR')} km` : 'Limit yok'}</b></div>
          <div><small>Bitiş</small><b>{order.warranty?.endsAt ? dateOnly(order.warranty.endsAt) : '—'}</b></div>
        </div>
        {canManageWarranty && <form key={`${order.warranty?.months}-${order.warranty?.kmLimit}`} onSubmit={event => void saveWarranty(event)}>
          <div className="form-grid">
            <label>Garanti süresi (ay)<input name="months" type="number" min="0" max="120" step="1" defaultValue={order.warranty?.months ?? ''} placeholder="Örn. 6" /></label>
            <label>Kilometre limiti<input name="km" type="number" min="0" max="1000000" step="1000" defaultValue={order.warranty?.kmLimit ?? ''} placeholder="Örn. 10000" /></label>
          </div>
          <div className="line-add-actions"><button className="button button-primary button-small" disabled={warrantyBusy}>{warrantyBusy ? 'Kaydediliyor…' : 'Garantiyi kaydet'}</button></div>
        </form>}
      </div>
    </DetailSection>}
    {order.status === 'AwaitingApproval' && <section className="approval-panel order-tab-pane tab-work">
      <div className="approval-panel-head"><span>◷</span><div><b>Müşteri onayı bekleniyor</b><p>Onay alınmadan işleme başlanamaz. Portal hesabı olan müşteri teklifi kendi ekranından onaylar veya reddeder. Portal hesabı yoksa telefon, imza gibi bir yolla alınan onayı işletme sahibi ya da yönetici aşağıya not ederek kaydeder.</p></div></div>
      {canManuallyApprove ? <>
        <label>Onay notu (zorunlu)<textarea value={approvalNote} onChange={e => setApprovalNote(e.target.value)} rows={2} placeholder="Örn. Müşteri 25.11.2026 saat 14:30'da telefonla onay verdi." /></label>
        <div className="approval-panel-actions"><button type="button" className="button button-light" onClick={() => void printDocument('quote')} disabled={printingDoc !== ''}>Teklifi yazdır</button><button type="button" className="button button-primary" disabled={!approvalNote.trim() || approvalBusy} onClick={() => void approveManually()}>{approvalBusy ? 'Kaydediliyor…' : 'Müşteri onayını kaydet'}</button></div>
      </> : <div className="inline-note"><span>i</span> Onayı portal müşterisi veya işletme sahibi/yöneticisi kaydedebilir. Yetkiniz yoksa müşteriden portal üzerinden onay vermesini isteyin.</div>}
    </section>}
    {order.status === 'QualityCheck' && <section className="quality-panel order-tab-pane tab-work"><div className="quality-heading"><div><span className="subtle-label">TESLİM ÖNCESİ KONTROL</span><h3>Kalite kontrol listesi</h3><p>Her maddeyi işaretleyin. “Dikkat” seçimine açıklama ekleyin.</p></div><ClipboardCheck size={23} /></div>{qualityChecks.length ? qualityChecks.map(item => <div className="quality-row" key={item.code}><div><b>{item.label}</b>{item.checkedAt && <><small>Son kontrol: {date(item.checkedAt)}</small>{item.checkedByName && <small>Kontrol eden: {item.checkedByName}{item.checkedByJobTitle ? ' · ' + (jobTitleLabels[item.checkedByJobTitle] || item.checkedByJobTitle) : ''}</small>}</>}</div><select aria-label={`${item.label} sonucu`} value={item.result} onChange={e => { setQualityChecks(old => old.map(x => x.code === item.code ? { ...x, result: e.target.value, checkedAt: null } : x)); setQualitySaved(false) }}><option value="Pending">Seçin</option><option value="Pass">Geçti</option><option value="Attention">Dikkat</option><option value="NotApplicable">Uygulanamaz</option></select><label className="quality-share"><input type="checkbox" checked={Boolean(item.shareWithOwner)} onChange={e => { setQualityChecks(old => old.map(x => x.code === item.code ? { ...x, shareWithOwner: e.target.checked, checkedAt: null } : x)); setQualitySaved(false) }} /> Araç sahibi görsün</label>{item.result === 'Attention' && <input value={item.note || ''} onChange={e => { setQualityChecks(old => old.map(x => x.code === item.code ? { ...x, note: e.target.value, checkedAt: null } : x)); setQualitySaved(false) }} placeholder="Kontrol notu zorunlu" />}</div>) : <div className="empty">Kontrol maddeleri yükleniyor…</div>}{qualityError && <div className="form-error">{qualityError}</div>}<div className="quality-footer"><span>{qualitySaved ? 'Kontrol listesi kaydedildi.' : 'Değişiklikleri kaydedin; ardından iş tamamlanabilir.'}</span><button className="button button-primary" type="button" disabled={!qualityChecks.length || qualityBusy || qualityChecks.some(x => x.result === 'Pending' || (x.result === 'Attention' && !x.note?.trim()))} onClick={() => void saveQuality()}>{qualityBusy ? 'Kaydediliyor…' : qualitySaved ? 'Kontrolü güncelle' : 'Kontrolü kaydet'}</button></div></section>}
    {showAfterDocuments && <DetailSection title="Belgeler ve fotoğraflar (işlem sonrası)" subtitle="Kalite kontrol ve teslim fotoğrafları · isteğe bağlı" icon={<Package size={16} />} badge={`${afterDocuments.length} dosya`} defaultOpen={order.status === 'QualityCheck'} className="order-tab-pane tab-documents">
      <div className="docs-block docs-block-inline">
        {afterDocuments.length > 0
          ? documentRows(afterDocuments)
          : <div className="line-empty">Henüz işlem sonrası belge yok. Bu bölüm isteğe bağlıdır.</div>}
        <div className="inline-note"><span>i</span> Kalite kontrol ve teslim sonrası fotoğraf veya belge ekleyebilirsiniz; bu adım zorunlu değildir.</div>
        <DocumentUploader orderId={order.id} phase="after" act={act} onUploaded={setDocuments} />
      </div>
    </DetailSection>}
    <DetailSection title="Araç sahibi bağlantısı" subtitle="Tek kullanımlık, 7 gün geçerli portal daveti" icon={<UserRound size={16} />} defaultOpen={false} className="order-tab-pane tab-contact">
      <section className="claim-owner-panel claim-owner-inline">
      <div className="claim-owner-head"><span className="claim-owner-icon">◎</span><div><p>Araç sahibine tek kullanımlık, 7 gün geçerli bir bağlantı verin. Hesap açtığında aracı ve servis geçmişini kendi portalında yönetir; müşteri kaydındaki ad soyad ve e-posta bilgileri hesabıyla güncellenir.</p></div></div>
      {claimError && <div className="form-error" role="alert">{claimError}</div>}
      {claimUrl ? <div className="claim-link-panel"><code>{claimUrl}</code><div className="claim-link-actions"><button type="button" className="button button-primary button-small" onClick={async () => { await navigator.clipboard?.writeText(claimUrl); setClaimCopied(true) }}>{claimCopied ? 'Kopyalandı ✓' : 'Bağlantıyı kopyala'}</button><button type="button" className="button button-light button-small" onClick={() => void createClaimLink()} disabled={claimBusy}>{claimBusy ? 'Oluşturuluyor…' : 'Yeni bağlantı üret'}</button></div><small>Son kullanım: {date(claimLink.expiresAt)}{claimLink.claimEmailRequired ? ` · ${claimLink.customerEmail} e-postasına bağlı` : ' · Herhangi bir e-posta ile kullanılabilir'}</small></div>
        : <button type="button" className="button button-light" onClick={() => void createClaimLink()} disabled={claimBusy}>{claimBusy ? 'Bağlantı oluşturuluyor…' : 'Araç sahibi bağlantısı oluştur'}</button>}
      </section>
    </DetailSection>
    {showChangeHistory && <DetailSection title="Değişiklik geçmişi" subtitle="Kalem ve iş emri bilgisi değişiklikleri · en yeniden eskiye" icon={<ClipboardList size={16} />} badge={`${order.changeHistory.length} kayıt`} defaultOpen={false} className="order-tab-pane tab-history">
      <div className="line-history">
        {order.changeHistory.map((entry: any, index: number) => {
          const field = String(entry.field || '')
          const isLineEvent = field.startsWith('Line')
          const action = changeFieldLabels[field] || field
          const before = isLineEvent ? entry.beforeValue : (entry.beforeValue ?? 'Boş')
          const after = isLineEvent ? entry.afterValue : (entry.afterValue ?? 'Boş')
          return <div className="line-history-row" key={`${entry.changedAt}-${index}`}>
            <span className={`line-history-dot ${field === 'LineAdded' ? 'added' : field === 'LineDeleted' ? 'deleted' : ''}`} />
            <div className="line-history-content">
              <div className="line-history-main"><b>{action}</b><small>{date(entry.changedAt)}</small></div>
              <div className="order-history-actor">{entry.actorName || 'Sistem'}{entry.actorJobTitle ? ` · ${jobTitleLabels[entry.actorJobTitle] || entry.actorJobTitle}` : ''}</div>
              {(before || after) && <div className="line-history-values">
                {before && <small><span>Önce</span>{before}</small>}
                {after && <b><span>Sonra</span>{after}</b>}
              </div>}
              {entry.reason && <p className="order-history-note">{entry.reason}</p>}
            </div>
          </div>
        })}
      </div>
    </DetailSection>}
    <DetailSection title="Durum geçmişi" subtitle={`${order.history.length} kayıt · en yeniden eskiye`} icon={<ClipboardList size={16} />} defaultOpen={false} className="order-tab-pane tab-history">
      <div className="order-history">
        {[...order.history].reverse().map((h: any, i: number) => <div className="order-history-row" key={i}>
          <span className="order-history-dot" />
          <div className="order-history-content">
            <div className="order-history-main"><b>{statusLabels[h.to] || h.to}</b><small>{date(h.createdAt)}</small></div>
            <div className="order-history-actor">{h.actorName || 'Sistem'}{h.actorJobTitle ? ` · ${jobTitleLabels[h.actorJobTitle] || h.actorJobTitle}` : ''}</div>
            {h.note && <p className="order-history-note">{h.note}</p>}
          </div>
        </div>)}
      </div>
    </DetailSection>
    <div className="modal-actions detail-actions"><button className="button button-light" onClick={close}>Kapat</button>{['Completed', 'Delivered'].includes(order.status) && <button className="button button-light" disabled={printing} onClick={() => void printReceipt()}>{printing ? 'Hazırlanıyor…' : 'Teslim tutanağı yazdır'}</button>}{['Completed', 'Delivered'].includes(order.status) && <button className="button button-light" disabled={published} onClick={() => void publishHistory()}>{published ? 'Araç geçmişine eklendi ✓' : 'Araç geçmişine ekle'}</button>}{workOrderNext[order.status]?.map(target => <button className={`button ${target === 'Cancelled' ? 'button-light' : 'button-primary'}`} key={target} disabled={(target === 'Completed' && !qualitySaved) || (target === 'InProgress' && Boolean(order.stockShortages?.length)) || (target === 'AwaitingApproval' && !order.diagnoses?.length)} title={target === 'InProgress' && order.stockShortages?.length ? 'Parçalar tamamlanmadan iş başlatılamaz.' : target === 'Completed' && !qualitySaved ? 'Önce kalite kontrol listesini kaydedin.' : target === 'AwaitingApproval' && !order.diagnoses?.length ? 'Onaya göndermeden önce arıza tespiti kaydedin.' : undefined} onClick={() => { if (target === 'Delivered') { setDeliveryWarrantyMonths(''); setDeliveryWarrantyKm(''); setDeliveryOpen(true) } else void changeStatus(target) }}>{target === 'InProgress' && order.stockShortages?.length ? 'Stok bekliyor' : actionLabel(target)} →</button>)}</div>
  </div></Modal>
  {deliveryOpen && <Modal title="Teslim ve tahsilat" close={() => setDeliveryOpen(false)}>
    <div className="modal-form">
      <div className="delivery-collect-summary">
        <div><small>İş toplamı</small><b>{money(total)}</b></div>
        <div><small>Tahsil edilen</small><b>{money(order.collectedAmount)}</b></div>
        <div><small>Teslimatta işlenecek</small><b>{money(order.remainingAmount)}</b></div>
      </div>
      <label>Ödeme yöntemi<select value={deliveryMethod} onChange={e => setDeliveryMethod(e.target.value)}><option value="Cash">Nakit</option><option value="Card">Kart</option><option value="Transfer">Havale / EFT</option><option value="Other">Diğer</option></select></label>
      <div className="form-grid">
        <label>Garanti süresi (ay)<input type="number" min="0" max="120" step="1" value={deliveryWarrantyMonths} onChange={e => setDeliveryWarrantyMonths(e.target.value)} placeholder="Örn. 6" /></label>
        <label>Garanti km limiti<input type="number" min="0" max="1000000" step="1000" value={deliveryWarrantyKm} onChange={e => setDeliveryWarrantyKm(e.target.value)} placeholder="Örn. 10000" /></label>
      </div>
      <div className="inline-note"><span>i</span> Kalan tutar teslimatta kasa gelirine işlenir; daha önce kaydedilen kısmi tahsilatlar düşülür. Garanti isteğe bağlıdır; teslim sonrası iş emri detayından da düzenlenebilir.</div>
      <div className="modal-actions"><button type="button" className="button button-light" onClick={() => setDeliveryOpen(false)}>Vazgeç</button><button type="button" className="button button-primary" onClick={async () => { setDeliveryOpen(false); await changeStatus('Delivered', undefined, deliveryMethod, deliveryWarrantyMonths ? Number(deliveryWarrantyMonths) : null, deliveryWarrantyKm ? Number(deliveryWarrantyKm) : null) }}>Teslim et</button></div>
    </div>
  </Modal>}
  {confirmRequest && <ConfirmModal request={confirmRequest} close={() => setConfirmRequest(null)} />}
  </>
}

function SharedHistoryDetails({ entry }: { entry: any }) {
  const resultLabels: Record<string, string> = { Pass: 'Geçti', Attention: 'Dikkat', NotApplicable: 'Uygulanmadı' }
  const hasDetails = entry.workItems?.length || entry.activities?.length || entry.diagnoses?.length || entry.qualityChecks?.length || entry.timeline?.length
  if (!hasDetails) return null
  return <details className="shared-history-details"><summary>Servis ayrıntıları</summary>
    {entry.workItems?.length > 0 && <section><b>İş emri kalemleri</b>{entry.workItems.map((item: any) => <div className="shared-history-item" key={item.id}><span>{item.type === 'Part' ? 'Parça' : 'İşçilik'}: {item.description} · {item.quantity} birim</span></div>)}</section>}
    {entry.activities?.length > 0 && <section><b>Yapılanlar ve takip notları</b>{entry.activities.map((item: any) => <div className="shared-history-item" key={item.id}><span>{activityTypeLabels[item.type] || item.type}: {item.summary}</span>{item.type === 'PartReplaced' && item.partName && <small>Stoktan düşüldü: {item.partName} × {item.quantity}</small>}<small>{date(item.createdAt)}{item.actorName ? ` · ${item.actorName}` : ''}{item.actorJobTitle ? ` · ${jobTitleLabels[item.actorJobTitle] || item.actorJobTitle}` : ''}</small>{item.note && <p>{item.note}</p>}{item.type === 'FollowUp' && <small>Önerilen takip: {item.dueAtMileage ? `${item.dueAtMileage.toLocaleString('tr-TR')} km` : ''}{item.dueAt ? `${item.dueAtMileage ? ' · ' : ''}${date(item.dueAt)}` : ''}</small>}</div>)}</section>}
    {entry.diagnoses?.length > 0 && <section><b>Arıza tespitleri</b>{entry.diagnoses.map((item: any) => <div className="shared-history-item" key={item.id}><span>{item.vehicleArea} · {item.issueType} — {diagnosisOutcomeLabels[item.outcome] || item.outcome}</span><small>{date(item.createdAt)}{item.actorName ? ` · ${item.actorName}` : ''}{item.actorJobTitle ? ` · ${jobTitleLabels[item.actorJobTitle] || item.actorJobTitle}` : ''}</small>{item.note && <p>{item.note}</p>}</div>)}</section>}
    {entry.qualityChecks?.length > 0 && <section><b>Kontrol sonuçları</b>{entry.qualityChecks.map((item: any) => <div className="shared-history-item" key={item.code}><span>{item.label}: {resultLabels[item.result] || item.result}</span>{item.checkedAt && <small>{date(item.checkedAt)}{item.actorName ? ` · ${item.actorName}` : ''}</small>}{item.note && <p>{item.note}</p>}</div>)}</section>}
    {entry.timeline?.length > 0 && <section><b>İş emri zaman çizelgesi</b>{entry.timeline.map((item: any, index: number) => <div className="shared-history-item" key={`${item.to}-${index}`}><span>{statusLabels[item.to] || item.to}</span><small>{date(item.createdAt)}{item.actorName ? ` · ${item.actorName}` : ''}</small></div>)}</section>}
  </details>
}

function PortalPage({ view, refreshKey, act }: { view: string; refreshKey: number; act: Act }) {
  const [vehicles, setVehicles] = useState<any[]>([]); const [history, setHistory] = useState<any[]>([]); const [grants, setGrants] = useState<any[]>([]); const [shops, setShops] = useState<any[]>([]); const [workOrders, setWorkOrders] = useState<any[]>([]); const [appointments, setAppointments] = useState<any[]>([]); const [modal, setModal] = useState(''); const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null)
  const [loadError, setLoadError] = useState(''); const [loadingData, setLoadingData] = useState(false)
  const load = useCallback(async () => {
    setLoadingData(true); setLoadError('')
    const failures: string[] = []
    const record = (result: PromiseSettledResult<any>, label: string, set: (value: any) => void) => {
      if (result.status === 'fulfilled') set(result.value)
      else failures.push(label)
    }
    try {
      const results = await Promise.allSettled([api('/portal/vehicles'), api('/portal/history'), api('/portal/history-grants'), api('/portal/shops'), api('/portal/work-orders'), api('/portal/appointments')])
      record(results[0], 'araçlar', setVehicles); record(results[1], 'servis geçmişi', setHistory); record(results[2], 'erişim izinleri', setGrants)
      record(results[3], 'servis listesi', setShops); record(results[4], 'iş emirleri', setWorkOrders); record(results[5], 'randevular', setAppointments)
    } catch (error) {
      failures.push(error instanceof Error ? error.message : 'Portal bilgileri yüklenemedi.')
    } finally {
      setLoadError(failures.length ? `Portal bilgilerinin bir bölümü yüklenemedi: ${failures.join(', ')}.` : '')
      setLoadingData(false)
    }
  }, [])
  useEffect(() => { void load() }, [load, refreshKey, view])
  const activeOrders = workOrders.filter(o => o.status !== 'Delivered')
  const deliveredOrders = workOrders.filter(o => o.status === 'Delivered')
  if (view === 'portal-access') return <>
    <PageHeading eyebrow="VERİ ERİŞİMİ" title="Erişim izinleri" description="Araç geçmişinizi hangi servislerin görebileceğini siz belirleyin. İzinleri istediğiniz an geri alın." action={<button className="button button-primary" onClick={() => setModal('grant')}>＋ Servise izin ver</button>} />
    <LoadAlert message={loadError} busy={loadingData} retry={() => void load()} />
    <div className="privacy-banner"><div className="privacy-icon">◈</div><div><b>Araç geçmişiniz sizin kontrolünüzde</b><p>Bir servise yalnızca seçtiğiniz araca ait paylaşılan servis kayıtlarını açarsınız. Müşteri iletişim bilgileri ve servis içi notlar paylaşılmaz.</p></div></div>
    <div className="panel table-panel"><div className="panel-head"><div><h2>Paylaşım izinlerim <span className="count-pill">{grants.filter(grantActive).length}</span></h2><p>Aktif ve geçmiş izinler</p></div></div>{grants.length ? <div className="table-scroll"><table><thead><tr><th>SERVİS</th><th>ARAÇ</th><th>VERİLEN TARİH</th><th>BİTİŞ</th><th>DURUM</th><th></th></tr></thead><tbody>{grants.map(g => { const active = grantActive(g); return <tr key={g.id}><td><div className="person-cell"><div className="shop-avatar">⌂</div><b>{g.shop}</b></div></td><td className="mono">{g.plate}</td><td>{date(g.grantedAt)}</td><td>{g.expiresAt ? date(g.expiresAt) : 'Siz iptal edene kadar'}</td><td><span className={`stock-state ${active ? 'stock-ok' : 'stock-low'}`}><i />{g.revokedAt ? 'Geri alındı' : active ? 'Aktif' : 'Süresi doldu'}</span></td><td>{!g.revokedAt && <button className="button button-danger-small" onClick={() => setConfirmRequest({ title: 'Erişim izni geri alınsın mı?', body: `${g.shop} servisinin ${g.plate} plakalı araca ait paylaşılan geçmişi görmesi engellenecek. Bu işlem geri alınamaz.`, confirmLabel: 'İzni geri al', run: async () => { if (await act(() => api(`/portal/history-grants/${g.id}`, { method: 'DELETE' }), 'Erişim izni geri alındı.')) await load() } })}>Geri al</button>}</td></tr> })}</tbody></table></div> : <Empty title="Henüz bir servisle paylaşım yok" body="Bir servise izin verdiğinizde araç geçmişinizi burada yönetebilirsiniz." />}</div>
    {modal === 'grant' && <Modal title="Servise geçmiş izni ver" close={() => setModal('')}><form className="modal-form" onSubmit={async e => { e.preventDefault(); const f = new FormData(e.currentTarget); const expiryDays = Number(f.get('expiry')); if (await act(() => api('/portal/history-grants', json({ vehicleId: f.get('vehicleId'), shopSlug: f.get('shopSlug'), expiresAt: expiryDays ? new Date(Date.now() + expiryDays * 86400000).toISOString() : null, includeDocuments: f.get('includeDocuments') === 'on' })), 'Araç geçmişi için erişim izni verildi.')) { setModal(''); await load() } }}><label>Araç<select name="vehicleId" required><option value="">Araç seçin</option>{vehicles.map(v => <option key={v.id} value={v.id}>{v.plate} · {v.make} {v.model}</option>)}</select></label><label>Servis<select name="shopSlug" required><option value="">Servis seçin</option>{shops.map(s => <option key={s.id} value={s.slug}>{s.name}{s.district ? ` · ${s.district}` : ''}{s.city ? ` / ${s.city}` : ''}</option>)}</select></label><label>İzin süresi<select name="expiry"><option value="">Siz iptal edene kadar</option><option value="1">1 gün</option><option value="7">7 gün</option><option value="30">30 gün</option><option value="90">90 gün</option></select></label><label className="checkbox-row"><input name="includeDocuments" type="checkbox" /> Paylaşıma açılan belgeleri de göster</label><div className="modal-actions"><button type="button" className="button button-light" onClick={() => setModal('')}>Vazgeç</button><button className="button button-primary">İzni kaydet</button></div></form></Modal>}
    {confirmRequest && <ConfirmModal request={confirmRequest} close={() => setConfirmRequest(null)} />}
  </>
  if (view === 'portal-history') return <>
    <PageHeading eyebrow="ARAÇ GEÇMİŞİ" title="Servis geçmişi" description="Araçlarınızın paylaşılmış servis ve bakım kayıtları." />
    <LoadAlert message={loadError} busy={loadingData} retry={() => void load()} />
    <div className="privacy-banner"><div className="privacy-icon">↺</div><div><b>Kalıcı araç kimliği, plaka değişse de korunur</b><p>Servis kayıtları yalnızca servis tarafından araç geçmişine eklendiğinde görünür. Her kayıt işletme adı ve kilometre bilgisiyle listelenir.</p></div></div>
    <div className="history-cards">{vehicles.map(v => { const entries = history.filter(h => h.vehicleId === v.id); return <div className="panel vehicle-history-card" key={v.id}><div className="vehicle-card-head"><div className="vehicle-icon">{v.make?.slice(0, 1) || 'A'}</div><div><span className="subtle-label">{v.make || 'ARAÇ'} {v.model || ''}</span><h2>{v.plate}</h2><small>{v.modelYear || 'Model yılı yok'} · {v.vin ? `VIN ${v.vin}` : 'VIN kayıtlı değil'}</small></div><span className="history-count">{entries.length} kayıt</span></div>{entries.length > 0 && <div className="history-summary"><span>Toplam servis <b>{entries.length}</b></span><span>Son ziyaret <b>{date(entries[0].servicedAt)}</b></span><span>Son kilometre <b>{entries[0].mileage ? entries[0].mileage.toLocaleString('tr-TR') + ' km' : '—'}</b></span></div>}{entries.length ? <div className="timeline">{entries.map(h => <div className="timeline-entry" key={h.id}><div className="timeline-point" /><div><div className="timeline-meta"><b>{h.shop}</b><span>{date(h.servicedAt)}</span></div><p>{h.summary}</p><small>{h.mileage ? `${h.mileage.toLocaleString('tr-TR')} km` : 'Kilometre belirtilmedi'}{h.documentsShared ? ' · Belge paylaşıldı' : ''}</small>{h.warranty && <small className="warranty-line">◈ Garanti: {h.warranty.warrantyMonths ? `${h.warranty.warrantyMonths} ay` : 'süre sınırı yok'}{h.warranty.warrantyKmLimit ? ` / ${h.warranty.warrantyKmLimit.toLocaleString('tr-TR')} km` : ''}{h.warranty.warrantyEndsAt ? ` · ${dateOnly(h.warranty.warrantyEndsAt)} tarihine kadar` : ''}</small>}<SharedHistoryDetails entry={h} />{h.documents?.map((d: any) => <a className="portal-doc-link" key={d.id} href={d.url} target="_blank">▤ {d.fileName} · Aç</a>)}</div></div>)}</div> : <div className="vehicle-empty"><span>◷</span><div><b>Paylaşılan servis kaydı yok</b><small>Servisiniz kayıt paylaştığında burada görüntülenecek.</small></div></div>}</div> })}</div>
    {!vehicles.length && <div className="panel"><Empty title="Hesabınıza bağlı araç yok" body="Servisinizden size bir portal daveti göndermesini isteyin." /></div>}
  </>
  return <>
    <PageHeading eyebrow="ARAÇ SAHİBİ PORTALI" title="Araçlarım" description="Araçlarınızın güncel servis durumunu ve bekleyen onayları takip edin." action={<button className="button button-primary" onClick={() => setModal('portal-appointment')}>＋ Randevu iste</button>} />
    <LoadAlert message={loadError} busy={loadingData} retry={() => void load()} />
    <div className="portal-hero"><div><span className="eyebrow">SERVİS SÜRECİ HER AN GÖRÜNÜR</span><h2>Araçlarınız emin ellerde.</h2><p>Servis durumunu takip edin, gereken işleri onaylayın ve bakım geçmişinizi koruyun.</p></div><div className="hero-car">▰</div></div>
    {activeOrders.length ? <div className="portal-order-grid">{activeOrders.map(o => <PortalOrderCard key={o.id} order={o} act={act} reload={load} />)}</div> : <div className="panel"><Empty title="Aktif servis işi yok" body="Aracınız servise alındığında güncel durum burada görünür." /></div>}
    {deliveredOrders.length > 0 && <section className="portal-delivered-section">
      <div className="portal-section-head"><div><span className="subtle-label">TESLİM EDİLENLER</span><h2>Geçmişe taşınan işler</h2><p>Teslim edilen iş emirleri 90 gün boyunca burada kalır.</p></div><button type="button" className="text-button" onClick={() => { window.location.hash = 'portal-history' }}>Servis geçmişi <span>→</span></button></div>
      <div className="portal-order-grid">{deliveredOrders.map(o => <PortalOrderCard key={o.id} order={o} act={act} reload={load} delivered />)}</div>
    </section>}
    <div className="panel table-panel vehicle-list-panel"><div className="panel-head"><div><h2>Randevularım <span className="count-pill">{appointments.length}</span></h2><p>Servislerden istediğiniz araç kabulleri</p></div></div>{appointments.length ? <div className="table-scroll"><table><thead><tr><th>SERVİS</th><th>ARAÇ</th><th>TARİH & SAAT</th><th>İŞLEM</th><th>DURUM</th></tr></thead><tbody>{appointments.map(a => <tr key={a.id}><td><b>{a.shop}</b></td><td className="mono">{a.plate}</td><td>{date(a.startsAt)}</td><td>{a.reason}</td><td><span className={`stock-state ${a.status === 'Scheduled' ? 'stock-ok' : 'stock-low'}`}><i />{a.status === 'Scheduled' ? 'Onaylandı' : a.status}</span></td></tr>)}</tbody></table></div> : <Empty title="Henüz randevu yok" body="Bir servise randevu isteyin; durumunu burada takip edebilirsiniz." />}</div>
    <div className="panel table-panel vehicle-list-panel"><div className="panel-head"><div><h2>Kayıtlı araçlar</h2><p>Araç sahibi hesabınıza bağlı araçlar</p></div></div>{vehicles.length ? <div className="table-scroll"><table><thead><tr><th>ARAÇ</th><th>PLAKA</th><th>ŞASİ NO</th><th>HESABA EKLENME</th></tr></thead><tbody>{vehicles.map(v => <tr key={v.id}><td><b>{v.make} {v.model} {v.modelYear}</b></td><td className="mono">{v.plate}</td><td>{v.vin || '—'}</td><td>{date(v.validFrom)}</td></tr>)}</tbody></table></div> : <Empty title="Hesabınıza bağlı araç yok" body="Servisinizden size bir portal daveti göndermesini isteyin." />}</div>
    {modal === 'portal-appointment' && <PortalAppointmentModal vehicles={vehicles} shops={shops} close={() => setModal('')} act={act} onSaved={() => void load()} />}
  </>
}

function PortalOrderCard({ order, act, reload, delivered = false }: { order: any; act: Act; reload: () => Promise<void> | void; delivered?: boolean }) {
  const [note, setNote] = useState('')
  const decide = async (approved: boolean) => {
    if (await act(() => api(`/portal/work-orders/${order.id}/approval`, json({ approved, note: note.trim() || null })), approved ? 'İş emri onaylandı.' : 'Teklif reddedildi.')) await reload()
  }
  return <div className={`panel portal-order-card${delivered ? ' portal-order-card-delivered' : ''}`}>
    <div className="portal-order-head"><span className="plate-chip">{order.plate}</span><StatusBadge value={order.status} /></div>
    <span className="subtle-label">{order.shop} · {order.number}</span>
    <h3>{order.customerComplaint || 'Servis işlemi'}</h3>
    <p>İş emri açılış: {date(order.openedAt)}</p>
    <div className="portal-work-lines">{order.lines.map((l: any, i: number) => <div key={i}><span>{l.description}</span><small>{l.quantity} × {money(l.unitPrice)} · {money(l.quantity * l.unitPrice)}</small></div>)}</div>
    <div className="portal-total"><span>Paylaşılan teklif toplamı</span><b>{money(order.total)}</b></div>
    {order.documents?.map((d: any) => <a className="portal-doc-link" key={d.id} href={d.url} target="_blank" rel="noreferrer">▤ {d.fileName} · Aç</a>)}
    {delivered && <div className="portal-delivered-note"><Check size={15} /><span><b>Geçmişe taşındı</b><small>Teslim tarihi: {date(order.deliveredAt || order.completedAt)}</small></span></div>}
    {!delivered && order.status === 'AwaitingApproval' && <>
      <div className="portal-approval-note"><b>Onayınız gerekiyor</b><p>Servis işlem listesini ve toplam tutarı hazırladı. Onaylamadan işleme başlanamaz. Reddederseniz iş emri iptal edilir.</p></div>
      <input className="approval-note-input" value={note} onChange={e => setNote(e.target.value)} placeholder="Onay veya ret notu (isteğe bağlı)" aria-label="Onay notu" />
      <div className="approval-actions"><button className="button button-light" onClick={() => void decide(false)}>Reddet</button><button className="button button-primary" onClick={() => void decide(true)}>İşi onayla ✓</button></div>
    </>}
  </div>
}
