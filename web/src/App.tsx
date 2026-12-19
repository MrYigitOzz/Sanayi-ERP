import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import type { IScannerControls } from '@zxing/browser'
import { Bell, CalendarDays, CarFront, ChartColumn, Check, ClipboardCheck, ClipboardList, CreditCard, Download, Gauge, LogOut, Menu, Moon, Package, Plus, RotateCcw, ScanLine, Search, Settings, Sun, Upload, UserRound, Users, Wallet, Wrench, X } from 'lucide-react'
import MaintenancePanel from './features/MaintenancePanel'
import { printDeliveryReceipt } from './features/deliveryReceipt'
import { printCashDayReport } from './features/cashDayReport'
import GlobalSearch from './features/GlobalSearch'
import { printIntakeReceipt, printPaymentReceipt, printQuote } from './features/serviceDocuments'
import { PaymentRequiredPage } from './features/paymentRequired'
import { API, api, csrfHeaders, downloadJsonFile, json, setActiveBranch } from './lib/api'
import { cycleUnit, date, dateOnly, grantActive, greetingForNow, inDaysInput, isPackageUnit, localDateInput, money, partDisplayName, partMeta, partOptionLabel, planAllows, qty } from './lib/format'
import { activityTypeLabels, appointmentWeekdays, changeFieldLabels, diagnosisOutcomeLabels, documentCategoryLabels, jobTitleLabels, planFeatureLabels, roleLabels, statusLabels, workOrderFlow, workOrderNext, workOrderStepHints } from './lib/labels'
import { FeedbackContext, type Act, type ConfirmRequest } from './lib/feedback'
import type { NavItem, Session } from './lib/types'
import { inviteKindFromUrl } from './lib/auth'
import { AuthScreen } from './components/AuthScreen'
import { SettingsPage } from './components/SettingsPage'
import { DataImportPage } from './features/DataImportPage'
import { ConfirmModal, CopyButton, DetailSection, Empty, FieldLabel, LoadAlert, Modal, PageHeading, StatCard, StatusBadge, StepperInput } from './components/ui'
import { navForSession } from './lib/navigation'
import { InviteSessionGate } from './components/forms'
import { ConnectionScreen, NotificationPanel, StartupScreen } from './components/Shell'
import { ShopPage } from './features/shop'
import { PlatformPage } from './features/platform'
import { PortalPage } from './features/portal'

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
  const [paymentDismissed, setPaymentDismissed] = useState(false)
  const [activeBranch, setActiveBranchState] = useState(() => { try { return localStorage.getItem('servis360-branch') || '' } catch { return '' } })
  const [announcements, setAnnouncements] = useState<any[]>([])
  const [dismissedAnnouncements, setDismissedAnnouncements] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem('servis360-dismissed-announcements') || '[]') } catch { return [] }
  })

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
  useEffect(() => {
    if (session?.role !== 'Shop') { setAnnouncements([]); return }
    let alive = true
    const fetchAnnouncements = () => { void api<any[]>('/announcements').then(rows => { if (alive) setAnnouncements(rows) }).catch(() => undefined) }
    fetchAnnouncements()
    // The shared SSE connection refreshes this list on changes; the slow poll
    // only covers reconnects and missed events.
    const timer = window.setInterval(fetchAnnouncements, 60000)
    return () => { alive = false; window.clearInterval(timer) }
  }, [session, refreshKey])
  const refresh = useCallback(() => setRefreshKey(x => x + 1), [])
  // One SSE connection per session: any relevant change refreshes the current page
  // (announcements, support, work orders, appointments, branches).
  useEffect(() => {
    if (!session || typeof EventSource === 'undefined') return
    const source = new EventSource(`${API}/events/stream`, { withCredentials: true })
    const onChange = () => {
      refresh()
      // Plan/payment changes arrive as events; keep the session (and the payment gate) fresh.
      void api<Session>('/me').then(me => setSession(me)).catch(() => undefined)
    }
    source.addEventListener('change', onChange)
    return () => { source.removeEventListener('change', onChange); source.close() }
  }, [session, refresh])
  const changeBranch = (value: string) => {
    setActiveBranchState(value)
    try { localStorage.setItem('servis360-branch', value) } catch { /* storage may be unavailable */ }
    setActiveBranch(value || null)
    setRefreshKey(key => key + 1)
  }
  // Keep the selected branch valid for this account; non-privileged users always
  // work in a single branch, privileged roles may view all branches.
  useEffect(() => {
    if (!session || session.role !== 'Shop') { setActiveBranch(null); return }
    const branches = session.branches || []
    if (!branches.length) { setActiveBranch(null); return }
    const privileged = ['Owner', 'Manager', 'Accountant'].includes(session.membershipRole || '')
    let value = activeBranch
    if (value && !branches.some(branch => branch.id === value)) value = privileged ? '' : (session.defaultBranchId || branches[0].id)
    if (!value && !privileged) value = session.defaultBranchId || branches[0].id
    if (value !== activeBranch) { setActiveBranchState(value); try { localStorage.setItem('servis360-branch', value) } catch { /* ignore */ } }
    setActiveBranch(value || null)
  }, [session, activeBranch])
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
  const dismissAnnouncement = (id: string) => setDismissedAnnouncements(current => {
    const next = [...current, id].slice(-50)
    localStorage.setItem('servis360-dismissed-announcements', JSON.stringify(next))
    return next
  })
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
        {item.group && (i === 0 || nav[i - 1].group !== item.group) && <div className={`nav-group ${i ? 'nav-group-spaced' : ''}`}>{item.group}</div>}
        <button className={`nav-item ${safeView === item.key ? 'active' : ''}`} aria-current={safeView === item.key ? 'page' : undefined} title={item.label} onClick={() => { setView(item.key); window.location.hash = item.key; clearFeedback(); setNavOpen(false) }}><span className="nav-icon">{item.icon}</span>{item.label}{item.key === 'orders' && dashboardSummary?.openOrders > 0 && <span className="nav-count">{dashboardSummary.openOrders}</span>}</button>
      </div>)}</nav>
      <div className="sidebar-bottom">{session.role === 'Shop' ? <button type="button" className="support-card support-card-live" onClick={() => { setView('support'); window.location.hash = 'support' }}><span className="support-icon">?</span><div><b>Yardıma mı ihtiyacınız var?</b><small>Destek talebi oluşturun.</small></div><span className="chevron">›</span></button> : <div className="support-card support-card-soon" aria-disabled="true" title="Yardım merkezi yakında kullanıma açılacak"><span className="coming-soon-ribbon">Yakında</span><span className="support-icon">?</span><div><b>Yardıma mı ihtiyacınız var?</b><small>Yardım merkezi yakında.</small></div><span className="chevron">›</span></div>}<div className="profile-row"><button className="avatar profile-avatar-button" onClick={() => { setView('settings'); setNavOpen(false) }} aria-label="Hesap ayarları">{session.displayName.slice(0, 1).toUpperCase()}</button><button className="profile-copy profile-open" onClick={() => { setView('settings'); setNavOpen(false) }}><b>{session.displayName}</b><small>{session.role === 'Portal' ? 'Araç sahibi' : session.role === 'PlatformOwner' ? 'Platform sahibi' : roleLabels[session.membershipRole || ''] || session.membershipRole || 'Servis kullanıcısı'}</small></button><button className="icon-button" title="Oturumu kapat" onClick={logout}><LogOut size={18} /></button></div></div>
    </aside>
    <main className="main-area">
      <header className="topbar"><div className="topbar-left"><button className="mobile-menu" onClick={() => setNavOpen(true)} aria-label="Menüyü aç"><Menu /></button><div className="breadcrumbs"><span>Servis360</span><i>›</i><strong>{current.label}</strong></div>{session.role === 'Shop' && (session.branches?.length || 0) > 1 && <label className="branch-switcher"><span>Şube</span><select value={activeBranch} onChange={e => changeBranch(e.target.value)}>{['Owner', 'Manager', 'Accountant'].includes(session.membershipRole || '') && <option value="">Tüm şubeler</option>}{(session.branches || []).map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>}</div><div className="top-actions"><span className={`online-pill ${apiOnline ? 'connected' : ''}`}><i /> {apiOnline ? 'Bağlı' : 'Bağlantı yok'}</span><div className="top-popover-wrap"><button className="top-icon" title="Bildirimler" aria-label="Bildirimler" onClick={() => setNotificationsOpen(!notificationsOpen)}><Bell size={19} />{((dashboardSummary?.awaitingApproval || 0) + (dashboardSummary?.lowStock || 0)) > 0 && <i className="notification-dot" />}</button>{notificationsOpen && <NotificationPanel summary={dashboardSummary} close={() => setNotificationsOpen(false)} onNavigate={key => { setView(key); window.location.hash = key; setNotificationsOpen(false) }} />}</div><button className="top-icon theme-toggle" title={theme === 'light' ? 'Koyu tema' : 'Açık tema'} aria-label={theme === 'light' ? 'Koyu temaya geç' : 'Açık temaya geç'} onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>{theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}</button><button className="top-avatar" aria-label="Hesap ayarları" onClick={() => { setView('settings'); window.location.hash = 'settings' }}>{session.displayName.slice(0, 1).toUpperCase()}</button></div></header>
      <section className="page-content">
        {session.maintenanceActive && <div className="maintenance-banner">
          <span className="maintenance-banner-icon" aria-hidden="true">!</span>
          <div><b>Sistem bakımda</b><p>{session.maintenanceMessage || 'Kısa süre içinde tekrar deneyin.'}{session.platformOwner ? ' Platform yöneticisi olarak yazma işlemleri sizin için açık.' : ' Şu anda yalnızca görüntüleme yapılabilir.'}</p></div>
        </div>}
        {announcements.filter(item => !dismissedAnnouncements.includes(item.id)).map(item => <AnnouncementBanner key={item.id} item={item} onDismiss={() => dismissAnnouncement(item.id)} />)}
        {session.supportSession && <div className="support-session-bar" role="status"><span className="support-session-icon">⌘</span><div><b>Destek oturumu açık</b><small>{session.displayName} hesabıyla işlem yapıyorsunuz{session.supportReason ? ` · Gerekçe: ${session.supportReason}` : ''}. Çıkış yaptığınızda önceki hesabınıza döneceksiniz.</small></div><button type="button" className="button button-light button-small" onClick={() => void logout()}>Destek oturumunu kapat</button></div>}
        {session.role === 'Shop' && session.paymentRequired && !paymentDismissed
          ? <PaymentRequiredPage session={session} onContinue={() => setPaymentDismissed(true)} />
          : session.role === 'PlatformOwner' ? (safeView === 'settings'
          ? <SettingsPage isPortal={false} session={session} onProfileSaved={displayName => setSession(old => old ? { ...old, displayName } : old)} />
          : <PlatformPage act={act} session={session} view={safeView} />)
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

function AnnouncementBanner({ item, onDismiss }: { item: any; onDismiss: () => void }) {
  const endsAt = item.endsAt ? new Date(item.endsAt).getTime() : null
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!endsAt) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [endsAt])
  if (endsAt !== null && endsAt <= now) return null
  const seconds = endsAt === null ? null : Math.max(0, Math.round((endsAt - now) / 1000))
  const remaining = seconds === null || seconds >= 3600 ? '' : seconds >= 60 ? `kalan ${Math.ceil(seconds / 60)} dk` : `kalan ${seconds} sn`
  return <div className={`announcement-banner announcement-${String(item.level).toLowerCase()}`}>
    <span className="announcement-icon" aria-hidden="true">{item.level === 'Critical' ? '!' : item.level === 'Warning' ? '▲' : 'i'}</span>
    <div className="announcement-copy"><b>{item.title}{remaining && <em className="announcement-remaining"> · {remaining}</em>}</b><p>{item.body}</p></div>
    <button type="button" className="announcement-close" aria-label="Duyuruyu kapat" onClick={onDismiss}>×</button>
  </div>
}


