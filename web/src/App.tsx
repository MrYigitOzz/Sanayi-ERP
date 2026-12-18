import { createContext, type FormEvent, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { IScannerControls } from '@zxing/browser'
import { Bell, CalendarDays, CarFront, Check, ClipboardCheck, ClipboardList, CreditCard, Gauge, LogOut, Menu, Moon, Package, Plus, ScanLine, Search, Settings, Sun, UserRound, Users, Wallet, Wrench, X } from 'lucide-react'

const API = import.meta.env.VITE_API_URL || '/api/v1'
type Session = { userId: string; displayName: string; email: string; role: 'Shop' | 'Portal'; tenantId?: string; membershipRole?: string }
type NavItem = { key: string; label: string; icon: ReactNode; group?: string }
type Act = (work: () => Promise<any>, success?: string) => Promise<boolean>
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
  { key: 'finance', label: 'Gelir & gider', icon: <Wallet /> },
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
const statusLabels: Record<string, string> = { Received: 'Kabul edildi', Diagnosis: 'Arıza tespiti', AwaitingApproval: 'Onay bekliyor', Approved: 'Onaylandı', InProgress: 'İşlemde', QualityCheck: 'Kalite kontrolü', Completed: 'Tamamlandı', Delivered: 'Teslim edildi', Cancelled: 'İptal edildi' }
const money = (n?: number) => new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', maximumFractionDigits: 0 }).format(n || 0)
const date = (value?: string) => value ? new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : '—'
const dateOnly = (value?: string) => {
  if (!value) return '—'
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value)
  return Number.isNaN(parsed.getTime()) ? value : new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium' }).format(parsed)
}
const grantActive = (g: any) => !g.revokedAt && (!g.expiresAt || new Date(g.expiresAt).getTime() > Date.now())
function navForSession(session: Session): NavItem[] {
  if (session.role === 'Portal') return portalNav
  const canManageTeam = session.membershipRole === 'Owner' || session.membershipRole === 'Manager'
  const canManageBilling = ['Owner', 'Manager', 'Accountant'].includes(session.membershipRole || '')
  return shopNav.filter(item => (item.key !== 'team' || canManageTeam) && (item.key !== 'billing' || canManageBilling) && (!['inventory', 'finance'].includes(item.key) || canManageBilling))
}
function inviteKindFromUrl(): 'portal' | 'team' | null {
  const query = new URLSearchParams(window.location.search)
  return query.get('portalInvite') ? 'portal' : query.get('teamInvite') ? 'team' : null
}

async function api<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 15000)
  const signal = init.signal ? AbortSignal.any([init.signal, controller.signal]) : controller.signal
  let response: Response
  try { response = await fetch(`${API}${path}`, { credentials: 'include', cache: 'no-store', ...init, signal, headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...init.headers } }) }
  finally { window.clearTimeout(timeout) }
  if (!response.ok) {
    let message = `İstek başarısız (${response.status})`
    try { const body = await response.json(); message = body.message || body.detail || body.title || message; if (body.traceId) message += ` (İzleme: ${body.traceId})` } catch { /* empty response */ }
    throw Object.assign(new Error(message), { status: response.status })
  }
  if (response.status === 204) return undefined as T
  return response.json()
}
const json = (value: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(value) })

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
  const act = useCallback(async (work: () => Promise<any>, success?: string) => {
    setError(''); setNotice('')
    try { await work(); if (success) setNotice(success); refresh(); return true }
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
  const logout = async () => { await api('/auth/logout', { method: 'POST' }).catch(() => undefined); setSession(null); setView('overview') }
  const inviteKind = inviteKindFromUrl()
  if (inviteKind && !invitePromptDismissed) return <InviteSessionGate session={session} kind={inviteKind} onLogout={async () => { await api('/auth/logout', { method: 'POST' }).catch(() => undefined); setSession(null); setView('overview') }} onDismiss={() => {
    const url = new URL(window.location.href)
    url.searchParams.delete('portalInvite'); url.searchParams.delete('teamInvite'); url.searchParams.delete('email')
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`)
    setInvitePromptDismissed(true)
  }} />
  return <FeedbackContext.Provider value={{ error, notice, clear: clearFeedback, clearError: clearFeedbackError, registerModal }}>
    <div className="app-shell">
    {navOpen && <button className="nav-backdrop" aria-label="Menüyü kapat" onClick={() => setNavOpen(false)} />}
    <aside className={`sidebar ${navOpen ? 'sidebar-open' : ''}`}>
      <div className="brand"><div className="brand-mark">S</div><div><strong>servis<span>360</span></strong><small>{session.role === 'Portal' ? 'ARAÇ SAHİBİ PORTALI' : 'SERVİS YÖNETİMİ'}</small></div><button className="mobile-close" aria-label="Menüyü kapat" onClick={() => setNavOpen(false)}><X /></button></div>
      <div className="side-caption">MENÜ</div>
      <nav aria-label="Ana menü">{nav.map((item, i) => <div key={item.key}>
        {item.group && <div className={`nav-group ${i ? 'nav-group-spaced' : ''}`}>{item.group}</div>}
        <button className={`nav-item ${safeView === item.key ? 'active' : ''}`} aria-current={safeView === item.key ? 'page' : undefined} title={item.label} onClick={() => { setView(item.key); window.location.hash = item.key; clearFeedback(); setNavOpen(false) }}><span className="nav-icon">{item.icon}</span>{item.label}{item.key === 'orders' && dashboardSummary?.openOrders > 0 && <span className="nav-count">{dashboardSummary.openOrders}</span>}</button>
      </div>)}</nav>
      <div className="sidebar-bottom"><div className="support-card support-card-soon" aria-disabled="true" title="Yardım merkezi yakında kullanıma açılacak"><span className="coming-soon-ribbon">Yakında</span><span className="support-icon">?</span><div><b>Yardıma mı ihtiyacınız var?</b><small>Yardım merkezi yakında.</small></div><span className="chevron">›</span></div><div className="profile-row"><button className="avatar profile-avatar-button" onClick={() => { setView('settings'); setNavOpen(false) }} aria-label="Hesap ayarları">{session.displayName.slice(0, 1).toUpperCase()}</button><button className="profile-copy profile-open" onClick={() => { setView('settings'); setNavOpen(false) }}><b>{session.displayName}</b><small>{session.role === 'Portal' ? 'Araç sahibi' : roleLabels[session.membershipRole || ''] || session.membershipRole || 'Servis kullanıcısı'}</small></button><button className="icon-button" title="Oturumu kapat" onClick={logout}><LogOut size={18} /></button></div></div>
    </aside>
    <main className="main-area">
      <header className="topbar"><div className="topbar-left"><button className="mobile-menu" onClick={() => setNavOpen(true)} aria-label="Menüyü aç"><Menu /></button><div className="breadcrumbs"><span>Servis360</span><i>›</i><strong>{current.label}</strong></div></div><div className="top-actions"><span className={`online-pill ${apiOnline ? 'connected' : ''}`}><i /> {apiOnline ? 'Bağlı' : 'Bağlantı yok'}</span><div className="top-popover-wrap"><button className="top-icon" title="Bildirimler" aria-label="Bildirimler" onClick={() => setNotificationsOpen(!notificationsOpen)}><Bell size={19} />{((dashboardSummary?.awaitingApproval || 0) + (dashboardSummary?.lowStock || 0)) > 0 && <i className="notification-dot" />}</button>{notificationsOpen && <NotificationPanel summary={dashboardSummary} close={() => setNotificationsOpen(false)} onNavigate={key => { setView(key); window.location.hash = key; setNotificationsOpen(false) }} />}</div><button className="top-icon theme-toggle" title={theme === 'light' ? 'Koyu tema' : 'Açık tema'} aria-label={theme === 'light' ? 'Koyu temaya geç' : 'Açık temaya geç'} onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>{theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}</button><button className="top-avatar" aria-label="Hesap ayarları" onClick={() => { setView('settings'); window.location.hash = 'settings' }}>{session.displayName.slice(0, 1).toUpperCase()}</button></div></header>
      <section className="page-content">
        {safeView === 'settings' ? <SettingsPage isPortal={session.role === 'Portal'} session={session} onProfileSaved={displayName => setSession(old => old ? { ...old, displayName } : old)} /> : session.role === 'Portal'
          ? <PortalPage view={safeView} refreshKey={refreshKey} act={act} />
          : <ShopPage view={safeView} refreshKey={refreshKey} act={act} session={session} />}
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

type AccountProfile = { userId: string; firstName: string; lastName: string; displayName: string; email: string; appRole: string; membershipRole?: string; businessName?: string; businessSlug?: string; businessPhone?: string; businessCity?: string; businessDistrict?: string; businessAddress?: string; businessPostalCode?: string; subscription?: { status: string; monthlyPrice: number; currency: string; trialEndsAt: string } | null }

function StartupScreen() {
  return <main className="startup-screen"><div className="startup-card"><div className="brand-mark">S</div><div><strong>Servis360 açılıyor</strong><p>Servis hesabınız güvenli şekilde kontrol ediliyor.</p></div><span className="loading-spinner" /></div></main>
}

function ConnectionScreen({ retry }: { retry: () => void }) {
  return <main className="startup-screen"><section className="connection-card"><div className="connection-icon"><Wrench size={24} /></div><span className="eyebrow text-eyebrow">SERVİS360 BAĞLANTISI</span><h1>Uygulama sunucusuna ulaşılamıyor</h1><p>Web arayüzü yüklendi ancak API henüz yanıt vermiyor. Docker Desktop’ı açın, motorun çalıştığını bekleyin ve proje klasöründe servisleri başlatın.</p><div className="connection-steps"><code>docker compose up --build</code><small>İlk kez açıyorsanız önce <code>Copy-Item .env.example .env</code> çalıştırın.</small></div><div className="connection-actions"><button className="button button-primary" onClick={retry}>Yeniden dene</button><a className="button button-light" href={`${API}/health`} target="_blank" rel="noreferrer">API durumunu aç</a></div><small className="connection-address">Web: http://localhost:8081 · API: http://localhost:8080</small></section></main>
}

function NotificationPanel({ summary, close, onNavigate }: { summary: any; close: () => void; onNavigate: (key: string) => void }) {
  const items = [
    ...(summary?.awaitingApproval ? [{ key: 'orders', icon: <ClipboardList size={17} />, title: `${summary.awaitingApproval} iş emri müşteri onayı bekliyor`, detail: 'Teklifleri gözden geçirin.' }] : []),
    ...(summary?.lowStock ? [{ key: 'inventory', icon: <Package size={17} />, title: `${summary.lowStock} parçada stok seviyesi düşük`, detail: 'Mal kabulü başlatın veya stokları kontrol edin.' }] : []),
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
      <aside className="panel settings-side"><span className="subtle-label">HESAP ERİŞİMİ</span><h2>{isPortal ? 'Araç sahibi hesabı' : roleLabels[profile?.membershipRole || session.membershipRole || ''] || profile?.membershipRole || session.membershipRole}</h2><p>{profile?.email || session.email}</p>{!isPortal && <><div className="settings-divider" /><span className="subtle-label">ABONELİK</span><h3>{profile?.subscription?.status === 'Trial' ? 'Deneme sürüyor' : profile?.subscription?.status === 'Active' ? 'Aktif abonelik' : profile?.subscription?.status || 'Abonelik bilgisi yok'}</h3><p>{profile?.subscription ? `${money(profile.subscription.monthlyPrice)} / ay · yenileme her ayın 5’i` : 'Paket bilgisi bulunamadı.'}</p>{profile?.subscription?.status === 'Trial' && <small>Deneme bitişi: {date(profile.subscription.trialEndsAt)}</small>}</>}</aside>
    </div>}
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
  const [mode, setMode] = useState<'Shop' | 'Portal'>(initialInvite === 'portal' ? 'Portal' : 'Shop')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setError(''); setBusy(true)
    const data = Object.fromEntries(new FormData(e.currentTarget).entries()) as Record<string, string>
    try {
      const response = inviteKind === 'portal'
        ? await api<any>('/auth/portal-register', json({ email: data.email, password: data.password, firstName: data.firstName, lastName: data.lastName, inviteToken: data.inviteToken || query.get('portalInvite') }))
        : inviteKind === 'team'
          ? await api<any>('/auth/team-register', json({ email: data.email, password: data.password, firstName: data.firstName, lastName: data.lastName, inviteToken: data.inviteToken || query.get('teamInvite') }))
          : register
            ? await api<any>('/auth/register', json({ email: data.email, password: data.password, firstName: data.firstName, lastName: data.lastName, businessName: data.businessName, slug: data.slug, phone: data.phone, businessCity: data.businessCity, businessDistrict: data.businessDistrict, businessAddress: data.businessAddress, businessPostalCode: data.businessPostalCode }))
            : await api<any>('/auth/login', json({ email: data.email, password: data.password, mode: mode === 'Portal' ? 'portal' : 'shop', tenantSlug: data.tenantSlug }))
      const role = inviteKind === 'portal' || (mode === 'Portal' && !register) ? 'Portal' : 'Shop'
      const personName = `${data.firstName || ''} ${data.lastName || ''}`.trim()
      onSession({ userId: response.userId, displayName: response.displayName || personName, email: data.email, role, tenantId: response.businessId, membershipRole: response.role })
      window.history.replaceState({}, '', window.location.pathname)
    } catch (e) { setError(e instanceof Error ? e.message : 'Giriş yapılamadı.') } finally { setBusy(false) }
  }
  return <div className="auth-layout"><div className="auth-art"><div className="auth-art-brand"><div className="brand-mark">S</div><strong>servis<span>360</span></strong></div><div className="art-content"><div className="eyebrow"><span /> SANAYİ SERVİSLERİ İÇİN</div><h1>İşinizin her<br />adımı <em>kontrolünüzde.</em></h1><p>Servis kabulünden araç teslimine kadar tüm operasyonunuzu tek ekranda yönetin.</p><div className="art-flow"><div><span>01</span><b>Araç kabulü</b><small>Bilgiler kayıt altında</small></div><i>→</i><div><span>02</span><b>Servis süreci</b><small>Her adım görünür</small></div><i>→</i><div><span>03</span><b>Güvenle teslim</b><small>Geçmişi koruyun</small></div></div></div><div className="art-foot"><span>⌁</span> Ustanın işine, işin akışına uygun.</div></div><div className="auth-panel">{!inviteKind && <div className="auth-switch"><button className={mode === 'Shop' ? 'selected' : ''} onClick={() => { setMode('Shop'); setRegister(false); setInviteKind(null) }}>Servis girişi</button><button className={mode === 'Portal' ? 'selected' : ''} onClick={() => { setMode('Portal'); setRegister(false); setInviteKind(null) }}>Araç sahibi</button></div>}<div className="auth-form-wrap"><div className="welcome-icon">{mode === 'Portal' ? '◉' : '↗'}</div><h2>{inviteKind === 'portal' ? 'Araç sahibi hesabınızı açın' : inviteKind === 'team' ? 'Servis ekibine katılın' : register ? 'İşletmenizi oluşturun' : mode === 'Portal' ? 'Tekrar hoş geldiniz' : 'Servis hesabınıza giriş yapın'}</h2><p>{inviteKind === 'portal' ? 'Servisinizden gelen davetle araçlarınızı ve servis geçmişinizi görüntüleyin.' : inviteKind === 'team' ? 'İşletme yöneticinizden gelen davetle servis ekibine katılın.' : register ? '30 günlük deneme hesabınızı başlatın.' : mode === 'Portal' ? 'Araçlarınızı ve servis geçmişinizi görüntüleyin.' : 'Operasyonunuza kaldığınız yerden devam edin.'}</p>
      <form onSubmit={submit} className="form-stack">
        {register && <div className="form-grid"><label>Ad<input name="firstName" required maxLength={80} placeholder="Örn. Ahmet" autoComplete="given-name" /></label><label>Soyad<input name="lastName" required maxLength={80} placeholder="Örn. Yılmaz" autoComplete="family-name" /></label></div>}
        {register && !inviteKind && <><label>İşletme adı<input name="businessName" required maxLength={160} placeholder="Örn. Yılmaz Oto Servis" /></label><label>İşletme kısa adı<input name="slug" placeholder="yilmaz-oto" /></label><div className="form-grid"><label>İl<input name="businessCity" required maxLength={80} placeholder="Örn. İstanbul" /></label><label>İlçe<input name="businessDistrict" required maxLength={80} placeholder="Örn. Esenyurt" /></label></div><label>Açık adres<input name="businessAddress" required maxLength={300} placeholder="Mahalle, sokak, kapı no" /></label><div className="form-grid"><label>Posta kodu <span className="optional">İsteğe bağlı</span><input name="businessPostalCode" maxLength={10} placeholder="34510" /></label><label>Telefon <span className="optional">İsteğe bağlı</span><input name="phone" maxLength={32} placeholder="05xx xxx xx xx" /></label></div></>}
        {inviteKind === 'portal' && <label>Davet kodu<input name="inviteToken" defaultValue={query.get('portalInvite') || ''} required placeholder="Servisinizden aldığınız kod" /></label>}
        {inviteKind === 'team' && <label>Ekip davet kodu<input name="inviteToken" defaultValue={query.get('teamInvite') || ''} required placeholder="İşletme yöneticinizden aldığınız kod" /></label>}
        <label>E-posta adresi<input name="email" required type="email" placeholder="ornek@servis.com" defaultValue={invitedEmail} readOnly={Boolean(invitedEmail)} autoComplete="email" />{invitedEmail && <small className="invite-email-note">Davet e-postası değiştirilemez.</small>}</label>
        {!register && mode === 'Shop' && <label>İşletme kısa adı<input name="tenantSlug" required placeholder="isletme-kisa-adi" /></label>}
        <label>Parola<input name="password" required type="password" minLength={register ? 12 : undefined} placeholder={register ? 'En az 12 karakter' : 'Parolanız'} autoComplete={register ? 'new-password' : 'current-password'} /></label>
        {error && <div className="form-error">{error}</div>}
        <button className="button button-primary button-wide" disabled={busy}>{busy ? 'İşleniyor…' : register ? (inviteKind === 'team' ? 'Davetle ekibe katıl' : inviteKind === 'portal' ? 'Davetle hesap oluştur' : 'Ücretsiz denemeyi başlat') : 'Giriş yap'}<span>→</span></button>
      </form>
      {mode === 'Shop' && !inviteKind && <div className="auth-bottom">{register ? 'Zaten hesabınız var mı?' : 'İşletme hesabınız yok mu?'} <button type="button" onClick={() => { setRegister(!register); setError('') }}>{register ? 'Giriş yapın' : 'Ücretsiz hesap oluşturun'}</button></div>}
      {mode === 'Portal' && !inviteKind && <div className="portal-invite-note">Portal hesabı oluşturmak için servisinizden gelen davet bağlantısını açın.</div>}
    </div><div className="auth-legal">Devam ederek <u>Kullanım koşulları</u> ve <u>Gizlilik politikası</u>’nı kabul etmiş olursunuz.</div></div></div>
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
function LoadAlert({ message, busy, retry }: { message: string; busy: boolean; retry: () => void }) {
  if (!message && !busy) return null
  return <div className={`load-alert ${message ? 'has-error' : ''}`} role={message ? 'alert' : 'status'}>
    <span>{message || 'Veriler yükleniyor…'}</span>
    {message && <button type="button" className="button button-light button-small" disabled={busy} onClick={retry}>{busy ? 'Yenileniyor…' : 'Yeniden dene'}</button>}
  </div>
}
function VehicleListPanel({ vehicles, onHistory }: { vehicles: any[]; onHistory: (id: string) => void }) {
  return <div className="panel table-panel"><div className="panel-head"><div><h2>Araçlar <span className="count-pill">{vehicles.length}</span></h2><p>İzin verilmiş geçmişi açıp araç sahibi portal daveti oluşturun</p></div></div>{vehicles.length ? <div className="table-scroll"><table><thead><tr><th>ARAÇ</th><th>PLAKA</th><th>VIN</th><th></th></tr></thead><tbody>{vehicles.map(v => <tr key={`${v.id}:${v.customerId}`}><td><b>{v.make} {v.model} {v.modelYear}</b></td><td className="mono">{v.plate}</td><td>{v.vin || '—'}</td><td><button className="button button-light button-small" onClick={() => onHistory(v.id)}>İzinli servis geçmişi</button></td></tr>)}</tbody></table></div> : <Empty title="Kayıtlı araç yok" body="Bir müşteri adına araç kabul ettiğinizde burada listelenir." />}</div>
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
function Modal({ title, close, children, wide = false }: { title: string; close: () => void; children: ReactNode; wide?: boolean }) {
  const { registerModal, clearError } = useContext(FeedbackContext)
  useEffect(() => {
    const unregister = registerModal()
    return () => { unregister(); clearError() }
  }, [registerModal, clearError])
  return <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) close() }}><div className={`modal ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}><div className="modal-head"><div><span className="modal-eyebrow">SERVİS360</span><h3>{title}</h3></div><button className="icon-button" aria-label="Pencereyi kapat" onClick={close}>×</button></div><ModalFeedback />{children}</div></div>
}
function ComingSoon({ children, label = 'Yakında', className = '' }: { children: ReactNode; label?: string; className?: string }) {
  return <span className={`coming-soon ${className}`.trim()} aria-disabled="true">
    {children}
    <span className="coming-soon-ribbon" aria-hidden="true">{label}</span>
  </span>
}

function InviteSessionGate({ session, kind, onLogout, onDismiss }: { session: Session; kind: 'portal' | 'team'; onLogout: () => Promise<void>; onDismiss: () => void }) {
  const [busy, setBusy] = useState(false)
  const invitedEmail = new URLSearchParams(window.location.search).get('email') || ''
  const title = kind === 'portal' ? 'Araç sahibi portal daveti' : 'Ekip üyeliği daveti'
  const description = kind === 'portal'
    ? 'Bu davet bağlantısı araç sahibi portal hesabı oluşturmak için hazırlandı.'
    : 'Bu davet bağlantısı servis ekibine yeni bir çalışan hesabıyla katılmak için hazırlandı.'
  return <main className="startup-screen invite-gate"><section className="invite-gate-card">
    <div className="invite-gate-icon">{kind === 'portal' ? <CarFront size={24} /> : <Users size={24} />}</div>
    <span className="eyebrow text-eyebrow">SERVİS360 DAVETİ</span>
    <h1>{title}</h1>
    <p>{description} Şu anda <b>{session.displayName}</b> hesabıyla oturum açıksınız. Davetle devam etmek için önce bu oturumu kapatmalısınız.</p>
    <div className="invite-gate-identity">
      {invitedEmail && <div className="invite-gate-row"><span>Davet e-postası</span><b>{invitedEmail}</b></div>}
      <div className="invite-gate-row"><span>Açık oturum</span><b>{session.email}</b></div>
      <div className="invite-gate-row"><span>Hesap türü</span><b>{kind === 'portal' ? 'Araç sahibi portalı' : 'Servis ekibi'}</b></div>
    </div>
    <div className="invite-gate-actions">
      <button type="button" className="button button-primary" disabled={busy} onClick={async () => { setBusy(true); await onLogout() }}>{busy ? 'Çıkış yapılıyor…' : 'Çıkış yap ve davete devam et'}</button>
      <button type="button" className="button button-light" onClick={onDismiss} disabled={busy}>Uygulamaya dön</button>
    </div>
    <small className="invite-gate-note">Çıkış yaptıktan sonra davet e-postanız ve davet koduyla hesabınızı oluşturabilirsiniz. Bu işlem mevcut oturumunuzu kapatır.</small>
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

function ShopPage({ view, refreshKey, act, session }: { view: string; refreshKey: number; act: Act; session: Session }) {
  const [dashboard, setDashboard] = useState<any>(null)
  const [orders, setOrders] = useState<any[]>([])
  const [customers, setCustomers] = useState<any[]>([])
  const [vehicles, setVehicles] = useState<any[]>([])
  const [parts, setParts] = useState<any[]>([])
  const [appointments, setAppointments] = useState<any[]>([])
  const [cash, setCash] = useState<any[]>([])
  const [billing, setBilling] = useState<any>(null)
  const [team, setTeam] = useState<any[]>([])
  const [technicians, setTechnicians] = useState<any[]>([])
  const [teamInvite, setTeamInvite] = useState<any>(null)
  const [modal, setModal] = useState('')
  const [selectedOrder, setSelectedOrder] = useState<any>(null)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [loadError, setLoadError] = useState('')
  const [loadingData, setLoadingData] = useState(false)
  const intakeUploads = useRef(new Map<string, { orderId: string; uploadedFiles: Set<string> }>())
  const canFinance = ['Owner', 'Manager', 'Accountant'].includes(session.membershipRole || '')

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
        const results = await Promise.allSettled([api('/dashboard'), api('/work-orders'), api('/customers'), api('/vehicles'), api(canFinance ? '/inventory' : '/inventory/catalog'), api('/team/technicians')])
        record(results[0], 'Ana sayfa özeti yüklenemedi.', setDashboard); record(results[1], 'İş emirleri yüklenemedi.', setOrders)
        record(results[2], 'Müşteriler yüklenemedi.', setCustomers); record(results[3], 'Araçlar yüklenemedi.', setVehicles)
        record(results[4], 'Parça listesi yüklenemedi.', setParts); record(results[5], 'Usta listesi yüklenemedi; diğer kayıtlar kullanılabilir.', setTechnicians)
      }
      if (view === 'orders') {
        const results = await Promise.allSettled([api(`/work-orders${search ? `?q=${encodeURIComponent(search)}` : ''}`), api('/customers'), api('/vehicles'), api(canFinance ? '/inventory' : '/inventory/catalog'), api('/team/technicians')])
        record(results[0], 'İş emirleri yüklenemedi.', setOrders); record(results[1], 'Müşteriler yüklenemedi.', setCustomers)
        record(results[2], 'Araçlar yüklenemedi.', setVehicles); record(results[3], 'Parça listesi yüklenemedi.', setParts)
        record(results[4], 'Usta listesi yüklenemedi; müşteri ve araç kayıtları kullanılabilir.', setTechnicians)
      }
      if (view === 'customers') {
        const results = await Promise.allSettled([api('/customers'), api('/vehicles')])
        record(results[0], 'Müşteri listesi yüklenemedi.', setCustomers); record(results[1], 'Araç listesi yüklenemedi.', setVehicles)
      }
      if (view === 'inventory') record(await Promise.allSettled([api(`/inventory${search ? `?q=${encodeURIComponent(search)}` : ''}`)]).then(x => x[0]), 'Stok listesi yüklenemedi.', setParts)
      if (view === 'appointments') {
        const results = await Promise.allSettled([api('/appointments'), api('/customers'), api('/vehicles')])
        record(results[0], 'Randevular yüklenemedi.', setAppointments); record(results[1], 'Müşteriler yüklenemedi.', setCustomers); record(results[2], 'Araçlar yüklenemedi.', setVehicles)
      }
      if (view === 'finance') record(await Promise.allSettled([api('/cash-entries')]).then(x => x[0]), 'Gelir ve gider kayıtları yüklenemedi.', setCash)
      if (view === 'billing') record(await Promise.allSettled([api('/billing')]).then(x => x[0]), 'Abonelik bilgisi yüklenemedi.', setBilling)
      if (view === 'team') record(await Promise.allSettled([api('/team')]).then(x => x[0]), 'Ekip bilgileri yüklenemedi.', setTeam)
      setLoadError(failures.join(' '))
    } finally { setLoadingData(false) }
  }, [view, search, canFinance])
  useEffect(() => { void load() }, [load, refreshKey])

  const createOrder = async (e: FormEvent<HTMLFormElement>, idempotencyKey: string) => {
    e.preventDefault()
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
      const response = await fetch(`${API}/work-orders/${created.id}/documents?${query}`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': file.type }, body: file })
      if (!response.ok) throw new Error(`İş emri açıldı ancak ${file.name} fotoğrafı yüklenemedi.`)
      uploadState.uploadedFiles.add(fileKey)
    }
    intakeUploads.current.delete(idempotencyKey)
    setModal('')
  }
  const openOrder = async (id: string) => { try { const [detail, documents] = await Promise.all([api(`/work-orders/${id}`), api(`/work-orders/${id}/documents`)]); setSelectedOrder({ ...detail, documents }); setModal('order') } catch (e) { await act(async () => { throw e }) } }
  const changeStatus = async (status: string) => { if (!selectedOrder) return; const changed = await act(() => api(`/work-orders/${selectedOrder.id}/status`, json({ status })), 'İş emri durumu güncellendi.'); if (!changed) return; const [detail, documents] = await Promise.all([api(`/work-orders/${selectedOrder.id}`), api(`/work-orders/${selectedOrder.id}/documents`)]); setSelectedOrder({ ...detail, documents }) }
  const visibleOrders = statusFilter ? orders.filter(order => order.status === statusFilter) : orders

  if (view === 'overview') return <>
    <PageHeading eyebrow={new Intl.DateTimeFormat('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date()).toLocaleUpperCase('tr-TR')} title="Günaydın, işiniz yolunda mı?" description="Servisinizde bugün olup bitenlere hızlıca göz atın." action={<button className="button button-primary" onClick={() => setModal('new-order')}><b>＋</b> Yeni iş emri</button>} />
    <LoadAlert message={loadError} busy={loadingData} retry={() => void load()} />
    <div className="stats-grid"><StatCard label="Açık iş emri" value={dashboard?.openOrders ?? '—'} delta="Servisteki araçlar" icon="▤" tone="blue" /><StatCard label="Onay bekliyor" value={dashboard?.awaitingApproval ?? '—'} delta="Müşteri yanıtı gerekli" icon="◷" tone="amber" /><StatCard label="Bugün tamamlanan" value={dashboard?.completedToday ?? '—'} delta="Teslime hazır" icon="✓" tone="green" /><StatCard label="Bu ay tahsilat" value={dashboard?.monthIncome == null ? '—' : money(dashboard.monthIncome)} delta="Kayıtlı gelir" icon="₺" tone="purple" /></div>
    <div className="dashboard-grid"><div className="panel orders-panel"><div className="panel-head"><div><h2>Son iş emirleri</h2><p>Servis akışındaki güncel işler</p></div><button className="text-button" onClick={() => window.location.hash = '#orders'}>Tümünü gör <span>→</span></button></div><OrderTable orders={orders.slice(0, 6)} onOpen={id => void openOrder(id)} compact /><div className="panel-foot"><span>{orders.length} kayıt gösteriliyor</span><button className="text-button" onClick={() => setModal('new-order')}>＋ İş emri oluştur</button></div></div>
      <div className="panel side-panel"><div className="panel-head"><div><h2>Yaklaşan randevular</h2><p>Bugün ve sıradaki servisler</p></div><button className="text-button" onClick={() => window.location.hash = '#appointments'}>Tümünü gör <span>→</span></button></div>{dashboard?.nextAppointments?.length ? <div className="appointment-mini-list">{dashboard.nextAppointments.map((a: any) => <div className="appointment-mini" key={a.id}><div className="date-chip"><b>{new Date(a.startsAt).getDate()}</b><small>{new Intl.DateTimeFormat('tr-TR', { month: 'short' }).format(new Date(a.startsAt))}</small></div><div><b>{a.name}</b><small>{date(a.startsAt).split(' ').at(-1)} · {a.reason}</small></div><span className="mini-arrow">›</span></div>)}</div> : <Empty title="Yaklaşan randevu yok" body="Yeni randevular burada görünecek." />}<button className="button button-light button-wide" onClick={() => window.location.hash = '#appointments'}>Randevu takvimine git <span>→</span></button></div></div>
    <div className="panel quick-panel"><div className="panel-head"><div><h2>Hızlı işlemler</h2><p>Sık kullanılan servis adımları</p></div></div><div className="quick-actions"><button onClick={() => setModal('new-order')}><span className="quick-icon quick-blue"><CarFront size={19} /></span><b>Hızlı araç kabulü</b><small>Plaka, şikâyet ve fotoğraf ekleyin</small></button><button onClick={() => setModal('new-customer')}><span className="quick-icon quick-green"><UserRound size={18} /></span><b>Müşteri ekle</b><small>Müşteri ve araç kartı oluşturun</small></button>{canFinance && <button onClick={() => setModal('receipt')}><span className="quick-icon quick-purple"><Package size={18} /></span><b>Mal kabulü</b><small>Barkodla stok girişini hızlandırın</small></button>}<button onClick={() => setModal('new-appointment')}><span className="quick-icon quick-orange"><CalendarDays size={18} /></span><b>Randevu planla</b><small>Servis takvimini düzenleyin</small></button></div></div>
    {modal === 'new-order' && <QuickIntakeModal close={() => setModal('')} customers={customers} vehicles={vehicles} parts={parts} technicians={technicians} canOverrideMileage={['Owner', 'Manager'].includes(session.membershipRole || '')} onSubmit={async (e, key) => { let succeeded = false; await act(async () => { await createOrder(e, key); succeeded = true }, 'Araç kabulü ve iş emri oluşturuldu.'); return succeeded }} />}
    {modal === 'new-customer' && <CustomerModal close={() => setModal('')} onSubmit={async payload => { if (await act(() => api('/customers', json(payload)), 'Müşteri kaydedildi.')) setModal('') }} />}
    {modal === 'new-part' && <PartCardModal close={() => setModal('')} onSubmit={async payload => { await api('/inventory', json(payload)); await act(async () => undefined, 'Stok kartı oluşturuldu.'); setModal('') }} />}
    {modal === 'receipt' && <StockReceiptModal parts={parts} close={() => setModal('')} onSubmit={async payload => { await api('/inventory/receipts', json(payload)); await act(async () => undefined, 'Mal kabulü kaydedildi; stok hareketleri işlendi.'); setModal('') }} />}
    {modal === 'new-appointment' && <AppointmentModal close={() => setModal('')} customers={customers} vehicles={vehicles} onSubmit={async payload => { if (await act(() => api('/appointments', json(payload)), 'Randevu oluşturuldu.')) setModal('') }} />}
  </>

  if (view === 'orders') return <>
    <PageHeading eyebrow="SERVİS OPERASYONU" title="İş emirleri" description="Araç kabulünden teslimata kadar tüm servis işlerini yönetin." action={<button className="button button-primary" onClick={() => setModal('new-order')}>＋ Yeni iş emri</button>} />
    <LoadAlert message={loadError} busy={loadingData} retry={() => void load()} />
    <div className="toolbar"><div className="search-box"><span>⌕</span><input value={search} onChange={e => setSearch(e.target.value)} placeholder="İş emri, plaka veya müşteri ara" /></div><button className="button button-light" onClick={() => void load()}>↻ Yenile</button><label className="filter-select"><span>Durum</span><select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} aria-label="Durum filtresi"><option value="">Tümü</option>{Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label></div>
    <div className="panel table-panel"><div className="panel-head"><div><h2>Tüm işler <span className="count-pill">{visibleOrders.length}</span></h2><p>{statusFilter ? `${statusLabels[statusFilter] || statusFilter} durumundaki işler` : 'En son güncellenenler üstte'}</p></div></div><OrderTable orders={visibleOrders} onOpen={id => void openOrder(id)} /></div>
    {modal === 'new-order' && <QuickIntakeModal close={() => setModal('')} customers={customers} vehicles={vehicles} parts={parts} technicians={technicians} canOverrideMileage={['Owner', 'Manager'].includes(session.membershipRole || '')} onSubmit={async (e, key) => { let succeeded = false; await act(async () => { await createOrder(e, key); succeeded = true }, 'Araç kabulü ve iş emri oluşturuldu.'); return succeeded }} />}
    {modal === 'order' && selectedOrder && <OrderDetailModal order={selectedOrder} close={() => setModal('')} changeStatus={changeStatus} act={act} session={session} />}
  </>

  if (view === 'customers') return <>
    <PageHeading eyebrow="MÜŞTERİ & ARAÇ KAYITLARI" title="Müşteri ve araçlar" description="Müşteri ilişkilerinizi ve servis verdiğiniz araçları tek yerde tutun." action={<button className="button button-primary" onClick={() => setModal('customer')}>＋ Müşteri ekle</button>} />
    <LoadAlert message={loadError} busy={loadingData} retry={() => void load()} />
    <div className="toolbar"><div className="search-box"><span>⌕</span><input value={search} onChange={e => setSearch(e.target.value)} placeholder="İsim, telefon veya plaka ara" /></div><span className="toolbar-count">{customers.length} müşteri · {vehicles.length} araç</span></div>
    <div className="panel table-panel"><div className="panel-head"><div><h2>Müşteri listesi <span className="count-pill">{customers.length}</span></h2><p>Servisinizde kayıtlı müşteriler</p></div></div>{customers.length ? <div className="table-scroll"><table><thead><tr><th>MÜŞTERİ</th><th>TELEFON</th><th>E-POSTA</th><th>KAYITLI ARAÇLAR</th><th>İŞLEM</th></tr></thead><tbody>{customers.filter(c => !search || `${c.name} ${c.phone} ${c.email}`.toLowerCase().includes(search.toLowerCase())).map(c => <tr key={c.id}><td><div className="person-cell"><div className="person-avatar">{c.name.slice(0, 1)}</div><b>{c.name}</b></div></td><td>{c.phone || '—'}</td><td>{c.email || '—'}</td><td>{vehicles.filter(v => v.customerId === c.id).map(v => v.plate).slice(0, 2).join(', ') || '—'}</td><td><button className="button button-light button-small" onClick={() => setModal(`invite:${c.id}`)}>Portal daveti</button></td></tr>)}</tbody></table></div> : <Empty title="Henüz müşteri kaydı yok" body="İlk müşterinizi ekleyerek servis akışını başlatın." />}</div>
    <VehicleListPanel vehicles={vehicles.filter(v => !search || `${v.plate} ${v.vin} ${v.make} ${v.model}`.toLowerCase().includes(search.toLowerCase()))} onHistory={id => setModal(`history:${id}`)} />
    {modal === 'customer' && <CustomerModal close={() => setModal('')} onSubmit={async payload => { if (await act(() => api('/customers', json(payload)), 'Müşteri kaydedildi.')) setModal('') }} />}
    {modal.startsWith('invite:') && <PortalInviteModal customer={customers.find(c => c.id === modal.slice(7))} vehicles={vehicles.filter(v => v.customerId === modal.slice(7))} close={() => setModal('')} act={act} />}
    {modal.startsWith('history:') && <SharedHistoryModal vehicle={vehicles.find(v => v.id === modal.slice('history:'.length))} close={() => setModal('')} />}
  </>

  if (view === 'inventory') return <>
    <PageHeading eyebrow="PARÇA & DEPO" title="Stok yönetimi" description="Parça kartlarını, stok seviyelerini ve hareketleri izleyin." action={<div className="heading-actions"><button className="button button-light" onClick={() => setModal('receipt')}><ScanLine size={17} /> Mal kabulü</button><button className="button button-primary" onClick={() => setModal('part')}><Plus size={17} /> Parça ekle</button></div>} />
    <LoadAlert message={loadError} busy={loadingData} retry={() => void load()} />
    <div className="stats-grid stats-three"><StatCard label="Toplam parça kartı" value={parts.length} icon="▧" tone="blue" /><StatCard label="Kritik stok" value={parts.filter(p => p.quantityOnHand <= p.reorderLevel).length} icon="◷" tone="amber" /><StatCard label="Depo değeri" value={money(parts.reduce((sum, p) => sum + p.quantityOnHand * p.costPrice, 0))} icon="₺" tone="purple" /></div>
    <div className="toolbar"><div className="search-box"><Search size={17} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Parça adı, stok kodu veya barkod" /></div><button className="button button-light" onClick={() => void load()}>Yenile</button></div>
    <div className="panel table-panel"><div className="panel-head"><div><h2>Parça listesi</h2><p>Stok miktarı, barkod ve fiyat bilgisi</p></div></div>{parts.length ? <div className="table-scroll"><table><thead><tr><th>STOK KODU</th><th>BARKOD</th><th>PARÇA</th><th>STOK</th><th>ALIŞ</th><th>SATIŞ</th><th>DURUM</th><th></th></tr></thead><tbody>{parts.map(p => <tr key={p.id}><td className="mono">{p.sku}</td><td className="mono">{p.barcode || '—'}</td><td><b>{p.name}</b></td><td>{p.quantityOnHand} {p.unit}</td><td>{money(p.costPrice)}</td><td>{money(p.salePrice)}</td><td><span className={`stock-state ${p.quantityOnHand <= p.reorderLevel ? 'stock-low' : 'stock-ok'}`}><i />{p.quantityOnHand <= p.reorderLevel ? 'Stok az' : 'Stokta'}</span></td><td><button className="row-more" onClick={() => setModal(`adjust:${p.id}`)}>···</button></td></tr>)}</tbody></table></div> : <Empty title="Stok kartı bulunamadı" body="İlk parçanızı ekleyerek stok takibine başlayın." />}</div>
    {modal === 'part' && <PartCardModal close={() => setModal('')} onSubmit={async payload => { await api('/inventory', json(payload)); await act(async () => undefined, 'Stok kartı oluşturuldu.'); setModal('') }} />}
    {modal === 'receipt' && <StockReceiptModal parts={parts} close={() => setModal('')} onSubmit={async payload => { await api('/inventory/receipts', json(payload)); await act(async () => undefined, 'Mal kabulü kaydedildi; stok hareketleri işlendi.'); setModal('') }} />}
    {modal.startsWith('adjust:') && <StockModal part={parts.find(p => p.id === modal.split(':')[1])} close={() => setModal('')} onSubmit={async payload => { if (await act(() => api(`/inventory/${modal.split(':')[1]}/adjustments`, json({ ...payload, idempotencyKey: crypto.randomUUID() })), 'Stok hareketi kaydedildi.')) setModal('') }} />}
  </>

  if (view === 'appointments') return <>
    <PageHeading eyebrow="SERVİS TAKVİMİ" title="Randevular" description="Araç kabullerini planlayın ve servis yoğunluğunu görün." action={<button className="button button-primary" onClick={() => setModal('appointment')}>＋ Randevu oluştur</button>} />
    <LoadAlert message={loadError} busy={loadingData} retry={() => void load()} />
    <div className="panel table-panel"><div className="panel-head"><div><h2>Randevu listesi <span className="count-pill">{appointments.length}</span></h2><p>Planlanan araç kabulleri</p></div><button className="button button-light" onClick={() => void load()}>↻ Yenile</button></div>{appointments.length ? <div className="table-scroll"><table><thead><tr><th>TARİH & SAAT</th><th>MÜŞTERİ</th><th>ARAÇ</th><th>AÇIKLAMA</th><th>DURUM</th></tr></thead><tbody>{appointments.map(a => <tr key={a.id}><td><b>{date(a.startsAt)}</b></td><td>{a.customer}</td><td>{vehicles.find(v => v.id === a.vehicleId)?.plate || '—'}</td><td>{a.reason}</td><td><span className="stock-state stock-ok"><i />{a.status}</span></td></tr>)}</tbody></table></div> : <Empty title="Takvim boş görünüyor" body="Yeni bir randevu ekleyerek planlamaya başlayın." />}</div>
    {modal === 'appointment' && <AppointmentModal close={() => setModal('')} customers={customers} vehicles={vehicles} onSubmit={async payload => { if (await act(() => api('/appointments', json(payload)), 'Randevu oluşturuldu.')) setModal('') }} />}
  </>

  if (view === 'finance') return <>
    <PageHeading eyebrow="GÜNLÜK KASA" title="Gelir ve gider" description="Operasyonel tahsilat ve harcamalarınızı basitçe takip edin." action={<button className="button button-primary" onClick={() => setModal('cash')}>＋ Kayıt ekle</button>} />
    <LoadAlert message={loadError} busy={loadingData} retry={() => void load()} />
    <div className="stats-grid stats-three"><StatCard label="Toplam tahsilat" value={money(cash.filter(c => c.type === 'Income').reduce((a, b) => a + b.amount, 0))} icon="↗" tone="green" /><StatCard label="Toplam gider" value={money(cash.filter(c => c.type === 'Expense').reduce((a, b) => a + b.amount, 0))} icon="↙" tone="amber" /><StatCard label="Net hareket" value={money(cash.reduce((a, b) => a + (b.type === 'Income' ? b.amount : -b.amount), 0))} icon="₺" tone="blue" /></div>
    <div className="panel table-panel"><div className="panel-head"><div><h2>Kasa hareketleri</h2><p>Servis operasyonu kayıtları</p></div></div>{cash.length ? <div className="table-scroll"><table><thead><tr><th>TARİH</th><th>TÜR</th><th>KATEGORİ</th><th>AÇIKLAMA</th><th>TUTAR</th></tr></thead><tbody>{cash.map(c => <tr key={c.id}><td>{dateOnly(c.entryDate)}</td><td><span className={`cash-kind ${c.type === 'Income' ? 'cash-in' : 'cash-out'}`}>{c.type === 'Income' ? 'Gelir' : 'Gider'}</span></td><td>{c.category}</td><td>{c.description}</td><td className="amount-cell">{c.type === 'Expense' ? '−' : '+'}{money(c.amount)}</td></tr>)}</tbody></table></div> : <Empty title="Henüz kasa kaydı yok" body="Tahsilat ve giderlerinizi kaydettiğinizde burada listelenir." />}</div>
    {modal === 'cash' && <CashModal close={() => setModal('')} onSubmit={async payload => { if (await act(() => api('/cash-entries', json(payload)), 'Kasa kaydı eklendi.')) { setModal(''); await load() } }} />}
  </>

  if (view === 'billing') return <>
    <PageHeading eyebrow="İŞLETME HESABI" title="Abonelik ve faturalar" description="Deneme sürenizi, yenileme gününüzü ve SaaS faturalarınızı takip edin." />
    <LoadAlert message={loadError} busy={loadingData} retry={() => void load()} />
    <div className="billing-banner"><div className="billing-symbol">₺</div><div><small>ABONELİK DURUMU</small><h2>{billing?.status === 'Trial' ? '30 günlük deneme sürüyor' : billing?.status === 'Active' ? 'Aboneliğiniz aktif' : billing?.status === 'ReadOnly' ? 'Ödeme gerekiyor' : 'Ödeme bekleniyor'}</h2><p>Yenileme günü her ayın 5’i · Hatırlatma ayın 1’inde · 3 gün ek süre</p></div><div className="billing-price"><strong>{money(billing?.monthlyPrice)}</strong><small>/ ay · {billing?.currency || 'TRY'}</small><ComingSoon className="billing-upgrade"><button type="button" className="button button-light button-small" disabled title="Plan yükseltme yakında kullanıma açılacak">Planı yükselt</button></ComingSoon></div></div>
    <div className="billing-cards"><div className="panel billing-info"><span className="subtle-label">DENEME DÖNEMİ</span><h3>{date(billing?.trialEndsAt)}</h3><p>İlk 30 gün ücretsiz. Deneme 5’inden önce biterse, deneme bitişinden sonraki 5’ine kadar olan süre ilk faturada orantılı hesaplanır.</p><div className="info-line"><span>İlk hatırlatma</span><b>Ayın 1’i veya deneme bitiş günü</b></div><div className="info-line"><span>Ödeme sonrası</span><b>Ödeme doğrulanınca anında erişim</b></div></div><div className="panel invoice-panel"><div className="panel-head"><div><h2>Abonelik faturaları</h2><p>SaaS aboneliğiniz için oluşturulan kayıtlar</p></div><div className="panel-head-actions"><ComingSoon><button type="button" className="button button-light button-small" disabled>Online ödeme</button></ComingSoon><span className="count-pill">{billing?.invoices?.length || 0}</span></div></div>{billing?.invoices?.length ? <div className="invoice-list">{billing.invoices.map((i: any) => <div className="invoice-row" key={i.id}><div className="invoice-file">▤</div><div className="invoice-copy"><b>{i.number}</b><small>{date(i.issuedAt).split(' ').slice(0, 3).join(' ')}</small></div><b>{money(i.amount)}</b><span className={`invoice-status ${i.status === 'Paid' ? 'paid' : 'open'}`}>{i.status === 'Paid' ? 'Ödendi' : i.status === 'Void' ? 'İptal' : 'Açık'}</span>{i.checkoutUrl && <a className="button button-primary button-small" href={i.checkoutUrl}>Öde</a>}</div>)}</div> : <Empty title="Henüz fatura oluşmadı" body="Deneme dönemi sonrasında abonelik faturaları burada listelenecek." />}</div></div>
    <div className="coming-soon-note"><span className="coming-soon-ribbon">Yakında</span><div className="inline-note"><span>i</span> Resmî e-Fatura/e-Arşiv sağlayıcısı ve kesim kuralları muhasebeciyle doğrulanana kadar bu ekran SaaS abonelik kayıtlarını gösterir. Servis müşterilerine kesilen belgelerden ayrıdır.</div></div>
  </>
  if (view === 'team') return <>
    <PageHeading eyebrow="İŞLETME ERİŞİMİ" title="Ekip yönetimi" description="Her çalışana ayrı hesap verin; rolü gerektiğinde değiştirin veya erişimi kapatın." action={<button className="button button-primary" onClick={() => setModal('team-invite')}>＋ Ekip üyesi davet et</button>} />
    <LoadAlert message={loadError} busy={loadingData} retry={() => void load()} />
    <div className="privacy-banner"><div className="privacy-icon">♙</div><div><b>Her çalışan kendi hesabını kullanır</b><p>Yönetici ve muhasebe izinleri ayrıdır. Bir çalışanın üyeliğini kaldırdığınızda sonraki isteğinde erişimi kapanır.</p></div></div>
    <div className="panel table-panel"><div className="panel-head"><div><h2>Aktif ekip üyeleri <span className="count-pill">{team.length}</span></h2><p>İşletme hesabına erişebilen kullanıcılar</p></div></div><div className="panel-note">Rol değişikliği üyenin sonraki girişinde etkin olur; mevcut oturumunda eski yetkisi devam eder.</div>{team.length ? <div className="table-scroll"><table><thead><tr><th>ÇALIŞAN</th><th>E-POSTA</th><th>ERİŞİM YETKİSİ</th><th>MESLEK UNVANI</th><th>EKİBE KATILMA</th><th></th></tr></thead><tbody>{team.map(m => <tr key={m.userId}><td><div className="person-cell"><div className="person-avatar">{m.displayName.slice(0, 1)}</div><b>{m.displayName}</b></div></td><td>{m.email}</td><td>{m.role === 'Owner' || m.userId === session.userId ? <span className={`role-chip role-${m.role.toLowerCase()}`}>{roleLabels[m.role] || m.role}</span> : <TeamRoleSelect member={m} act={act} />}</td><td>{m.jobTitle ? jobTitleLabels[m.jobTitle] || m.jobTitle : '—'}</td><td>{date(m.joinedAt)}</td><td>{m.role !== 'Owner' && m.userId !== session.userId && <button className="button button-danger-small" onClick={async () => { if (await act(() => api(`/team/${m.userId}`, { method: 'DELETE' }), 'Ekip erişimi kaldırıldı.')) await load() }}>Erişimi kaldır</button>}</td></tr>)}</tbody></table></div> : <Empty title="Henüz ekip üyesi yok" body="İlk çalışan davetinizi oluşturarak ekibinizi kurun." />}</div>
    {modal === 'team-invite' && <Modal title="Ekip üyesi davet et" close={() => { setModal(''); setTeamInvite(null) }}><form className="modal-form" onSubmit={async e => { e.preventDefault(); const f = new FormData(e.currentTarget); let result: any; await act(async () => { result = await api('/team/invites', json({ email: f.get('email'), role: f.get('role'), jobTitle: f.get('jobTitle') })) }, 'Ekip daveti oluşturuldu.'); if (result) setTeamInvite(result) }}><label>E-posta<input name="email" type="email" required placeholder="calisan@servis.com" /></label><label>Erişim yetkisi<select name="role" required defaultValue=""><option value="" disabled>Yetki seçin</option><option value="Technician">Teknisyen</option><option value="Advisor">Servis danışmanı</option><option value="Accountant">Muhasebe</option><option value="Manager">Yönetici</option></select></label><label>Meslek unvanı<select name="jobTitle"><option value="Mechanic">Oto mekanik ustası</option><option value="Apprentice">Çırak</option><option value="Intern">Stajyer</option><option value="Journeyman">Kalfa</option><option value="AutoElectrician">Oto elektrik ustası</option><option value="BodyTechnician">Kaporta ustası</option><option value="Painter">Boya ustası</option><option value="TireTechnician">Lastik / ön düzen ustası</option><option value="DiagnosticTechnician">Diagnostik ustası</option><option value="PartsWarehouse">Depo / yedek parça sorumlusu</option><option value="ServiceAdvisor">Servis danışmanı</option><option value="ServiceManager">Servis yöneticisi</option><option value="Accountant">Muhasebe personeli</option></select></label>{teamInvite && <div className="invite-result"><b>Davet kodu hazır · {teamInvite.email}</b><small>{roleLabels[teamInvite.role] || teamInvite.role} · {jobTitleLabels[teamInvite.jobTitle] || teamInvite.jobTitle} · Son kullanım {date(teamInvite.expiresAt)}</small><code>{teamInvite.token}</code><a href={`/?teamInvite=${encodeURIComponent(teamInvite.token)}&email=${encodeURIComponent(teamInvite.email)}`} target="_blank">Davet bağlantısını aç ↗</a><button type="button" className="button button-light" onClick={() => void navigator.clipboard?.writeText(`${window.location.origin}/?teamInvite=${encodeURIComponent(teamInvite.token)}&email=${encodeURIComponent(teamInvite.email)}`)}>Bağlantıyı kopyala</button></div>}<div className="modal-actions"><button type="button" className="button button-light" onClick={() => { setModal(''); setTeamInvite(null) }}>Kapat</button><button className="button button-primary">Davet kodu oluştur</button></div></form></Modal>}
  </>
  return <div />
}

function OrderTable({ orders, onOpen, compact = false }: { orders: any[]; onOpen: (id: string) => void; compact?: boolean }) {
  if (!orders.length) return <Empty title="Gösterilecek iş emri yok" body="Yeni bir iş emri oluşturarak servis akışını başlatın." />
  return <div className="table-scroll"><table><thead><tr><th>İŞ EMRİ</th><th>MÜŞTERİ / ARAÇ</th><th>GELİŞ TARİHİ</th><th>DURUM</th><th>{compact ? 'TUTAR' : 'TOPLAM'}</th><th></th></tr></thead><tbody>{orders.map(o => <tr key={o.id} onClick={() => onOpen(o.id)} className="click-row"><td><b className="order-number">{o.number}</b></td><td><div className="stack-cell"><b>{o.customer?.name || o.customer}</b><small>{o.vehicle?.plate || o.plate}{o.vehicle?.make ? ` · ${o.vehicle.make} ${o.vehicle.model || ''}` : ''}</small></div></td><td>{date(o.openedAt)}</td><td><StatusBadge value={o.status} stockWaiting={Boolean(o.stockShortages?.length)} /></td><td className="amount-cell">{money(o.total)}</td><td><button className="row-more" onClick={e => { e.stopPropagation(); onOpen(o.id) }}>···</button></td></tr>)}</tbody></table></div>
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
    <div className="form-grid"><label>İşlem türü<select name="lineType" value={lineType} onChange={e => setLineType(e.target.value)}><option value="Labor">İşçilik</option><option value="Part">Parça</option></select></label>{lineType === 'Part' && <label>Stoktan parça<select name="partId" defaultValue=""><option value="">Parça seçin</option>{parts.map(p => <option key={p.id} value={p.id}>{p.sku} · {p.name} ({p.quantityOnHand})</option>)}</select></label>}<label className="span-two">Açıklama<input name="lineDescription" required placeholder="Örn. Periyodik bakım" /></label><label>Miktar<StepperInput name="quantity" label="Miktar" min={1} initial={1} step={1} /></label><label>Birim fiyat (₺)<StepperInput name="unitPrice" label="Birim fiyat" min={0} initial={0} step={100} /></label></div>
    <div className="modal-actions"><button type="button" className="button button-light" onClick={close}>Vazgeç</button><button className="button button-primary">İş emri oluştur <span>→</span></button></div>
  </form></Modal>
}
function QuickIntakeModal({ close, customers, vehicles, parts, technicians, canOverrideMileage, onSubmit }: { close: () => void; customers: any[]; vehicles: any[]; parts: any[]; technicians: any[]; canOverrideMileage: boolean; onSubmit: (e: FormEvent<HTMLFormElement>, idempotencyKey: string) => Promise<boolean> }) {
  const [customerMode, setCustomerMode] = useState<'existing' | 'new'>('existing')
  const [vehicleMode, setVehicleMode] = useState<'existing' | 'new'>('new')
  const [customerId, setCustomerId] = useState('')
  const [customerSearch, setCustomerSearch] = useState('')
  const [vehicleSearch, setVehicleSearch] = useState('')
  const [newPhone, setNewPhone] = useState('')
  const [newEmail, setNewEmail] = useState('')
  const [lineType, setLineType] = useState('Labor')
  const [complaint, setComplaint] = useState('')
  const [lineDescription, setLineDescription] = useState('')
  const [busy, setBusy] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const submission = useRef({ signature: '', key: '' })
  const customerVehicles = vehicles.filter(v => v.customerId === customerId && (!vehicleSearch || `${v.plate} ${v.vin} ${v.make} ${v.model}`.toLowerCase().includes(vehicleSearch.toLowerCase())))
  const filteredCustomers = customers.filter(c => !customerSearch || `${c.name} ${c.phone} ${c.email}`.toLowerCase().includes(customerSearch.toLowerCase()))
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
  const presets = [['Periyodik bakım', 'Periyodik bakım talebi', 'Periyodik bakım işçiliği'], ['Arıza tespiti', 'Arıza tespiti talebi', 'Arıza tespit işçiliği'], ['Fren', 'Fren sistemi kontrolü / onarımı', 'Fren sistemi işçiliği'], ['Lastik', 'Lastik ve basınç kontrolü', 'Lastik işçiliği']]
  return <Modal title="Hızlı araç kabulü" close={close} wide><form className="modal-form intake-form" onSubmit={e => void submitForm(e)}>
    <input type="hidden" name="customerMode" value={customerMode} /><input type="hidden" name="vehicleMode" value={vehicleMode} />
    <div className="intake-steps"><span className="step-active">1 <b>Müşteri & araç</b></span><i /><span className="step-active">2 <b>Kabul bilgileri</b></span><i /><span className="step-active">3 <b>İş emri</b></span></div>
    <div className="form-section-title"><span>01</span><div><b>Müşteri ve araç</b><small>Plaka, VIN veya telefonla hızlıca bulun</small></div></div>
    <div className="segmented"><button type="button" className={customerMode === 'existing' ? 'selected' : ''} onClick={() => { setCustomerMode('existing'); setVehicleMode('new') }}>Kayıtlı müşteri</button><button type="button" className={customerMode === 'new' ? 'selected' : ''} onClick={() => { setCustomerMode('new'); setVehicleMode('new'); setCustomerId('') }}>Yeni müşteri</button></div>
    {customerMode === 'existing' ? <><label>Müşteri ara<input value={customerSearch} onChange={e => setCustomerSearch(e.target.value)} placeholder="Ad veya telefon numarası" /></label><label>Müşteri<select name="customerId" required value={customerId} onChange={e => setCustomerId(e.target.value)}><option value="">Müşteri seçin</option>{filteredCustomers.map(c => <option key={c.id} value={c.id}>{c.name} · {c.phone || 'telefon yok'}</option>)}</select></label></> : <><div className="form-grid"><label>Ad<input name="customerFirstName" required placeholder="Müşteri adı" /></label><label>Soyad<input name="customerLastName" placeholder="Soyadı" /></label><label>Telefon<input name="phone" value={newPhone} onChange={e => setNewPhone(e.target.value)} placeholder="05xx xxx xx xx" /></label><label>E-posta<input name="email" type="email" value={newEmail} onChange={e => setNewEmail(e.target.value)} placeholder="ornek@servis.com" /></label></div>{possibleDuplicates.length > 0 && <div className="duplicate-suggestions" role="status"><b>Benzer müşteri kayıtları bulundu</b><small>Aynı telefon veya e-posta kullanılıyor. İsterseniz mevcut kaydı seçin; hiçbir kayıt otomatik birleştirilmez.</small>{possibleDuplicates.map(c => <button type="button" key={c.id} className="button button-light button-small" onClick={() => { setCustomerId(c.id); setCustomerSearch(''); setCustomerMode('existing'); setVehicleMode('new') }}>{c.name}{c.phone ? ` · ${c.phone}` : ''} — mevcut müşteriyi kullan</button>)}</div>}</>}
    {customerMode === 'existing' && <><div className="segmented"><button type="button" className={vehicleMode === 'existing' ? 'selected' : ''} disabled={!customerVehicles.length} onClick={() => setVehicleMode('existing')}>Kayıtlı araç</button><button type="button" className={vehicleMode === 'new' ? 'selected' : ''} onClick={() => setVehicleMode('new')}>Yeni araç</button></div>{vehicleMode === 'existing' && <><label>Araç ara<input value={vehicleSearch} onChange={e => setVehicleSearch(e.target.value)} placeholder="Plaka veya şasi numarası" /></label><label>Araç<select name="vehicleId" required defaultValue=""><option value="">Araç seçin</option>{customerVehicles.map(v => <option key={v.id} value={v.id}>{v.plate} · {v.make} {v.model} {v.vin ? `· ${v.vin}` : ''}</option>)}</select></label></>}</>}
    {vehicleMode === 'new' && <div className="form-grid"><label>Plaka<input name="plate" required placeholder="34 ABC 123" /></label><label>Şasi no (VIN)<input name="vin" placeholder="İsteğe bağlı" /></label><label>Marka<input name="make" placeholder="Örn. Renault" /></label><label>Model<input name="model" placeholder="Örn. Clio" /></label><label>Model yılı<input name="modelYear" type="number" min="1950" max="2035" placeholder="2022" /></label></div>}
    <label>Kilometre<input name="mileage" type="number" min="0" step="1" placeholder="128500" /></label>{canOverrideMileage && <label className="span-two">Kilometre düzeltme gerekçesi <span className="optional">Yalnızca önceki kayıttan düşükse</span><input name="mileageOverrideReason" maxLength={500} placeholder="Örn. kilometre sayacı değiştirildi" /></label>}
    <div className="form-section-title section-gap"><span>02</span><div><b>Servis kabulü</b><small>Sık kullanılan işlemle başlayın; bilgileri düzenleyebilirsiniz</small></div></div>
    <div className="preset-list">{presets.map(([label, issue, line]) => <button type="button" key={label} className={`preset-chip ${lineDescription === line ? 'selected' : ''}`} onClick={() => { setComplaint(issue); setLineDescription(line); setLineType('Labor') }}><Wrench size={15} />{label}</button>)}</div>
    <div className="form-grid"><label className="span-two">Müşteri şikâyeti<input name="complaint" value={complaint} onChange={e => setComplaint(e.target.value)} placeholder="Araç kabulünde aktarılan şikâyet" /></label><label className="span-two">Hasar / kabul notu<input name="damage" placeholder="Görülen hasar ve teslim alınan eşyalar" /></label><label className="span-two">Servis içi not <span className="optional">Müşteriye gösterilmez</span><input name="internalNotes" placeholder="Usta veya servis ekibi için" /></label><label className="span-two">İlk durum fotoğrafları<input name="intakePhotos" type="file" accept="image/jpeg,image/png,image/webp" multiple /><small>Fotoğraflar başlangıçta servis içinde kalır; araç sahibiyle paylaşım daha sonra seçilir.</small></label></div>
    <div className="form-section-title section-gap"><span>03</span><div><b>İş emri ve sorumlu usta</b><small>İlk teklif satırını ve atamayı kontrol edin</small></div></div>
    <div className="form-grid"><label>Usta ataması<select name="assignedUserId" defaultValue=""><option value="">Henüz atanmadı</option>{technicians.map(t => <option key={t.userId} value={t.userId}>{t.displayName}</option>)}</select></label><label>İşlem türü<select name="lineType" value={lineType} onChange={e => setLineType(e.target.value)}><option value="Labor">İşçilik</option><option value="Part">Parça</option></select></label>{lineType === 'Part' && <label>Stoktan parça<select name="partId" defaultValue=""><option value="">Parça seçin</option>{parts.map(p => <option key={p.id} value={p.id}>{p.sku} · {p.name} ({p.quantityOnHand})</option>)}</select></label>}<label className="span-two">İlk iş kalemi<input name="lineDescription" value={lineDescription} onChange={e => setLineDescription(e.target.value)} required placeholder="Örn. Periyodik bakım işçiliği" /></label><label>Miktar<StepperInput name="quantity" label="Miktar" min={1} initial={1} step={1} /></label><label>Birim fiyat (₺)<StepperInput name="unitPrice" label="Birim fiyat" min={0} initial={0} step={100} /></label></div>
    {submitError && <div className="form-error" role="alert">{submitError}</div>}
    <div className="modal-actions"><button type="button" className="button button-light" disabled={busy} onClick={close}>Vazgeç</button><button className="button button-primary" disabled={busy}><CarFront size={17} /> {busy ? 'Kaydediliyor…' : 'Kabulü tamamla ve iş emri aç'}</button></div>
  </form></Modal>
}

function CustomerModal({ close, onSubmit }: { close: () => void; onSubmit: (payload: any) => void }) {
  const [isCompany, setIsCompany] = useState(false)
  return <Modal title="Yeni müşteri" close={close}><form className="modal-form" onSubmit={e => {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    onSubmit(isCompany
      ? { firstName: '', lastName: '', companyName: f.get('companyName'), phone: f.get('phone'), email: f.get('email'), notes: f.get('notes') }
      : { firstName: f.get('firstName'), lastName: f.get('lastName'), companyName: null, phone: f.get('phone'), email: f.get('email'), notes: f.get('notes') })
  }}>
    <div className="segmented"><button type="button" className={!isCompany ? 'selected' : ''} onClick={() => setIsCompany(false)}>Bireysel</button><button type="button" className={isCompany ? 'selected' : ''} onClick={() => setIsCompany(true)}>Firma</button></div>
    {isCompany ? <label>Firma adı<input name="companyName" required maxLength={160} placeholder="Örn. Yılmaz Oto Servis" /></label> : <div className="form-grid"><label>Ad<input name="firstName" required maxLength={80} placeholder="Müşteri adı" /></label><label>Soyad<input name="lastName" maxLength={80} placeholder="Soyadı" /></label></div>}
    <label>Telefon<input name="phone" maxLength={32} placeholder="05xx xxx xx xx" /></label>
    <label>E-posta<input name="email" type="email" placeholder="ornek@eposta.com" /></label>
    <label>Not<textarea name="notes" rows={3} placeholder="İsteğe bağlı müşteri notu" /></label>
    <div className="modal-actions"><button type="button" className="button button-light" onClick={close}>Vazgeç</button><button className="button button-primary">Müşteriyi kaydet</button></div>
  </form></Modal>
}
function PortalInviteModal({ customer, vehicles, close, act }: { customer: any; vehicles: any[]; close: () => void; act: Act }) {
  const [invite, setInvite] = useState<any>(null)
  return <Modal title="Araç sahibi portal daveti" close={close}><form className="modal-form" onSubmit={async e => { e.preventDefault(); const f = new FormData(e.currentTarget); let result: any; const email = String(f.get('email') || ''); await act(async () => { result = await api('/portal-invites', json({ customerId: customer.id, vehicleId: f.get('vehicleId'), email })) }, 'Portal daveti oluşturuldu.'); if (result) setInvite({ ...result, email }) }}><div className="part-summary"><b>{customer?.name}</b><span>Araç sahibinin e-posta adresine tek kullanımlı hesap daveti oluşturun.</span></div><label>Araç<select name="vehicleId" required><option value="">Araç seçin</option>{vehicles.map(v => <option key={v.id} value={v.id}>{v.plate} · {v.make} {v.model}</option>)}</select></label><label>E-posta<input name="email" type="email" required defaultValue={customer?.email || ''} placeholder="aracsahibi@eposta.com" /></label>{invite && <div className="invite-result"><b>Davet hazır · 7 gün geçerli</b><small>Bağlantıyı araç sahibine güvenli kanaldan iletin.</small><code>{invite.token}</code><a href={`/?portalInvite=${encodeURIComponent(invite.token)}&email=${encodeURIComponent(invite.email)}`} target="_blank">Portal kayıt bağlantısını aç ↗</a><button type="button" className="button button-light" onClick={() => void navigator.clipboard?.writeText(`${window.location.origin}/?portalInvite=${encodeURIComponent(invite.token)}&email=${encodeURIComponent(invite.email)}`)}>Bağlantıyı kopyala</button></div>}<div className="modal-actions"><button type="button" className="button button-light" onClick={close}>Kapat</button>{!invite && <button className="button button-primary">Davet oluştur</button>}</div></form></Modal>
}
function PartCardModal({ close, onSubmit, initialBarcode = '' }: { close: () => void; onSubmit: (payload: any) => Promise<void> | void; initialBarcode?: string }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); setBusy(true); setError(''); const f = new FormData(e.currentTarget); try { await onSubmit({ sku: f.get('sku'), barcode: f.get('barcode'), name: f.get('name'), unit: f.get('unit'), initialQuantity: Number(f.get('quantity')), reorderLevel: Number(f.get('reorder')), costPrice: Number(f.get('cost')), salePrice: Number(f.get('sale')) }) } catch (e) { setError(e instanceof Error ? e.message : 'Parça kartı kaydedilemedi.') } finally { setBusy(false) } }
  return <Modal title="Yeni parça kartı" close={close}><form className="modal-form" onSubmit={e => void submit(e)}><div className="form-grid"><label>Stok kodu<input name="sku" required placeholder="YAG-5W30" defaultValue={initialBarcode} /></label><label>Barkod / QR kodu<input name="barcode" defaultValue={initialBarcode} placeholder="EAN, Code 128 veya QR metni" /></label><label className="span-two">Parça adı<input name="name" required placeholder="5W-30 Motor Yağı" /></label><label>Birim<select name="unit"><option>Adet</option><option>Litre</option><option>Set</option><option>Kutu</option></select></label><label>Başlangıç stoku<input name="quantity" type="number" min="0" step="0.001" defaultValue="0" /></label><label>Minimum seviye<input name="reorder" type="number" min="0" step="0.001" defaultValue="2" /></label><label>Alış fiyatı<input name="cost" type="number" min="0" step="0.01" defaultValue="0" /></label><label>Satış fiyatı<input name="sale" type="number" min="0" step="0.01" defaultValue="0" /></label></div>{error && <div className="form-error">{error}</div>}<div className="modal-actions"><button type="button" className="button button-light" onClick={close}>Vazgeç</button><button className="button button-primary" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Parça kartını kaydet'}</button></div></form></Modal>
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
  const addPart = (part: any) => { setLines(old => { const found = old.find(x => x.part.id === part.id); return found ? old.map(x => x.part.id === part.id ? { ...x, quantity: x.quantity + 1 } : x) : [...old, { part, quantity: 1 }] }); setMessage(`${part.name} mal kabul listesine eklendi.`); setUnknownCode('') }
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
    <div className="form-grid"><label>Tedarikçi <span className="optional">İsteğe bağlı</span><input value={supplier} onChange={e => setSupplier(e.target.value)} placeholder="Firma adı" /></label><label>İrsaliye / belge no <span className="optional">İsteğe bağlı</span><input value={reference} onChange={e => setReference(e.target.value)} placeholder="Örn. IRS-2026-001" /></label></div>
    <div className="receipt-list panel"><div className="receipt-list-head"><div><b>Mal kabul satırları</b><small>{lines.length} farklı parça</small></div><b>{lines.reduce((n, x) => n + x.quantity, 0)} toplam birim</b></div>{lines.length ? lines.map(line => <div className="receipt-line" key={line.part.id}><div><b>{line.part.name}</b><small>{line.part.sku} · {line.part.barcode || 'barkod yok'} · mevcut {line.part.quantityOnHand} {line.part.unit}</small></div><label>Miktar<input type="number" min="0.001" step="0.001" value={line.quantity} onChange={e => setLines(old => old.map(x => x.part.id === line.part.id ? { ...x, quantity: Number(e.target.value) } : x))} /></label><button type="button" className="icon-button" aria-label="Satırı kaldır" onClick={() => setLines(old => old.filter(x => x.part.id !== line.part.id))}><X size={17} /></button></div>) : <div className="receipt-empty">Taradığınız veya girdiğiniz parçalar burada listelenir.</div>}</div>
    <div className="modal-actions"><button type="button" className="button button-light" onClick={() => { stopCamera(); close() }}>Vazgeç</button><button className="button button-primary" disabled={!lines.length || busy}>{busy ? 'Stok işleniyor…' : `Mal kabulünü kaydet · ${lines.length}`}</button></div>
  </form></Modal>
}

function StockModal({ part, close, onSubmit }: { part?: any; close: () => void; onSubmit: (payload: any) => void }) { return <Modal title="Stok hareketi" close={close}><form className="modal-form" onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); onSubmit({ quantityDelta: Number(f.get('quantity')), reason: f.get('reason'), idempotencyKey: '' }) }}><div className="part-summary"><b>{part?.name}</b><span>{part?.sku} · Mevcut: {part?.quantityOnHand} {part?.unit}</span></div><label>Miktar değişimi<input name="quantity" type="number" step="0.001" required placeholder="Giriş için 5, çıkış için -1" /></label><label>Gerekçe<input name="reason" required placeholder="Sayım düzeltmesi / mal kabulü" /></label><div className="modal-actions"><button type="button" className="button button-light" onClick={close}>Vazgeç</button><button className="button button-primary">Hareketi kaydet</button></div></form></Modal> }
function AppointmentModal({ close, customers, vehicles, onSubmit }: { close: () => void; customers: any[]; vehicles: any[]; onSubmit: (payload: any) => void }) { const [customerId, setCustomerId] = useState(''); const filteredVehicles = vehicles.filter(v => v.customerId === customerId); return <Modal title="Randevu oluştur" close={close}><form className="modal-form" onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); onSubmit({ customerId, vehicleId: f.get('vehicleId'), startsAt: new Date(String(f.get('startsAt'))).toISOString(), reason: f.get('reason') }) }}><label>Müşteri<select required value={customerId} onChange={e => setCustomerId(e.target.value)}><option value="">Müşteri seçin</option>{customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label>Araç<select name="vehicleId" required><option value="">Araç seçin</option>{filteredVehicles.map(v => <option value={v.id} key={v.id}>{v.plate} · {v.make} {v.model}</option>)}</select></label><label>Tarih ve saat<input name="startsAt" type="datetime-local" required /></label><label>Servis nedeni<input name="reason" required placeholder="Periyodik bakım" /></label><div className="modal-actions"><button type="button" className="button button-light" onClick={close}>Vazgeç</button><button className="button button-primary">Randevuyu kaydet</button></div></form></Modal> }
function PortalAppointmentModal({ vehicles, shops, close, act, onSaved }: { vehicles: any[]; shops: any[]; close: () => void; act: Act; onSaved: () => void }) {
  return <Modal title="Servisten randevu iste" close={close}><form className="modal-form" onSubmit={async e => { e.preventDefault(); const f = new FormData(e.currentTarget); const payload = { vehicleId: f.get('vehicleId'), shopSlug: f.get('shopSlug'), startsAt: new Date(String(f.get('startsAt'))).toISOString(), reason: f.get('reason') }; if (await act(() => api('/portal/appointments', json(payload)), 'Randevu isteğiniz servise iletildi.')) { close(); onSaved() } }}><label>Araç<select name="vehicleId" required><option value="">Araç seçin</option>{vehicles.map(v => <option key={v.id} value={v.id}>{v.plate} · {v.make} {v.model}</option>)}</select></label><label>Servis<select name="shopSlug" required><option value="">Servis seçin</option>{shops.map(s => <option key={s.id} value={s.slug}>{s.name}{s.district ? ` · ${s.district}` : ''}{s.city ? ` / ${s.city}` : ''}</option>)}</select></label><label>Tercih ettiğiniz tarih ve saat<input name="startsAt" type="datetime-local" required /></label><label>İşlem nedeni<input name="reason" required placeholder="Periyodik bakım, arıza kontrolü…" /></label><div className="inline-note"><span>i</span> İstek, ilgili serviste müşteri kartınız ve araç eşleşmeniz doğrulandığında kabul edilir.</div><div className="modal-actions"><button type="button" className="button button-light" onClick={close}>Vazgeç</button><button className="button button-primary">Randevu isteğini gönder</button></div></form></Modal>
}
function CashModal({ close, onSubmit }: { close: () => void; onSubmit: (payload: any) => void }) { return <Modal title="Kasa kaydı ekle" close={close}><form className="modal-form" onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); onSubmit({ type: f.get('type'), category: f.get('category'), description: f.get('description'), amount: Number(f.get('amount')), entryDate: f.get('entryDate') || new Date().toISOString().slice(0, 10) }) }}><label>Kayıt türü<select name="type"><option value="Income">Gelir / tahsilat</option><option value="Expense">Gider</option></select></label><label>Kategori<input name="category" required placeholder="İşçilik tahsilatı / kira" /></label><label>Açıklama<input name="description" placeholder="İsteğe bağlı detay" /></label><label>Tutar (₺)<input name="amount" required type="number" min="0.01" step="0.01" /></label><label>Tarih<input name="entryDate" type="date" defaultValue={new Date().toISOString().slice(0, 10)} /></label><div className="modal-actions"><button type="button" className="button button-light" onClick={close}>Vazgeç</button><button className="button button-primary">Kaydı ekle</button></div></form></Modal> }

function WorkOrderServiceLog({ order, canDiagnose }: { order: any; canDiagnose: boolean }) {
  const [diagnoses, setDiagnoses] = useState<any[]>(order.diagnoses || [])
  const [activities, setActivities] = useState<any[]>(order.activities || [])
  const [diagError, setDiagError] = useState('')
  const [activityError, setActivityError] = useState('')
  const [diagBusy, setDiagBusy] = useState(false)
  const [activityBusy, setActivityBusy] = useState(false)
  const [outcome, setOutcome] = useState('Found')
  const refresh = async () => {
    const detail = await api<any>(`/work-orders/${order.id}`)
    setDiagnoses(detail.diagnoses || [])
    setActivities(detail.activities || [])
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
    setActivityBusy(true); setActivityError('')
    try {
      await api(`/work-orders/${order.id}/activities`, json({ type: data.get('activityType'), summary: data.get('activitySummary'), note: data.get('activityNote'), shareWithOwner: data.get('shareActivity') === 'on', dueAtMileage: data.get('dueAtMileage') ? Number(data.get('dueAtMileage')) : null, dueAt: data.get('dueAt') ? new Date(String(data.get('dueAt'))).toISOString() : null }))
      await refresh(); form.reset()
    } catch (error) { setActivityError(error instanceof Error ? error.message : 'Servis günlüğü kaydedilemedi.') }
    finally { setActivityBusy(false) }
  }
  const activityLabels: Record<string, string> = { WorkPerformed: 'Yapılan işlem', PartReplaced: 'Değişen parça', Finding: 'Tespit', Note: 'Not', FollowUp: 'Sonraki bakım' }
  return <section className="workorder-service-log">
    {order.status === 'Diagnosis' && <section className="service-log-block"><div className="panel-head"><div><h3>Arıza tespiti</h3><p>Araç bölümü, belirti ve sonucu kaydedin. “Bulunamadı” için açıklama zorunludur.</p></div></div>{canDiagnose ? <form className="service-log-form" onSubmit={e => void saveDiagnosis(e)}><div className="form-grid"><label>Araç bölümü<select name="vehicleArea" required><option>Motor</option><option>Şanzıman / aktarma</option><option>Fren</option><option>Elektrik / elektronik</option><option>Soğutma</option><option>Süspansiyon / direksiyon</option><option>Lastik / ön düzen</option><option>Yakıt / egzoz</option><option>Kaporta / gövde</option><option>Diğer</option></select></label><label>Belirti / sorun<select name="issueType" required><option>Ses</option><option>Titreşim</option><option>Yağ veya sıvı kaçağı</option><option>Uyarı lambası</option><option>Aşırı ısınma</option><option>Marş almıyor</option><option>Performans kaybı</option><option>Aşınma / hasar</option><option>Belirsiz</option></select></label><label>Sonuç<select value={outcome} onChange={e => setOutcome(e.target.value)}><option value="Found">Arıza bulundu</option><option value="NotFound">Arıza bulunamadı</option></select></label><label className="span-two">{outcome === 'NotFound' ? 'Bulunamadı açıklaması (zorunlu)' : 'Tanı notu (isteğe bağlı)'}<textarea name="diagnosisNote" rows={2} required={outcome === 'NotFound'} placeholder={outcome === 'NotFound' ? 'Kontrol edilenler ve neden bulunamadığı' : 'Tespit edilen arıza veya öneri'} /></label><label className="checkbox-row"><input type="checkbox" name="shareDiagnosis" /> Araç sahibiyle paylaş</label></div>{diagError && <div className="form-error" role="alert">{diagError}</div>}<div className="modal-actions"><button className="button button-primary" disabled={diagBusy}>{diagBusy ? 'Kaydediliyor…' : 'Arıza tespitini kaydet'}</button></div></form> : <div className="inline-note">Arıza tespitini yalnızca teknisyen, yönetici veya işletme sahibi kaydedebilir.</div>}</section>}
    {diagnoses.length > 0 && <section className="service-log-block"><div className="panel-head"><div><h3>Arıza tespitleri</h3></div></div><div className="service-log-list">{diagnoses.map(item => <article key={item.id}><b>{item.vehicleArea} · {item.issueType}</b><span>{item.outcome === 'Found' ? 'Arıza bulundu' : 'Arıza bulunamadı'}</span><small>{date(item.createdAt)}{item.actorName ? ` · ${item.actorName}` : ''}{item.actorJobTitle ? ` · ${jobTitleLabels[item.actorJobTitle] || item.actorJobTitle}` : ''}</small>{item.note && <p>{item.note}</p>}</article>)}</div></section>}
    {activities.length > 0 && <section className="service-log-block"><div className="panel-head"><div><h3>Servis günlüğü</h3><p>Yapılan işlemler, değişen parçalar ve takip notları</p></div></div><div className="service-log-list">{activities.map(item => <article key={item.id}><b>{activityLabels[item.type] || item.type}: {item.summary}</b><small>{date(item.createdAt)}{item.actorName ? ` · ${item.actorName}` : ''}{item.actorJobTitle ? ` · ${jobTitleLabels[item.actorJobTitle] || item.actorJobTitle}` : ''}{item.shareWithOwner ? ' · Araç sahibiyle paylaşılıyor' : ''}</small>{item.note && <p>{item.note}</p>}{item.type === 'FollowUp' && <p>Takip: {item.dueAtMileage ? `${item.dueAtMileage.toLocaleString('tr-TR')} km` : ''}{item.dueAt ? `${item.dueAtMileage ? ' · ' : ''}${date(item.dueAt)}` : ''}</p>}</article>)}</div></section>}
    {(order.status === 'InProgress' || order.status === 'QualityCheck') && <section className="service-log-block"><div className="panel-head"><div><h3>Günlüğe işlem ekle</h3><p>Paylaşım seçilmedikçe kayıt servis içinde kalır.</p></div></div><form className="service-log-form" onSubmit={e => void saveActivity(e)}><div className="form-grid"><label>İşlem türü<select name="activityType"><option value="WorkPerformed">Yapılan işlem</option><option value="PartReplaced">Değişen parça</option><option value="Finding">Tespit</option><option value="Note">Not</option><option value="FollowUp">Sonraki bakım</option></select></label><label className="span-two">Özet<input name="activitySummary" required placeholder="Örn. Ön fren balataları değiştirildi" /></label><label className="span-two">Not<textarea name="activityNote" rows={2} placeholder="Ölçüm, kalan ömür veya dikkat edilmesi gerekenler" /></label><label>Sonraki bakım km<input name="dueAtMileage" type="number" min="0" step="1" placeholder="İsteğe bağlı" /></label><label>Sonraki bakım tarihi<input name="dueAt" type="date" /></label><label className="checkbox-row"><input type="checkbox" name="shareActivity" /> Araç sahibiyle paylaş</label></div>{activityError && <div className="form-error" role="alert">{activityError}</div>}<div className="modal-actions"><button className="button button-primary" disabled={activityBusy}>{activityBusy ? 'Kaydediliyor…' : 'Günlüğe ekle'}</button></div></form></section>}
  </section>
}

function OrderDetailModal({ order, close, changeStatus, act, session }: { order: any; close: () => void; changeStatus: (status: string) => void; act: Act; session: Session }) {
  const next: Record<string, string[]> = { Received: ['Diagnosis', 'Cancelled'], Diagnosis: ['AwaitingApproval', 'Approved', 'InProgress'], AwaitingApproval: ['Approved', 'Cancelled'], Approved: ['InProgress', 'Cancelled'], InProgress: ['QualityCheck'], QualityCheck: ['InProgress', 'Completed'], Completed: ['Delivered'] }
  const total = order.lines.reduce((s: number, l: any) => s + l.quantity * l.unitPrice, 0)
  const upload = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const form = e.currentTarget; const data = new FormData(form); const file = data.get('file') as File
    if (!file?.size) return
    await act(async () => {
      const query = new URLSearchParams({ fileName: file.name, category: String(data.get('category')), sharedWithOwner: String(data.get('sharedWithOwner') === 'on') })
      const response = await fetch(`${API}/work-orders/${order.id}/documents?${query}`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': file.type }, body: file })
      if (!response.ok) { let reason = 'Dosya yüklenemedi.'; try { reason = (await response.json()).message || reason } catch { /* ignored */ } throw new Error(reason) }
      setDocuments(await api(`/work-orders/${order.id}/documents`)); form.reset()
    }, 'Belge güvenli depoya yüklendi.')
  }
  const [documents, setDocuments] = useState<any[]>(order.documents || [])
  const [portalInvite, setPortalInvite] = useState<any>(null)
  const [qualityChecks, setQualityChecks] = useState<any[]>([])
  const [qualityError, setQualityError] = useState('')
  const [qualitySaved, setQualitySaved] = useState(false)
  const [qualityBusy, setQualityBusy] = useState(false)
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
  const publishHistory = async () => {
    if (published) return
    const saved = await act(() => api(`/work-orders/${order.id}/publish-history`, json({ summary: order.lines.map((x: any) => x.description).join(', '), documentsShared: documents.some(d => d.sharedWithOwner) })), 'Servis ziyareti araç geçmişine eklendi.')
    if (saved) setPublished(true)
  }
  return <Modal title={order.number} close={close} wide><div className="order-detail"><div className="order-detail-top"><div><span className="subtle-label">MÜŞTERİ / ARAÇ</span><h2>{order.customer.name}</h2><p>{order.vehicle.plate} · {order.vehicle.make} {order.vehicle.model} · {order.mileage ? `${order.mileage.toLocaleString('tr-TR')} km` : 'km girilmedi'}{order.assignedUserName ? ` · Usta: ${order.assignedUserName}` : ''}</p></div><StatusBadge value={order.status} stockWaiting={Boolean(order.stockShortages?.length)} /></div>{order.stockShortages?.length > 0 && <div className="stock-shortages"><b>Stok bekliyor</b><span>İşlem başlamadan önce aşağıdaki parçalar tamamlanmalı:</span>{order.stockShortages.map((item: any) => <small key={item.partId || item.partName}>{item.partName}: gerekli {item.requiredQuantity}, mevcut {item.availableQuantity}, eksik {item.missingQuantity}</small>)}</div>}<WorkOrderServiceLog order={order} canDiagnose={['Owner', 'Manager', 'Technician'].includes(session.membershipRole || '')} /><div className="detail-columns"><div><span className="subtle-label">MÜŞTERİ ŞİKÂYETİ</span><p>{order.customerComplaint || 'Belirtilmedi'}</p></div><div><span className="subtle-label">HASAR / KABUL</span><p>{order.damageNotes || 'Belirtilmedi'}</p></div></div><div className="subtle-label detail-label">İŞ KALEMLERİ</div><div className="line-list">{order.lines.map((l: any) => <div className="line-row" key={l.id}><span className="line-type">{l.type === 'Labor' ? 'İşçilik' : 'Parça'}</span><b>{l.description}</b><span>{l.quantity} × {money(l.unitPrice)}</span><strong>{money(l.quantity * l.unitPrice)}</strong></div>)}</div><div className="detail-total"><span>Genel toplam</span><b>{money(total)}</b></div>{order.internalNotes && <div className="internal-note"><b>🔒 Servis içi not</b><p>{order.internalNotes}</p></div>}{order.status === 'QualityCheck' && <section className="quality-panel"><div className="quality-heading"><div><span className="subtle-label">TESLİM ÖNCESİ KONTROL</span><h3>Kalite kontrol listesi</h3><p>Her maddeyi işaretleyin. “Dikkat” seçimine açıklama ekleyin.</p></div><ClipboardCheck size={23} /></div>{qualityChecks.length ? qualityChecks.map(item => <div className="quality-row" key={item.code}><div><b>{item.label}</b>{item.checkedAt && <><small>Son kontrol: {date(item.checkedAt)}</small>{item.checkedByName && <small>Kontrol eden: {item.checkedByName}{item.checkedByJobTitle ? ' · ' + (jobTitleLabels[item.checkedByJobTitle] || item.checkedByJobTitle) : ''}</small>}</>}</div><select aria-label={`${item.label} sonucu`} value={item.result} onChange={e => { setQualityChecks(old => old.map(x => x.code === item.code ? { ...x, result: e.target.value, checkedAt: null } : x)); setQualitySaved(false) }}><option value="Pending">Seçin</option><option value="Pass">Geçti</option><option value="Attention">Dikkat</option><option value="NotApplicable">Uygulanamaz</option></select><label className="quality-share"><input type="checkbox" checked={Boolean(item.shareWithOwner)} onChange={e => { setQualityChecks(old => old.map(x => x.code === item.code ? { ...x, shareWithOwner: e.target.checked, checkedAt: null } : x)); setQualitySaved(false) }} /> Araç sahibi görsün</label>{item.result === 'Attention' && <input value={item.note || ''} onChange={e => { setQualityChecks(old => old.map(x => x.code === item.code ? { ...x, note: e.target.value, checkedAt: null } : x)); setQualitySaved(false) }} placeholder="Kontrol notu zorunlu" />}</div>) : <div className="empty">Kontrol maddeleri yükleniyor…</div>}{qualityError && <div className="form-error">{qualityError}</div>}<div className="quality-footer"><span>{qualitySaved ? 'Kontrol listesi kaydedildi.' : 'Değişiklikleri kaydedin; ardından iş tamamlanabilir.'}</span><button className="button button-primary" type="button" disabled={!qualityChecks.length || qualityBusy || qualityChecks.some(x => x.result === 'Pending' || (x.result === 'Attention' && !x.note?.trim()))} onClick={() => void saveQuality()}>{qualityBusy ? 'Kaydediliyor…' : qualitySaved ? 'Kontrolü güncelle' : 'Kontrolü kaydet'}</button></div></section>}<div className="docs-block"><div className="docs-heading"><span className="subtle-label">ARAÇ FOTOĞRAFLARI & BELGELER</span><span>{documents.length} dosya · en fazla 10 MB</span></div>{documents.map((d: any) => <div className="doc-row" key={d.id}><span className="doc-icon">{d.contentType.startsWith('image/') ? '▧' : '▤'}</span><b>{d.fileName}</b><small>{d.category} · {(d.sizeBytes / 1024).toFixed(0)} KB</small>{d.sharedWithOwner && <span className="shared-tag">Araç sahibiyle paylaşılıyor</span>}<a href={`/api/v1/work-orders/${order.id}/documents/${d.id}`} target="_blank">Aç ↗</a></div>)}<form className="upload-row" onSubmit={e => void upload(e)}><input name="file" type="file" required accept="application/pdf,image/jpeg,image/png,image/webp" /><select name="category"><option value="VehiclePhoto">Araç fotoğrafı</option><option value="Estimate">Teklif</option><option value="Report">Servis raporu</option><option value="Other">Diğer</option></select><label className="share-toggle"><input type="checkbox" name="sharedWithOwner" /> Araç sahibi görsün</label><button className="button button-light">Yükle</button></form></div><div className="history-list"><span className="subtle-label">DURUM GEÇMİŞİ</span>{order.history.map((h: any, i: number) => <div key={i}><i /> <b>{statusLabels[h.to] || h.to}</b><small>{date(h.createdAt)}</small>{h.actorName && <small>{h.actorName}{h.actorJobTitle ? ' · ' + (jobTitleLabels[h.actorJobTitle] || h.actorJobTitle) : ''}</small>}{h.note && <small>{h.note}</small>}</div>)}</div><div className="modal-actions detail-actions"><button className="button button-light" onClick={close}>Kapat</button>{['Completed', 'Delivered'].includes(order.status) && <button className="button button-light" disabled={published} onClick={() => void publishHistory()}>{published ? 'Araç geçmişine eklendi ✓' : 'Araç geçmişine ekle'}</button>}{next[order.status]?.map(s => <button className="button button-primary" key={s} disabled={(s === 'Completed' && !qualitySaved) || (s === 'InProgress' && Boolean(order.stockShortages?.length))} title={s === 'InProgress' && order.stockShortages?.length ? 'Parçalar tamamlanmadan iş başlatılamaz.' : undefined} onClick={() => void changeStatus(s)}>{s === 'InProgress' && order.stockShortages?.length ? 'Stok bekliyor' : statusLabels[s]} →</button>)}</div></div></Modal>
}

function SharedHistoryDetails({ entry }: { entry: any }) {
  const typeLabels: Record<string, string> = { WorkPerformed: 'Yapılan işlem', PartReplaced: 'Değişen parça', Finding: 'Tespit', Note: 'Servis notu', FollowUp: 'Sonraki bakım' }
  const resultLabels: Record<string, string> = { Pass: 'Geçti', Attention: 'Dikkat', NotApplicable: 'Uygulanmadı' }
  const hasDetails = entry.workItems?.length || entry.activities?.length || entry.diagnoses?.length || entry.qualityChecks?.length || entry.timeline?.length
  if (!hasDetails) return null
  return <details className="shared-history-details"><summary>Servis ayrıntıları</summary>
    {entry.workItems?.length > 0 && <section><b>İş emri kalemleri</b>{entry.workItems.map((item: any) => <div className="shared-history-item" key={item.id}><span>{item.type === 'Part' ? 'Parça' : 'İşçilik'}: {item.description} · {item.quantity} birim</span></div>)}</section>}
    {entry.activities?.length > 0 && <section><b>Yapılanlar ve takip notları</b>{entry.activities.map((item: any) => <div className="shared-history-item" key={item.id}><span>{typeLabels[item.type] || item.type}: {item.summary}</span><small>{date(item.createdAt)}{item.actorName ? ` · ${item.actorName}` : ''}{item.actorJobTitle ? ` · ${jobTitleLabels[item.actorJobTitle] || item.actorJobTitle}` : ''}</small>{item.note && <p>{item.note}</p>}{item.type === 'FollowUp' && <small>Önerilen takip: {item.dueAtMileage ? `${item.dueAtMileage.toLocaleString('tr-TR')} km` : ''}{item.dueAt ? `${item.dueAtMileage ? ' · ' : ''}${date(item.dueAt)}` : ''}</small>}</div>)}</section>}
    {entry.diagnoses?.length > 0 && <section><b>Arıza tespitleri</b>{entry.diagnoses.map((item: any) => <div className="shared-history-item" key={item.id}><span>{item.vehicleArea} · {item.issueType} — {item.outcome === 'Found' ? 'Arıza bulundu' : 'Arıza bulunamadı'}</span><small>{date(item.createdAt)}{item.actorName ? ` · ${item.actorName}` : ''}{item.actorJobTitle ? ` · ${jobTitleLabels[item.actorJobTitle] || item.actorJobTitle}` : ''}</small>{item.note && <p>{item.note}</p>}</div>)}</section>}
    {entry.qualityChecks?.length > 0 && <section><b>Kontrol sonuçları</b>{entry.qualityChecks.map((item: any) => <div className="shared-history-item" key={item.code}><span>{item.label}: {resultLabels[item.result] || item.result}</span>{item.checkedAt && <small>{date(item.checkedAt)}{item.actorName ? ` · ${item.actorName}` : ''}</small>}{item.note && <p>{item.note}</p>}</div>)}</section>}
    {entry.timeline?.length > 0 && <section><b>İş emri zaman çizelgesi</b>{entry.timeline.map((item: any, index: number) => <div className="shared-history-item" key={`${item.to}-${index}`}><span>{statusLabels[item.to] || item.to}</span><small>{date(item.createdAt)}{item.actorName ? ` · ${item.actorName}` : ''}</small></div>)}</section>}
  </details>
}

function PortalPage({ view, refreshKey, act }: { view: string; refreshKey: number; act: Act }) {
  const [vehicles, setVehicles] = useState<any[]>([]); const [history, setHistory] = useState<any[]>([]); const [grants, setGrants] = useState<any[]>([]); const [shops, setShops] = useState<any[]>([]); const [workOrders, setWorkOrders] = useState<any[]>([]); const [appointments, setAppointments] = useState<any[]>([]); const [modal, setModal] = useState('')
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
    <div className="panel table-panel"><div className="panel-head"><div><h2>Paylaşım izinlerim <span className="count-pill">{grants.filter(grantActive).length}</span></h2><p>Aktif ve geçmiş izinler</p></div></div>{grants.length ? <div className="table-scroll"><table><thead><tr><th>SERVİS</th><th>ARAÇ</th><th>VERİLEN TARİH</th><th>BİTİŞ</th><th>DURUM</th><th></th></tr></thead><tbody>{grants.map(g => { const active = grantActive(g); return <tr key={g.id}><td><div className="person-cell"><div className="shop-avatar">⌂</div><b>{g.shop}</b></div></td><td className="mono">{g.plate}</td><td>{date(g.grantedAt)}</td><td>{g.expiresAt ? date(g.expiresAt) : 'Siz iptal edene kadar'}</td><td><span className={`stock-state ${active ? 'stock-ok' : 'stock-low'}`}><i />{g.revokedAt ? 'Geri alındı' : active ? 'Aktif' : 'Süresi doldu'}</span></td><td>{!g.revokedAt && <button className="button button-danger-small" onClick={async () => { if (await act(() => api(`/portal/history-grants/${g.id}`, { method: 'DELETE' }), 'Erişim izni geri alındı.')) await load() }}>Geri al</button>}</td></tr> })}</tbody></table></div> : <Empty title="Henüz bir servisle paylaşım yok" body="Bir servise izin verdiğinizde araç geçmişinizi burada yönetebilirsiniz." />}</div>
    {modal === 'grant' && <Modal title="Servise geçmiş izni ver" close={() => setModal('')}><form className="modal-form" onSubmit={async e => { e.preventDefault(); const f = new FormData(e.currentTarget); const expiryDays = Number(f.get('expiry')); if (await act(() => api('/portal/history-grants', json({ vehicleId: f.get('vehicleId'), shopSlug: f.get('shopSlug'), expiresAt: expiryDays ? new Date(Date.now() + expiryDays * 86400000).toISOString() : null, includeDocuments: f.get('includeDocuments') === 'on' })), 'Araç geçmişi için erişim izni verildi.')) { setModal(''); await load() } }}><label>Araç<select name="vehicleId" required><option value="">Araç seçin</option>{vehicles.map(v => <option key={v.id} value={v.id}>{v.plate} · {v.make} {v.model}</option>)}</select></label><label>Servis<select name="shopSlug" required><option value="">Servis seçin</option>{shops.map(s => <option key={s.id} value={s.slug}>{s.name}{s.district ? ` · ${s.district}` : ''}{s.city ? ` / ${s.city}` : ''}</option>)}</select></label><label>İzin süresi<select name="expiry"><option value="">Siz iptal edene kadar</option><option value="1">1 gün</option><option value="7">7 gün</option><option value="30">30 gün</option><option value="90">90 gün</option></select></label><label className="checkbox-row"><input name="includeDocuments" type="checkbox" /> Paylaşıma açılan belgeleri de göster</label><div className="modal-actions"><button type="button" className="button button-light" onClick={() => setModal('')}>Vazgeç</button><button className="button button-primary">İzni kaydet</button></div></form></Modal>}
  </>
  if (view === 'portal-history') return <>
    <PageHeading eyebrow="ARAÇ GEÇMİŞİ" title="Servis geçmişi" description="Araçlarınızın paylaşılmış servis ve bakım kayıtları." />
    <LoadAlert message={loadError} busy={loadingData} retry={() => void load()} />
    <div className="privacy-banner"><div className="privacy-icon">↺</div><div><b>Kalıcı araç kimliği, plaka değişse de korunur</b><p>Servis kayıtları yalnızca servis tarafından araç geçmişine eklendiğinde görünür. Her kayıt işletme adı ve kilometre bilgisiyle listelenir.</p></div></div>
    <div className="history-cards">{vehicles.map(v => { const entries = history.filter(h => h.vehicleId === v.id); return <div className="panel vehicle-history-card" key={v.id}><div className="vehicle-card-head"><div className="vehicle-icon">{v.make?.slice(0, 1) || 'A'}</div><div><span className="subtle-label">{v.make || 'ARAÇ'} {v.model || ''}</span><h2>{v.plate}</h2><small>{v.modelYear || 'Model yılı yok'} · {v.vin ? `VIN ${v.vin}` : 'VIN kayıtlı değil'}</small></div><span className="history-count">{entries.length} kayıt</span></div>{entries.length > 0 && <div className="history-summary"><span>Toplam servis <b>{entries.length}</b></span><span>Son ziyaret <b>{date(entries[0].servicedAt)}</b></span><span>Son kilometre <b>{entries[0].mileage ? entries[0].mileage.toLocaleString('tr-TR') + ' km' : '—'}</b></span></div>}{entries.length ? <div className="timeline">{entries.map(h => <div className="timeline-entry" key={h.id}><div className="timeline-point" /><div><div className="timeline-meta"><b>{h.shop}</b><span>{date(h.servicedAt)}</span></div><p>{h.summary}</p><small>{h.mileage ? `${h.mileage.toLocaleString('tr-TR')} km` : 'Kilometre belirtilmedi'}{h.documentsShared ? ' · Belge paylaşıldı' : ''}</small><SharedHistoryDetails entry={h} />{h.documents?.map((d: any) => <a className="portal-doc-link" key={d.id} href={d.url} target="_blank">▤ {d.fileName} · Aç</a>)}</div></div>)}</div> : <div className="vehicle-empty"><span>◷</span><div><b>Paylaşılan servis kaydı yok</b><small>Servisiniz kayıt paylaştığında burada görüntülenecek.</small></div></div>}</div> })}</div>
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
    <div className="panel table-panel vehicle-list-panel"><div className="panel-head"><div><h2>Randevularım <span className="count-pill">{appointments.length}</span></h2><p>Servislerden istediğiniz araç kabulleri</p></div></div>{appointments.length ? <div className="table-scroll"><table><thead><tr><th>SERVİS</th><th>ARAÇ</th><th>TARİH & SAAT</th><th>İŞLEM</th><th>DURUM</th></tr></thead><tbody>{appointments.map(a => <tr key={a.id}><td><b>{a.shop}</b></td><td className="mono">{a.plate}</td><td>{date(a.startsAt)}</td><td>{a.reason}</td><td><span className={`stock-state ${a.status === 'Scheduled' ? 'stock-ok' : 'stock-low'}`}><i />{a.status === 'Scheduled' ? 'Planlandı' : a.status}</span></td></tr>)}</tbody></table></div> : <Empty title="Henüz randevu yok" body="Bir servise randevu isteyin; durumunu burada takip edebilirsiniz." />}</div>
    <div className="panel table-panel vehicle-list-panel"><div className="panel-head"><div><h2>Kayıtlı araçlar</h2><p>Araç sahibi hesabınıza bağlı araçlar</p></div></div>{vehicles.length ? <div className="table-scroll"><table><thead><tr><th>ARAÇ</th><th>PLAKA</th><th>ŞASİ NO</th><th>HESABA EKLENME</th></tr></thead><tbody>{vehicles.map(v => <tr key={v.id}><td><b>{v.make} {v.model} {v.modelYear}</b></td><td className="mono">{v.plate}</td><td>{v.vin || '—'}</td><td>{date(v.validFrom)}</td></tr>)}</tbody></table></div> : <Empty title="Hesabınıza bağlı araç yok" body="Servisinizden size bir portal daveti göndermesini isteyin." />}</div>
    {modal === 'portal-appointment' && <PortalAppointmentModal vehicles={vehicles} shops={shops} close={() => setModal('')} act={act} onSaved={() => void load()} />}
  </>
}

function PortalOrderCard({ order, act, reload, delivered = false }: { order: any; act: Act; reload: () => Promise<void> | void; delivered?: boolean }) {
  const decide = async (approved: boolean) => {
    if (await act(() => api(`/portal/work-orders/${order.id}/approval`, json({ approved })), approved ? 'İş emri onaylandı.' : 'Teklif reddedildi.')) await reload()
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
    {!delivered && order.status === 'AwaitingApproval' && <div className="approval-actions"><button className="button button-light" onClick={() => void decide(false)}>Reddet</button><button className="button button-primary" onClick={() => void decide(true)}>İşi onayla ✓</button></div>}
  </div>
}
