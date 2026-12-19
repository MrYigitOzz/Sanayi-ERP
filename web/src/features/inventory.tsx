import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import type { IScannerControls } from '@zxing/browser'
import { ScanLine, Search, X } from 'lucide-react'
import { api, json } from '../lib/api'
import { randomId } from '../lib/ids'
import { dateOnly, isPackageUnit, money, partDisplayName, partMeta, partOptionLabel, qty } from '../lib/format'
import type { Act } from '../lib/feedback'
import { FieldLabel, Modal, StepperInput } from '../components/ui'

export function SupplierManagerModal({ close, act, onChanged }: { close: () => void; act: Act; onChanged?: () => void }) {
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


export function PartCardModal({ close, onSubmit, initialBarcode = '', part, suppliers = [], branches = [] }: { close: () => void; onSubmit: (payload: any) => Promise<void> | void; initialBarcode?: string; part?: any; suppliers?: any[]; branches?: any[] }) {
  const editing = Boolean(part)
  const initialUnit = String(part?.unit || 'Adet')
  const [unit, setUnit] = useState(isPackageUnit(initialUnit) ? 'Kutu / Paket' : initialUnit)
  const [unitsPerPackage, setUnitsPerPackage] = useState(part?.unitsPerPackage ? String(part.unitsPerPackage) : '')
  const [branchPrices, setBranchPrices] = useState<Record<string, string>>({})
  useEffect(() => {
    if (!part?.id) return
    let alive = true
    void api<any[]>(`/inventory/${part.id}/branch-prices`).then(rows => {
      if (alive) setBranchPrices(Object.fromEntries(rows.map(row => [row.branchId, String(row.salePrice)])))
    }).catch(() => undefined)
    return () => { alive = false }
  }, [part?.id])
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
        ...(editing && branches.length > 0 ? { branchPrices: Object.entries(branchPrices).filter(([, value]) => value.trim() !== '').map(([branchId, value]) => ({ branchId, salePrice: Number(value) || 0 })) } : {}),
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
      {editing && branches.length > 0 && <div className="span-two branch-price-editor">
        <span className="field-label">Şube satış fiyatları</span>
        <small className="field-hint">Boş bırakılan şube, parçanın genel satış fiyatını kullanır. Değişiklikler kaydettiğinizde geçerli olur.</small>
        {branches.map((branch: any) => <label className="branch-price-row" key={branch.id}>
          <span>{branch.name}</span>
          <input type="number" min="0" step="0.01" value={branchPrices[branch.id] ?? ''} placeholder={String(part?.salePrice ?? 0)} onChange={e => setBranchPrices(current => ({ ...current, [branch.id]: e.target.value }))} />
        </label>)}
      </div>}
    </div>
    <div className="inline-note"><span>i</span> Aynı ürünün farklı boyutu veya ambalajı için ayrı stok koduyla kart açın. Kutu/paket seçildiğinde stok seçilen birimde tutulur; içindeki adet toplam parça sayısını gösterir.</div>
    {error && <div className="form-error">{error}</div>}
    <div className="modal-actions"><button type="button" className="button button-light" onClick={close}>Vazgeç</button><button className="button button-primary" disabled={busy}>{busy ? 'Kaydediliyor…' : editing ? 'Değişiklikleri kaydet' : 'Parça kartını kaydet'}</button></div>
  </form></Modal>
}

export function StockReceiptModal({ parts, close, onSubmit }: { parts: any[]; close: () => void; onSubmit: (payload: any) => Promise<void> }) {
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
  const [idempotencyKey] = useState(() => randomId())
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
  const startCamera = () => { if (!window.isSecureContext) { setCameraError('Kamera yalnızca HTTPS (veya localhost) üzerinden çalışır. Barkodu elle girebilirsiniz.'); return } setCameraError(''); setCameraOn(true) }
  const stopCamera = () => { controlsRef.current?.stop(); controlsRef.current = null; setCameraOn(false) }
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); if (!lines.length) return
    setBusy(true); setCameraError('')
    try { await onSubmit({ idempotencyKey, supplierName: supplier || null, reference: reference || null, lines: lines.map(x => ({ partId: x.part.id, quantity: x.quantity })) }) }
    catch (e) { setCameraError(e instanceof Error ? e.message : 'Mal kabulü kaydedilemedi.') }
    finally { setBusy(false) }
  }
  return <Modal title="Barkodla mal kabulü" close={() => { stopCamera(); close() }} wide><form className="modal-form receipt-form" onSubmit={e => void submit(e)}>
    <div className="receipt-intro"><div className="receipt-icon"><ScanLine /></div><div><b>Gelen parçaları tek listede toplayın</b><small>Kamera, el tipi okuyucu veya elle kod girişi kullanabilirsiniz. Stokta olmayan bir kod okutursanız buradan yeni parça kartı açıp kabule ekleyebilirsiniz; stok yalnızca kaydettiğinizde artar.</small></div></div>
    {cameraOn && <div className="scanner-frame"><video ref={videoRef} autoPlay playsInline muted /><span className="scanner-guide" /><button type="button" className="scanner-stop" onClick={stopCamera}>Taramayı durdur</button></div>}
    <div className="scan-controls"><button type="button" className="button button-light" onClick={cameraOn ? stopCamera : () => void startCamera()} disabled={!window.isSecureContext && !cameraOn} title={!window.isSecureContext ? 'Kamera yalnızca HTTPS üzerinden çalışır' : undefined}><ScanLine size={17} />{cameraOn ? 'Kamerayı kapat' : 'Kamerayla tara'}</button><div className="scan-manual"><input value={code} onChange={e => setCode(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void lookup(code) } }} placeholder="Barkod / QR / SKU girin" aria-label="Barkod, QR veya stok kodu" /><button type="button" className="button button-primary" onClick={() => void lookup(code)}><Search size={16} /> Kodu ekle</button></div></div>
    {!window.isSecureContext && <div className="inline-note"><span>i</span>Kamera erişimi telefonlarda yalnızca HTTPS üzerinden mümkündür. Telefondan bağlanıyorsanız barkod/QR kodunu elle girebilir veya uygulamayı HTTPS adresinden açabilirsiniz.</div>}
    {(cameraError || message) && <div className={cameraError ? 'form-error' : 'scan-message'}>{cameraError || message}</div>}
    {unknownCode && !unknownCode.startsWith('create:') && <div className="unknown-code"><div><b>Bu kod stokta yok</b><small>{unknownCode} · Yeni parça kartı oluşturup bu kabule ekleyebilirsiniz.</small></div><button type="button" className="button button-light" onClick={() => setUnknownCode('')}>Vazgeç</button><button type="button" className="button button-primary" onClick={() => setUnknownCode(`create:${unknownCode}`)}>Barkodla yeni parça oluştur</button></div>}
    {unknownCode.startsWith('create:') && <PartCardModal initialBarcode={unknownCode.slice(7)} close={() => setUnknownCode('')} onSubmit={async payload => { const created = await api('/inventory', json({ ...payload, initialQuantity: 0 })); addPart(created); setUnknownCode('') }} />}
    <div className="form-grid"><label><FieldLabel optional="İsteğe bağlı">Tedarikçi</FieldLabel><input value={supplier} onChange={e => setSupplier(e.target.value)} placeholder="Firma adı" /></label><label><FieldLabel optional="İsteğe bağlı">İrsaliye / belge no</FieldLabel><input value={reference} onChange={e => setReference(e.target.value)} placeholder="Örn. IRS-2026-001" /></label></div>
    <div className="receipt-list panel"><div className="receipt-list-head"><div><b>Mal kabul satırları</b><small>{lines.length} farklı parça</small></div><b>{lines.reduce((n, x) => n + x.quantity, 0)} toplam birim</b></div>{lines.length ? lines.map(line => <div className="receipt-line" key={line.part.id}><div><b>{partDisplayName(line.part)}</b><small>{line.part.sku} · {line.part.barcode || 'barkod yok'} · mevcut {qty(line.part.quantityOnHand)} {line.part.unit || 'adet'}{line.part.unitsPerPackage ? ` (${qty(Number(line.part.quantityOnHand) * Number(line.part.unitsPerPackage))} adet)` : ''}</small></div><label>Miktar<input type="number" min="0.001" step="0.001" value={line.quantity} onChange={e => setLines(old => old.map(x => x.part.id === line.part.id ? { ...x, quantity: Number(e.target.value) } : x))} /></label><button type="button" className="icon-button" aria-label="Satırı kaldır" onClick={() => setLines(old => old.filter(x => x.part.id !== line.part.id))}><X size={17} /></button></div>) : <div className="receipt-empty">Taradığınız veya girdiğiniz parçalar burada listelenir.</div>}</div>
    <div className="modal-actions"><button type="button" className="button button-light" onClick={() => { stopCamera(); close() }}>Vazgeç</button><button className="button button-primary" disabled={!lines.length || busy}>{busy ? 'Stok işleniyor…' : `Mal kabulünü kaydet · ${lines.length}`}</button></div>
  </form></Modal>
}

export function StockModal({ part, close, onSubmit }: { part?: any; close: () => void; onSubmit: (payload: any) => void }) {
  return <Modal title="Stok hareketi" close={close}><form className="modal-form" onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); onSubmit({ quantityDelta: Number(f.get('quantity')), reason: f.get('reason'), idempotencyKey: '' }) }}>
    <div className="part-summary"><b>{partDisplayName(part)}</b><span>{part?.sku} · Mevcut: {qty(part?.quantityOnHand)} {part?.unit || 'adet'}{part?.unitsPerPackage ? ` · ${qty(Number(part.quantityOnHand) * Number(part.unitsPerPackage))} adet` : ''}</span></div>
    <label><FieldLabel required>Miktar değişimi{part && isPackageUnit(part.unit) ? ` (${part.unit})` : ''}</FieldLabel><input name="quantity" type="number" step="0.001" required placeholder="Giriş için 5, çıkış için -1" /></label>
    <label><FieldLabel required>Gerekçe</FieldLabel><input name="reason" required placeholder="Sayım düzeltmesi / mal kabulü" /></label>
    <div className="modal-actions"><button type="button" className="button button-light" onClick={close}>Vazgeç</button><button className="button button-primary">Hareketi kaydet</button></div>
  </form></Modal>
}

type PurchaseDraftLine = { partId: string; quantity: string; unitCost: string }
const emptyPurchaseLine = (): PurchaseDraftLine => ({ partId: '', quantity: '1', unitCost: '0' })
const purchaseStatusLabels: Record<string, string> = { PendingApproval: 'Onay bekliyor', Ordered: 'Sipariş verildi', Partial: 'Kısmi teslim', Received: 'Teslim alındı', Cancelled: 'İptal edildi' }

export function PurchaseOrderModal({ close, act, parts, suppliers, prefill, canApprove = false, approvalLimit = 0, isOwner = false }: { close: () => void; act: Act; parts: any[]; suppliers: any[]; prefill?: { supplierId?: string; items?: { partId: string; quantity: number; unitCost: number }[] } | null; canApprove?: boolean; approvalLimit?: number; isOwner?: boolean }) {
  const [orders, setOrders] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [expandedId, setExpandedId] = useState('')
  const [receiving, setReceiving] = useState<any>(null)
  const [receiveQuantities, setReceiveQuantities] = useState<Record<string, string>>({})
  const [pendingCancel, setPendingCancel] = useState('')
  const [supplierId, setSupplierId] = useState(prefill?.supplierId || '')
  const [expectedOn, setExpectedOn] = useState('')
  const [note, setNote] = useState('')
  const [draftLines, setDraftLines] = useState<PurchaseDraftLine[]>(prefill?.items?.length
    ? prefill.items.map(item => ({ partId: item.partId, quantity: String(item.quantity), unitCost: String(item.unitCost) }))
    : [emptyPurchaseLine()])
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)
  const load = useCallback(async () => {
    setLoading(true); setLoadError('')
    try { setOrders(await api('/inventory/purchase-orders')) }
    catch (e) { setLoadError(e instanceof Error ? e.message : 'Satın alma siparişleri yüklenemedi.') }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])
  const updateDraft = (index: number, patch: Partial<PurchaseDraftLine>) => setDraftLines(rows => rows.map((row, i) => i === index ? { ...row, ...patch } : row))
  const pickDraftPart = (index: number, partId: string) => {
    const part = parts.find(item => item.id === partId)
    updateDraft(index, { partId, ...(part ? { unitCost: String(part.costPrice ?? 0) } : {}) })
  }
  const draftTotal = draftLines.reduce((sum, line) => sum + (Number(line.quantity) || 0) * (Number(line.unitCost) || 0), 0)
  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    const lines = draftLines.map(line => ({ partId: line.partId, quantity: Number(line.quantity) || 0, unitCost: Number(line.unitCost) || 0 }))
    if (lines.some(line => !line.partId)) { setFormError('Her kalem için bir parça seçin.'); return }
    if (lines.some(line => line.quantity <= 0)) { setFormError('Kalem miktarı sıfırdan büyük olmalı.'); return }
    setFormError(''); setBusy(true)
    const saved = await act(() => api('/inventory/purchase-orders', json({ supplierId: supplierId || null, expectedOn: expectedOn || null, note: note.trim() || null, lines })), 'Satın alma siparişi oluşturuldu.')
    setBusy(false)
    if (saved) { setDraftLines([emptyPurchaseLine()]); setNote(''); setExpectedOn(''); await load() }
  }
  const startReceive = (order: any) => {
    setReceiving(order)
    setExpandedId(order.id)
    setReceiveQuantities(Object.fromEntries(order.lines.map((line: any) => [line.id, String(line.quantity - line.receivedQuantity)])))
  }
  const receive = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!receiving || busy) return
    const lines = Object.entries(receiveQuantities).map(([lineId, quantity]) => ({ lineId, quantity: Number(quantity) || 0 })).filter(line => line.quantity > 0)
    if (!lines.length) { setFormError('Teslim alınacak en az bir miktar girin.'); return }
    setFormError(''); setBusy(true)
    const saved = await act(() => api(`/inventory/purchase-orders/${receiving.id}/receive`, json({ idempotencyKey: randomId(), lines })), 'Sipariş teslim alındı; stok güncellendi.')
    setBusy(false)
    if (saved) { setReceiving(null); setReceiveQuantities({}); await load() }
  }
  const cancel = async (order: any) => {
    if (await act(() => api(`/inventory/purchase-orders/${order.id}/cancel`, { method: 'POST' }), 'Satın alma siparişi iptal edildi.')) { setPendingCancel(''); await load() }
  }
  const approve = async (order: any) => {
    if (await act(() => api(`/inventory/purchase-orders/${order.id}/approve`, { method: 'POST' }), 'Satın alma siparişi onaylandı.')) await load()
  }
  return <Modal title="Satın alma siparişleri" close={close} wide>
    <div className="modal-form">
      <div className="po-toolbar"><div><b>Takip edilen siparişler</b><small>Önerilerden oluşturulan siparişler; teslim alındığında stok güncellenir.</small></div><span className="count-pill">{orders.length}</span></div>
      {loading ? <div className="empty">Siparişler yükleniyor…</div>
        : loadError ? <div className="form-error" role="alert">{loadError}</div>
        : orders.length ? <div className="po-list">{orders.map(order => <div className={`po-row po-${String(order.status).toLowerCase()}`} key={order.id}>
          <div className="po-row-head">
            <div className="po-row-copy">
              <div className="po-row-title"><b>{order.number}</b><span className={`po-status po-status-${String(order.status).toLowerCase()}`}>{purchaseStatusLabels[order.status] || order.status}</span></div>
              <small>{order.supplierName || 'Tedarikçi seçilmedi'} · {order.lines.length} kalem · {money(order.total)}{order.expectedOn ? ` · Beklenen ${dateOnly(order.expectedOn)}` : ''}{order.receivedTotal > 0 ? ` · Teslim edilen ${money(order.receivedTotal)}` : ''}</small>
            </div>
            <div className="po-row-actions">
              <button type="button" className="button button-light button-small" onClick={() => setExpandedId(expandedId === order.id ? '' : order.id)}>{expandedId === order.id ? 'Gizle' : 'Detay'}</button>
              {order.status === 'PendingApproval' && canApprove && (approvalLimit > 0 && Number(order.total) >= approvalLimit && !isOwner
                ? <button type="button" className="button button-light button-small" disabled title={`Onay limiti ${money(approvalLimit)}; bu siparişi yalnızca işletme sahibi onaylayabilir.`}>Sahip onayı gerekli</button>
                : <button type="button" className="button button-primary button-small" onClick={() => void approve(order)}>Onayla</button>)}
              {order.status !== 'Received' && order.status !== 'Cancelled' && order.status !== 'PendingApproval' && <button type="button" className="button button-primary button-small" onClick={() => startReceive(order)}>Teslim al</button>}
              {order.status !== 'Received' && order.status !== 'Cancelled' && (pendingCancel === order.id
                ? <><button type="button" className="button button-danger-small" onClick={() => void cancel(order)}>Evet, iptal</button><button type="button" className="button button-light button-small" onClick={() => setPendingCancel('')}>Vazgeç</button></>
                : <button type="button" className="button button-light button-small" onClick={() => setPendingCancel(order.id)}>İptal</button>)}
            </div>
          </div>
          {expandedId === order.id && <div className="po-lines">{order.lines.map((line: any) => <div className="po-line" key={line.id}><span>{line.sku} · {line.partName}</span><span>{qty(line.receivedQuantity)} / {qty(line.quantity)}</span><b>{money(line.quantity * line.unitCost)}</b></div>)}</div>}
          {receiving?.id === order.id && <form className="po-receive" onSubmit={e => void receive(e)}>
            <div className="po-receive-head"><b>Teslim alınacak miktarlar</b><small>Eksik gelen parçaları düşük girebilirsiniz; kalan sonraki teslimata kalır.</small></div>
            {order.lines.filter((line: any) => line.quantity > line.receivedQuantity).map((line: any) => <label key={line.id}>{line.sku} · {line.partName}<input type="number" min="0" max={line.quantity - line.receivedQuantity} step="any" value={receiveQuantities[line.id] ?? ''} onChange={e => setReceiveQuantities(current => ({ ...current, [line.id]: e.target.value }))} /></label>)}
            <div className="modal-actions"><button type="button" className="button button-light" onClick={() => setReceiving(null)}>Vazgeç</button><button className="button button-primary" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Teslim al ve stoğa ekle'}</button></div>
          </form>}
        </div>)}</div>
        : <div className="maintenance-empty"><span>◷</span><div><b>Henüz satın alma siparişi yok</b><small>Aşağıdan oluşturun veya satın alma önerilerinden sipariş üretin.</small></div></div>}
      <form className="po-form" onSubmit={e => void create(e)}>
        <div className="template-form-head"><b>Yeni satın alma siparişi</b><small>Tedarikçiye gönderilecek kalemleri ve tahmini maliyeti girin.</small></div>
        <div className="form-grid">
          <label>Tedarikçi<select value={supplierId} onChange={e => setSupplierId(e.target.value)}><option value="">Tedarikçi seçilmedi</option>{suppliers.map(supplier => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select></label>
          <label>Beklenen teslim tarihi<input type="date" value={expectedOn} onChange={e => setExpectedOn(e.target.value)} /></label>
          <label className="span-two">Not<input value={note} onChange={e => setNote(e.target.value)} maxLength={500} placeholder="Sipariş kanalı, yetkili kişi, ödeme koşulu…" /></label>
        </div>
        <div className="po-draft-lines">{draftLines.map((line, index) => <div className="po-draft-line" key={index}>
          <select value={line.partId} onChange={e => pickDraftPart(index, e.target.value)} aria-label={`${index + 1}. parça`}><option value="">Parça seçin</option>{parts.map(part => <option key={part.id} value={part.id}>{partOptionLabel(part)}</option>)}</select>
          <input type="number" min="0.001" step="any" value={line.quantity} onChange={e => updateDraft(index, { quantity: e.target.value })} aria-label={`${index + 1}. miktar`} placeholder="Miktar" />
          <input type="number" min="0" step="0.01" value={line.unitCost} onChange={e => updateDraft(index, { unitCost: e.target.value })} aria-label={`${index + 1}. birim maliyet`} placeholder="Birim maliyet" />
          <button type="button" className="line-action line-action-danger" aria-label={`${index + 1}. kalemi kaldır`} disabled={draftLines.length === 1} onClick={() => setDraftLines(rows => rows.filter((_, i) => i !== index))}>✕</button>
        </div>)}</div>
        {formError && <div className="form-error" role="alert">{formError}</div>}
        <div className="template-form-actions">
          <button type="button" className="button button-light" onClick={() => setDraftLines(rows => [...rows, emptyPurchaseLine()])} disabled={draftLines.length >= 100}>＋ Kalem ekle</button>
          <span className="po-draft-total">Tahmini <b>{money(draftTotal)}</b></span>
          <button className="button button-primary" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Sipariş oluştur'}</button>
        </div>
      </form>
    </div>
  </Modal>
}
