import { useEffect, useState, type FormEvent } from 'react'
import { api, downloadJsonFile, json } from '../lib/api'
import { date, dateOnly } from '../lib/format'
import type { Act } from '../lib/feedback'
import { ComingSoon } from '../components/forms'
import { Empty, FieldLabel, Modal } from '../components/ui'

export function VehicleListPanel({ vehicles, onHistory }: { vehicles: any[]; onHistory: (id: string) => void }) {
  return <div className="panel table-panel"><div className="panel-head"><div><h2>Araçlar <span className="count-pill">{vehicles.length}</span></h2><p>İzin verilmiş geçmişi açıp araç sahibi portal daveti oluşturun</p></div></div>{vehicles.length ? <div className="table-scroll"><table><thead><tr><th>ARAÇ</th><th>PLAKA</th><th>VIN</th><th></th></tr></thead><tbody>{vehicles.map(v => <tr key={`${v.id}:${v.customerId}`}><td><b>{v.make} {v.model} {v.modelYear}</b></td><td className="mono">{v.plate}{v.warranty?.active && <span className="warranty-badge" title={v.warranty.endsAt ? `Garanti: ${dateOnly(v.warranty.endsAt)} tarihine kadar` : 'Garanti: kilometre limiti geçerli'}>◈ Garanti</span>}</td><td>{v.vin || '—'}</td><td><button className="button button-light button-small" onClick={() => onHistory(v.id)}>İzinli servis geçmişi</button></td></tr>)}</tbody></table></div> : <Empty title="Kayıtlı araç yok" body="Bir müşteri adına araç kabul ettiğinizde burada listelenir." />}</div>
}
export function SharedHistoryModal({ vehicle, close }: { vehicle: any | undefined; close: () => void }) {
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

export function CustomerModal({ close, onSubmit, customer }: { close: () => void; onSubmit: (payload: any) => void; customer?: any }) {
  const editing = Boolean(customer)
  const [kind, setKind] = useState<'Individual' | 'Company'>(customer?.kind === 'Company' || Boolean(customer?.companyName) ? 'Company' : 'Individual')
  const company = kind === 'Company'
  return <Modal title={editing ? 'Müşteri kartını düzenle' : 'Yeni müşteri'} close={close}><form className="modal-form" onSubmit={e => {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    onSubmit({
      kind,
      firstName: f.get('firstName'),
      lastName: f.get('lastName'),
      companyName: company ? f.get('companyName') : null,
      taxNumber: company ? f.get('taxNumber') : null,
      taxOffice: company ? f.get('taxOffice') : null,
      contactName: company ? f.get('contactName') : null,
      phone: f.get('phone'), email: f.get('email'), notes: f.get('notes'),
      notifyEmail: f.get('notifyEmail') === 'on', notifySms: f.get('notifySms') === 'on',
      ...(editing ? { reason: f.get('reason') } : {
        plate: f.get('plate') || null, vin: f.get('vin') || null, make: f.get('make') || null, model: f.get('model') || null,
        modelYear: f.get('modelYear') ? Number(f.get('modelYear')) : null,
      })
    })
  }}>
    <div className="customer-kind-row">
      <div className="segmented">
        <button type="button" className={kind === 'Individual' ? 'selected' : ''} onClick={() => setKind('Individual')}>Bireysel müşteri</button>
        <button type="button" className={kind === 'Company' ? 'selected' : ''} onClick={() => setKind('Company')}>Firma / filo</button>
      </div>
    </div>
    <div className="inline-note customer-kind-note"><span>i</span> {company ? 'Firma kartında araçlar ve iş emirleri aynı müşteri altında toplanır; vergi bilgileri ve yetkili kişi kartta saklanır.' : 'Bireysel müşteri kartı; iletişim bilgileri ve araca bağlı servis geçmişiyle birlikte tutulur.'}</div>
    <div className="form-section-title"><span>01</span><div><b>Müşteri bilgisi</b><small>{company ? 'Firma, vergi ve yetkili bilgileri' : 'İletişim bilgileri ve servis notu'}</small></div></div>
    {company ? <div className="form-grid">
      <label className="span-two"><FieldLabel required>Firma adı</FieldLabel><input name="companyName" required maxLength={160} defaultValue={customer?.companyName || ''} placeholder="Örn. ABC Lojistik A.Ş." /></label>
      <label>Vergi / TC kimlik no<input name="taxNumber" inputMode="numeric" maxLength={11} defaultValue={customer?.taxNumber || ''} placeholder="10 veya 11 hane" /></label>
      <label>Vergi dairesi<input name="taxOffice" maxLength={100} defaultValue={customer?.taxOffice || ''} placeholder="Örn. Esenyurt" /></label>
      <label className="span-two">Yetkili kişi<input name="contactName" maxLength={160} defaultValue={customer?.contactName || ''} placeholder="Filo sorumlusu / satın alma" /></label>
    </div> : <div className="form-grid">
      <label><FieldLabel required>Ad</FieldLabel><input name="firstName" required maxLength={80} defaultValue={customer?.firstName || ''} placeholder="Müşteri adı" /></label>
      <label>Soyad<input name="lastName" maxLength={80} defaultValue={customer?.lastName || ''} placeholder="Soyadı" /></label>
    </div>}
    <div className="form-grid">
      <label>Telefon<input name="phone" maxLength={32} defaultValue={customer?.phone || ''} placeholder="05xx xxx xx xx" /></label>
      <label>E-posta<input name="email" type="email" defaultValue={customer?.email || ''} placeholder="ornek@eposta.com" /></label>
    </div>
    <label>Not<textarea name="notes" rows={3} defaultValue={customer?.notes || ''} placeholder="İsteğe bağlı müşteri notu" /></label>
    <div className="notification-channel-row">
      <label className="checkbox-row"><input name="notifyEmail" type="checkbox" defaultChecked={customer?.notifyEmail ?? true} /> E-posta hatırlatması</label>
      <label className="checkbox-row"><input name="notifySms" type="checkbox" defaultChecked={customer?.notifySms ?? true} /> SMS hatırlatması</label>
    </div>
    {editing ? <label><FieldLabel required>Değişiklik gerekçesi</FieldLabel><input name="reason" required minLength={3} maxLength={500} placeholder="Örn. firma unvanı ve vergi bilgisi güncellendi" /><small className="field-hint">Gerekçe denetim kaydına yazılır.</small></label> : <>
      <div className="form-section-title section-gap"><span>02</span><div><b>Araç bilgisi</b><small>Plaka girerseniz araç kartı müşteriye bağlanır</small></div></div>
      <div className="form-grid">
        <label><span className="field-label-line">Plaka <span className="optional">İsteğe bağlı</span></span><input name="plate" maxLength={20} placeholder="34 ABC 123" autoComplete="off" /></label>
        <label>Şasi no (VIN)<input name="vin" maxLength={32} placeholder="İsteğe bağlı" /></label>
        <label>Marka<input name="make" maxLength={80} placeholder="Örn. Renault" /></label>
        <label>Model<input name="model" maxLength={80} placeholder="Örn. Clio" /></label>
        <label>Model yılı<input name="modelYear" type="number" min="1950" max={new Date().getFullYear() + 1} placeholder="2022" /></label>
      </div>
      <div className="inline-note"><span>i</span> Plaka boş bırakılırsa yalnızca müşteri kartı oluşturulur. Plaka girildiğinde araç, aynı plaka daha önce kaydedilmişse mevcut kayıtla eşleştirilir.</div>
    </>}
    <div className="modal-actions"><button type="button" className="button button-light" onClick={close}>Vazgeç</button><button className="button button-primary">{editing ? 'Değişiklikleri kaydet' : 'Müşteriyi kaydet'}</button></div>
  </form></Modal>
}

export function CustomerPrivacyModal({ customer, close, act }: { customer: any; close: () => void; act: Act }) {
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
export function PortalInviteModal({ customer, vehicles, close, act }: { customer: any; vehicles: any[]; close: () => void; act: Act }) {
  const [invite, setInvite] = useState<any>(null)
  return <Modal title="Araç sahibi portal daveti" close={close}><form className="modal-form" onSubmit={async e => { e.preventDefault(); const f = new FormData(e.currentTarget); let result: any; const email = String(f.get('email') || ''); await act(async () => { result = await api('/portal-invites', json({ customerId: customer.id, vehicleId: f.get('vehicleId'), email })) }, 'Portal daveti oluşturuldu.'); if (result) setInvite({ ...result, email }) }}><div className="part-summary"><b>{customer?.name}</b><span>Araç sahibinin e-posta adresine tek kullanımlı hesap daveti oluşturun.</span></div><label>Araç<select name="vehicleId" required><option value="">Araç seçin</option>{vehicles.map(v => <option key={v.id} value={v.id}>{v.plate} · {v.make} {v.model}</option>)}</select></label><label>E-posta<input name="email" type="email" required defaultValue={customer?.email || ''} placeholder="aracsahibi@eposta.com" /></label>{invite && <div className="invite-result"><b>Davet hazır · 7 gün geçerli</b><small>Bağlantıyı araç sahibine güvenli kanaldan iletin.</small><code>{invite.token}</code><a href={`/?portalInvite=${encodeURIComponent(invite.token)}&email=${encodeURIComponent(invite.email)}`} target="_blank">Portal kayıt bağlantısını aç ↗</a><button type="button" className="button button-light" onClick={() => void navigator.clipboard?.writeText(`${window.location.origin}/?portalInvite=${encodeURIComponent(invite.token)}&email=${encodeURIComponent(invite.email)}`)}>Bağlantıyı kopyala</button></div>}<div className="modal-actions"><button type="button" className="button button-light" onClick={close}>Kapat</button>{!invite && <button className="button button-primary">Davet oluştur</button>}</div></form></Modal>
}
