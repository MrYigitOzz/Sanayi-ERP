import { useEffect, useState, type FormEvent } from 'react'
import { Check, UserRound } from 'lucide-react'
import { api, json } from '../lib/api'
import { cycleUnit, date, money } from '../lib/format'
import { roleLabels } from '../lib/labels'
import type { Session } from '../lib/types'
import { CopyButton, PageHeading } from './ui'

type AccountProfile = { userId: string; firstName: string; lastName: string; displayName: string; email: string; appRole: string; membershipRole?: string; businessName?: string; businessSlug?: string; businessPhone?: string; businessCity?: string; businessDistrict?: string; businessAddress?: string; businessPostalCode?: string; purchaseApprovalLimit?: number; subscription?: { status: string; monthlyPrice: number; currency: string; trialEndsAt: string; planCode?: string; planName?: string | null; baseMonthlyPrice?: number; billingCycle?: string } | null }

export function SettingsPage({ isPortal, session, onProfileSaved }: { isPortal: boolean; session: Session; onProfileSaved: (displayName: string) => void }) {
  const [profile, setProfile] = useState<AccountProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [pwError, setPwError] = useState('')
  const [pwBusy, setPwBusy] = useState(false)
  const [emailPending, setEmailPending] = useState('')
  const [emailError, setEmailError] = useState('')
  const [emailNotice, setEmailNotice] = useState('')
  const [emailBusy, setEmailBusy] = useState(false)
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [businessName, setBusinessName] = useState('')
  const [phone, setPhone] = useState('')
  const [businessCity, setBusinessCity] = useState('')
  const [businessDistrict, setBusinessDistrict] = useState('')
  const [businessAddress, setBusinessAddress] = useState('')
  const [businessPostalCode, setBusinessPostalCode] = useState('')
  const [purchaseApprovalLimit, setPurchaseApprovalLimit] = useState('')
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
      setPurchaseApprovalLimit(data.purchaseApprovalLimit == null ? '' : String(data.purchaseApprovalLimit))
    }).catch(e => { if (alive) setError(e instanceof Error ? e.message : 'Hesap bilgileri yüklenemedi.') }).finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [])
  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setBusy(true); setError(''); setSaved(false)
    try {
      const result = await api<any>('/account/profile', { method: 'PATCH', body: JSON.stringify({ firstName, lastName, businessName: canEditBusiness ? businessName : null, phone: canEditBusiness ? phone : null, businessCity: canEditBusiness ? businessCity : null, businessDistrict: canEditBusiness ? businessDistrict : null, businessAddress: canEditBusiness ? businessAddress : null, businessPostalCode: canEditBusiness ? businessPostalCode : null, purchaseApprovalLimit: canEditBusiness ? (purchaseApprovalLimit.trim() === '' ? 0 : Number(purchaseApprovalLimit)) : null }) })
      setProfile(old => old ? { ...old, ...result } : old)
      setFirstName(result.firstName); setLastName(result.lastName)
      setBusinessName(result.businessName || ''); setPhone(result.phone || '')
      setBusinessCity(result.businessCity || ''); setBusinessDistrict(result.businessDistrict || '')
      setBusinessAddress(result.businessAddress || ''); setBusinessPostalCode(result.businessPostalCode || '')
      onProfileSaved(result.displayName); setSaved(true)
    } catch (e) { setError(e instanceof Error ? e.message : 'Bilgiler kaydedilemedi.') } finally { setBusy(false) }
  }
  const changePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (pwBusy) return
    const form = new FormData(event.currentTarget)
    const newPassword = String(form.get('newPassword') || '')
    if (newPassword !== String(form.get('confirmPassword') || '')) { setPwError('Yeni parolalar eşleşmiyor.'); return }
    setPwError(''); setPwBusy(true)
    try {
      await api('/auth/password', json({ currentPassword: form.get('currentPassword'), newPassword }))
      window.location.reload()
    } catch (e) { setPwError(e instanceof Error ? e.message : 'Parola güncellenemedi.'); setPwBusy(false) }
  }
  const requestEmailChange = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (emailBusy) return
    const form = new FormData(event.currentTarget)
    setEmailError(''); setEmailNotice(''); setEmailBusy(true)
    try {
      const result = await api<any>('/auth/email-change', json({ newEmail: form.get('newEmail'), password: form.get('password') }))
      setEmailPending(result.pendingEmail)
      setEmailNotice(result.message || 'Onay kodu yeni adrese gönderildi.')
    } catch (e) { setEmailError(e instanceof Error ? e.message : 'Değişiklik başlatılamadı.') }
    finally { setEmailBusy(false) }
  }
  const confirmEmailChange = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (emailBusy) return
    const form = new FormData(event.currentTarget)
    setEmailError(''); setEmailBusy(true)
    try {
      await api('/auth/email-change/verify', json({ code: form.get('code') }))
      window.location.reload()
    } catch (e) { setEmailError(e instanceof Error ? e.message : 'Kod doğrulanamadı.'); setEmailBusy(false) }
  }
  const cancelEmailChange = async () => {
    setEmailBusy(true); setEmailError('')
    try { await api('/auth/email-change/cancel', { method: 'POST' }); setEmailPending(''); setEmailNotice('') }
    catch (e) { setEmailError(e instanceof Error ? e.message : 'İptal edilemedi.') }
    finally { setEmailBusy(false) }
  }
  return <>
    <PageHeading eyebrow="HESAP VE TERCİHLER" title="Hesap ayarları" description="Profilinizi, işletme iletişim ve adres bilgilerini ve abonelik durumunu görüntüleyin." />
    {loading ? <div className="panel settings-loading">Hesap bilgileri yükleniyor…</div> : error && !profile ? <div className="settings-error">{error}</div> : <div className="settings-layout">
      <form className="panel settings-card" onSubmit={save}><div className="panel-head"><div><h2>Profil bilgileri</h2><p>Adınız ve soyadınız iş emirleri ve ekip listelerinde kullanılır.</p></div><div className="settings-avatar">{(firstName || session.displayName).slice(0, 1).toUpperCase() || <UserRound />}</div></div>
        <label>Ad<input value={firstName} onChange={e => setFirstName(e.target.value)} required maxLength={80} /></label>
        <label>Soyad<input value={lastName} onChange={e => setLastName(e.target.value)} required maxLength={80} /></label>
        {!isPortal && session.role !== 'PlatformOwner' && <><div className="settings-section-label">İŞLETME</div><label>İşletme adı<input value={businessName} onChange={e => setBusinessName(e.target.value)} readOnly={!canEditBusiness} maxLength={160} /></label><label>Telefon<input value={phone} onChange={e => setPhone(e.target.value)} readOnly={!canEditBusiness} maxLength={32} placeholder="İşletme telefon numarası" /></label><label>İl<input value={businessCity} onChange={e => setBusinessCity(e.target.value)} readOnly={!canEditBusiness} maxLength={80} placeholder="Örn. İstanbul" /></label><label>İlçe<input value={businessDistrict} onChange={e => setBusinessDistrict(e.target.value)} readOnly={!canEditBusiness} maxLength={80} placeholder="Örn. Esenyurt" /></label><label>Açık adres<input value={businessAddress} onChange={e => setBusinessAddress(e.target.value)} readOnly={!canEditBusiness} maxLength={300} placeholder="Mahalle, sokak, kapı no" /></label><label>Posta kodu <span className="optional">İsteğe bağlı</span><input value={businessPostalCode} onChange={e => setBusinessPostalCode(e.target.value)} readOnly={!canEditBusiness} maxLength={10} placeholder="34510" /></label><label>Satın alma onay limiti (₺)<input value={purchaseApprovalLimit} onChange={e => setPurchaseApprovalLimit(e.target.value)} readOnly={!canEditBusiness} type="number" min="0" step="0.01" placeholder="0 = kural yok" /><small>Bu tutar ve üzerindeki satın alma siparişlerini yalnızca işletme sahibi onaylayabilir.</small></label><label>İşletme kısa adı<input value={profile?.businessSlug || ''} readOnly /></label>{!canEditBusiness && <p className="settings-hint">İşletme bilgilerini yalnızca Owner veya Manager rolü güncelleyebilir.</p>}</>}
        {error && <div className="form-error">{error}</div>}{saved && <div className="settings-saved"><Check size={16} /> Bilgiler kaydedildi.</div>}
        <div className="modal-actions"><button className="button button-primary" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Değişiklikleri kaydet'}</button></div>
      </form>
      <aside className="panel settings-side"><span className="subtle-label">HESAP ERİŞİMİ</span><h2>{isPortal ? 'Araç sahibi hesabı' : session.role === 'PlatformOwner' ? 'Platform sahibi' : roleLabels[profile?.membershipRole || session.membershipRole || ''] || profile?.membershipRole || session.membershipRole}</h2><p>{profile?.email || session.email}</p>{!isPortal && session.role !== 'PlatformOwner' && <><div className="settings-divider" /><span className="subtle-label">ABONELİK</span><h3>{profile?.subscription?.planName || (profile?.subscription?.status === 'Trial' ? 'Deneme sürüyor' : profile?.subscription?.status === 'Active' ? 'Aktif abonelik' : profile?.subscription?.status || 'Abonelik bilgisi yok')}</h3><p>{profile?.subscription ? `${profile.subscription.planName ? `${profile.subscription.planName} · ` : ''}${money(profile.subscription.monthlyPrice)} / ${cycleUnit(profile.subscription.billingCycle)} · ${profile.subscription.billingCycle === 'Yearly' ? 'yıllık yenileme' : 'yenileme her ayın 5’i'}` : 'Paket bilgisi bulunamadı.'}</p>{profile?.subscription?.status === 'Trial' && <small>Deneme bitişi: {date(profile.subscription.trialEndsAt)}</small>}</>}
        <MfaSettingsCard required={session.role === 'PlatformOwner' || ['Owner', 'Manager'].includes(session.membershipRole || '')} />
      </aside>
      {isPortal && <PortalNotificationPreferences />}
      <section className="panel settings-card settings-email-card">
        <div className="panel-head"><div><h2>Giriş e-postası</h2><p>Şu an: {profile?.email || session.email} · Değişiklik yeni adresten onaylanır.</p></div></div>
        {emailPending ? <form onSubmit={e => void confirmEmailChange(e)}>
          <div className="inline-note"><span>i</span>{emailPending} adresine onay kodu gönderildi. Kodu girdiğinizde giriş adresiniz değişir ve yeniden giriş yapmanız istenir.</div>
          <label>Onay kodu<input name="code" required maxLength={11} placeholder="ABCDE-12345" autoComplete="one-time-code" /></label>
          {emailError && <div className="form-error">{emailError}</div>}
          <div className="modal-actions"><button type="button" className="button button-light" disabled={emailBusy} onClick={() => void cancelEmailChange()}>Vazgeç</button><button className="button button-primary" disabled={emailBusy}>{emailBusy ? 'Doğrulanıyor…' : 'Değişikliği onayla'}</button></div>
        </form> : <form onSubmit={e => void requestEmailChange(e)}>
          {emailNotice && <div className="settings-saved"><Check size={16} /> {emailNotice}</div>}
          <label>Yeni e-posta<input name="newEmail" type="email" required placeholder="yeni@ornek.com" autoComplete="email" /></label>
          <label>Mevcut parola<input name="password" type="password" required autoComplete="current-password" /></label>
          {emailError && <div className="form-error">{emailError}</div>}
          <div className="modal-actions"><button className="button button-primary" disabled={emailBusy}>{emailBusy ? 'Gönderiliyor…' : 'Doğrulama kodu gönder'}</button></div>
        </form>}
      </section>
      <section className="panel settings-card settings-password-card">
        <div className="panel-head"><div><h2>Parola değiştir</h2><p>Hesabınızın parolasını güncelleyin. Diğer oturumlar kapatılır ve yeniden giriş yapmanız istenir.</p></div></div>
        <form onSubmit={e => void changePassword(e)}>
          <label>Mevcut parola<input name="currentPassword" type="password" required autoComplete="current-password" /></label>
          <label>Yeni parola<input name="newPassword" type="password" required minLength={12} autoComplete="new-password" placeholder="En az 12 karakter" /></label>
          <label>Yeni parola (tekrar)<input name="confirmPassword" type="password" required minLength={12} autoComplete="new-password" /></label>
          {pwError && <div className="form-error">{pwError}</div>}
          <div className="modal-actions"><button className="button button-primary" disabled={pwBusy}>{pwBusy ? 'Güncelleniyor…' : 'Parolayı güncelle'}</button></div>
        </form>
      </section>
    </div>}
  </>
}

export function PortalNotificationPreferences() {
  const [prefs, setPrefs] = useState<any>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [email, setEmail] = useState(true)
  const [sms, setSms] = useState(true)
  useEffect(() => {
    let alive = true
    void api('/portal/notification-preferences')
      .then((data: any) => { if (!alive) return; setPrefs(data); setEmail(Boolean(data.notifyEmail)); setSms(Boolean(data.notifySms)) })
      .catch((e: unknown) => { if (alive) setError(e instanceof Error ? e.message : 'Bildirim tercihleri yüklenemedi.') })
    return () => { alive = false }
  }, [])
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    setBusy(true); setError(''); setNotice('')
    try {
      const result: any = await api('/portal/notification-preferences', { method: 'PUT', body: JSON.stringify({ notifyEmail: email, notifySms: sms }) })
      setPrefs(result); setNotice(result.message || 'Tercihler kaydedildi.')
    } catch (e) { setError(e instanceof Error ? e.message : 'Tercihler kaydedilemedi.') }
    finally { setBusy(false) }
  }
  return <section className="panel settings-card settings-email-card">
    <div className="panel-head"><div><h2>Bildirim tercihleri</h2><p>Bakım ve randevu hatırlatmalarının hangi kanallardan gelmesini istediğinizi seçin.</p></div></div>
    {error && !prefs ? <div className="form-error">{error}</div> : <form onSubmit={e => void save(e)}>
      <div className="notification-channel-row">
        <label className="checkbox-row"><input type="checkbox" checked={email} onChange={e => setEmail(e.target.checked)} /> E-posta ile hatırlat</label>
        <label className="checkbox-row"><input type="checkbox" checked={sms} onChange={e => setSms(e.target.checked)} /> SMS ile hatırlat</label>
      </div>
      <small className="settings-hint">{prefs?.customerCount ? `${prefs.customerCount} müşteri kaydınız için geçerlidir; servisinizin işletme ayarları ayrıca uygulanır.` : 'Hesabınıza bağlı bir müşteri kaydı bulunmuyor.'}</small>
      {error && <div className="form-error">{error}</div>}
      {notice && <div className="settings-saved"><Check size={16} /> {notice}</div>}
      <div className="modal-actions"><button className="button button-primary" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Tercihleri kaydet'}</button></div>
    </form>}
  </section>
}

export function MfaSettingsCard({ required }: { required: boolean }) {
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

