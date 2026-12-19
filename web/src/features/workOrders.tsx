import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { CarFront, Check, ClipboardCheck, ClipboardList, Package, Search, UserRound, Wrench, X } from 'lucide-react'
import { API, api, csrfHeaders, json } from '../lib/api'
import { randomId } from '../lib/ids'
import { date, dateOnly, isPackageUnit, money, partDisplayName, partOptionLabel, planAllows, qty } from '../lib/format'
import { activityTypeLabels, changeFieldLabels, diagnosisOutcomeLabels, documentCategoryLabels, jobTitleLabels, statusLabels, workOrderFlow, workOrderNext, workOrderStepHints } from '../lib/labels'
import type { Act, ConfirmRequest } from '../lib/feedback'
import type { Session } from '../lib/types'
import { ConfirmModal, CopyButton, DetailSection, Empty, FieldLabel, Modal, PageHeading, StatCard, StatusBadge, StepperInput } from '../components/ui'
import { DocumentUploader, FilePicker } from '../components/forms'
import { printDeliveryReceipt } from './deliveryReceipt'
import { printIntakeReceipt, printPaymentReceipt, printQuote } from './serviceDocuments'

type TemplateLineDraft = { type: 'Labor' | 'Part'; description: string; quantity: string; unitPrice: string; partId: string; laborServiceId: string }
const emptyTemplateLine = (): TemplateLineDraft => ({ type: 'Labor', description: '', quantity: '1', unitPrice: '0', partId: '', laborServiceId: '' })

export function TemplateManagerModal({ close, act, canUseInventory, canManage, parts }: { close: () => void; act: Act; canUseInventory: boolean; canManage: boolean; parts: any[] }) {
  const [templates, setTemplates] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [lines, setLines] = useState<TemplateLineDraft[]>([emptyTemplateLine()])
  const [busy, setBusy] = useState(false)
  const [pendingDelete, setPendingDelete] = useState('')
  const [laborServices, setLaborServices] = useState<any[]>([])
  const load = useCallback(async () => {
    setLoading(true); setLoadError('')
    try { setTemplates(await api('/work-order-templates')) }
    catch (e) { setLoadError(e instanceof Error ? e.message : 'Şablonlar yüklenemedi.') }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])
  useEffect(() => { void api<any[]>('/labor-services').then(rows => setLaborServices(rows.filter(row => row.isActive))).catch(() => undefined) }, [])
  const updateLine = (index: number, patch: Partial<TemplateLineDraft>) => setLines(rows => rows.map((row, i) => i === index ? { ...row, ...patch } : row))
  const pickLaborService = (index: number, laborServiceId: string) => {
    const service = laborServices.find((item: any) => item.id === laborServiceId)
    updateLine(index, { laborServiceId, ...(service ? { description: service.name, unitPrice: String(service.effectivePrice) } : {}) })
  }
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
      lines: lines.map(line => ({ type: line.type, description: line.description.trim(), quantity: Number(line.quantity) || 0, unitPrice: Number(line.unitPrice) || 0, partId: line.type === 'Part' && canUseInventory ? line.partId || null : null, laborServiceId: line.type === 'Labor' ? line.laborServiceId || null : null }))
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
            <select className="template-line-type" value={line.type} onChange={e => updateLine(index, { type: e.target.value as 'Labor' | 'Part', partId: '', laborServiceId: '' })} aria-label={`${index + 1}. kalem türü`}><option value="Labor">İşçilik</option><option value="Part">Parça</option></select>
            {line.type === 'Labor' && laborServices.length > 0 && <select className="template-line-part" value={line.laborServiceId} onChange={e => pickLaborService(index, e.target.value)} aria-label={`${index + 1}. işçilik hizmeti`}><option value="">İşçilik hizmeti (isteğe bağlı)</option>{laborServices.map((service: any) => <option key={service.id} value={service.id}>{service.name} · {money(service.effectivePrice)}</option>)}</select>}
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


export function OrderTable({ orders, onOpen, compact = false, emptyTitle = 'Gösterilecek iş emri yok', emptyBody = 'Yeni bir iş emri oluşturarak servis akışını başlatın.' }: { orders: any[]; onOpen: (id: string) => void; compact?: boolean; emptyTitle?: string; emptyBody?: string }) {
  if (!orders.length) return <Empty title={emptyTitle} body={emptyBody} />
  return <div className="table-scroll"><table className="responsive-table orders-table"><thead><tr><th>İŞ EMRİ</th><th>MÜŞTERİ / ARAÇ</th><th>GELİŞ TARİHİ</th><th>DURUM</th><th>{compact ? 'TUTAR' : 'TOPLAM'}</th><th></th></tr></thead><tbody>{orders.map(o => <tr key={o.id} onClick={() => onOpen(o.id)} className="click-row"><td data-label="İş emri"><b className="order-number">{o.number}</b></td><td data-label="Müşteri / araç"><div className="stack-cell"><b>{o.customer?.name || o.customer}</b><small>{o.vehicle?.plate || o.plate}{o.vehicle?.make ? ` · ${o.vehicle.make} ${o.vehicle.model || ''}` : ''}</small></div></td><td data-label="Geliş tarihi">{date(o.openedAt)}</td><td data-label="Durum"><StatusBadge value={o.status} stockWaiting={Boolean(o.stockShortages?.length)} /></td><td data-label={compact ? 'Tutar' : 'Toplam'} className="amount-cell">{money(o.total)}</td><td data-label="İşlem"><button className="row-more" onClick={e => { e.stopPropagation(); onOpen(o.id) }}>···</button></td></tr>)}</tbody></table></div>
}

export function NewOrderModal({ close, customers, parts, onSubmit }: { close: () => void; customers: any[]; parts: any[]; onSubmit: (e: FormEvent<HTMLFormElement>) => void }) {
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
export function QuickIntakeModal({ close, customers, vehicles, parts, technicians, canOverrideMileage, canUseInventory, autoAssignee, onSubmit }: { close: () => void; customers: any[]; vehicles: any[]; parts: any[]; technicians: any[]; canOverrideMileage: boolean; canUseInventory: boolean; autoAssignee?: { userId: string; displayName: string } | null; onSubmit: (e: FormEvent<HTMLFormElement>, idempotencyKey: string) => Promise<boolean> }) {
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
    if (submission.current.signature !== signature) submission.current = { signature, key: randomId() }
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

export function InstantIntakeModal({ close, act, onCreated, vehicles, customers }: { close: () => void; act: Act; onCreated: () => void; vehicles: any[]; customers: any[] }) {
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


