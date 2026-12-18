import { useState, type FormEvent } from 'react'
import { api, json } from '../lib/api'
import { inviteKindFromUrl, platformLoginAvailable } from '../lib/auth'
import type { MfaState, Session } from '../lib/types'
import { CopyButton } from './ui'

export function AuthScreen({ onSession }: { onSession: (session: Session) => void }) {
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

