import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import type { IScannerControls } from '@zxing/browser'
import { CarFront, Users } from 'lucide-react'
import { api, API, csrfHeaders, json } from '../lib/api'
import { date } from '../lib/format'
import { roleLabels } from '../lib/labels'
import type { Act } from '../lib/feedback'
import type { Session } from '../lib/types'
import { Modal } from './ui'

type AvailabilitySlot = { startsAt: string; label: string; remaining: number }
type AvailabilityDay = { date: string; isOpen: boolean; closedReason?: string | null; slotMinutes: number; capacity: number; totalSlots: number; availableSlots: number; slots: AvailabilitySlot[] }
export function useAvailability(endpoint: string | null) {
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
export function SlotPicker({ data, loading, error, selected, onSelect, emptyMessage }: { data: AvailabilityDay | null; loading: boolean; error: string; selected: string; onSelect: (value: string) => void; emptyMessage?: string }) {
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

export function FilePicker({ name, accept, multiple = false, required = false, hint }: { name: string; accept?: string; multiple?: boolean; required?: boolean; hint?: string }) {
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
export function DocumentUploader({ orderId, phase, act, onUploaded }: { orderId: string; phase: 'before' | 'after'; act: Act; onUploaded: (documents: any[]) => void }) {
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
export function ComingSoon({ children, label = 'Yakında', className = '' }: { children: ReactNode; label?: string; className?: string }) {
  return <span className={`coming-soon ${className}`.trim()} aria-disabled="true">
    {children}
    <span className="coming-soon-ribbon" aria-hidden="true">{label}</span>
  </span>
}

export function InviteSessionGate({ session, kind, onLogout, onDismiss, onClaimed }: { session: Session; kind: 'portal' | 'team'; onLogout: () => Promise<void>; onDismiss: () => void; onClaimed: () => Promise<void> }) {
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

export function TeamRoleSelect({ member, act }: { member: any; act: Act }) {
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

