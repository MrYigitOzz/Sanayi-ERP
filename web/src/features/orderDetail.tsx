import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { CarFront, Check, ClipboardCheck, ClipboardList, Package, Search, UserRound, Wrench, X } from 'lucide-react'
import { API, api, csrfHeaders, json } from '../lib/api'
import { date, dateOnly, isPackageUnit, money, partDisplayName, partOptionLabel, planAllows, qty } from '../lib/format'
import { activityTypeLabels, changeFieldLabels, diagnosisOutcomeLabels, documentCategoryLabels, jobTitleLabels, statusLabels, workOrderFlow, workOrderNext, workOrderStepHints } from '../lib/labels'
import type { Act, ConfirmRequest } from '../lib/feedback'
import type { Session } from '../lib/types'
import { ConfirmModal, CopyButton, DetailSection, Empty, FieldLabel, Modal, PageHeading, StatCard, StatusBadge, StepperInput } from '../components/ui'
import { DocumentUploader, FilePicker } from '../components/forms'
import { printDeliveryReceipt } from './deliveryReceipt'
import { printIntakeReceipt, printPaymentReceipt, printQuote } from './serviceDocuments'

export function WorkOrderServiceLog({ order, canDiagnose, canUseInventory, parts, onPartUsed, onOrderUpdated }: { order: any; canDiagnose: boolean; canUseInventory: boolean; parts: any[]; onPartUsed?: (partId: string, quantity: number) => void; onOrderUpdated?: (detail: any) => void }) {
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

export function OrderDetailModal({ order, close, changeStatus, act, session, parts, technicians, onPartUsed, onOrderUpdated, onStockRefresh }: { order: any; close: () => void; changeStatus: (status: string, note?: string, paymentMethod?: string, warrantyMonths?: number | null, warrantyKmLimit?: number | null) => Promise<void>; act: Act; session: Session; parts: any[]; technicians: any[]; onPartUsed?: (partId: string, quantity: number) => void; onOrderUpdated?: (detail: any) => void; onStockRefresh?: () => void }) {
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
  const [laborServices, setLaborServices] = useState<any[]>([])
  const [selectedLaborService, setSelectedLaborService] = useState('')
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
    if (!canAddLine) { setTemplates([]); setLaborServices([]); return () => { alive = false } }
    void api<any[]>('/work-order-templates').then(rows => { if (alive) setTemplates(rows) }).catch(() => undefined)
    void api<any[]>('/labor-services').then(rows => { if (alive) setLaborServices(rows.filter(row => row.isActive)) }).catch(() => undefined)
    return () => { alive = false }
  }, [order.id, canAddLine])
  const startLine = (type: 'Part' | 'Labor') => {
    setLineFormType(current => current === type ? '' : type)
    setNewLinePartId(''); setNewLineDescription(''); setNewLineQuantity('1'); setNewLinePrice('0'); setLineError(''); setSelectedLaborService('')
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
      setLineFormType(''); setNewLinePartId(''); setNewLineDescription(''); setNewLineQuantity('1'); setNewLinePrice('0'); setSelectedLaborService('')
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
            {lineFormType === 'Labor' && laborServices.length > 0 && <label className="span-two">İşçilik hizmeti<select value={selectedLaborService} onChange={e => { const id = e.target.value; setSelectedLaborService(id); const service = laborServices.find(item => item.id === id); if (service) { setNewLineDescription(service.name); setNewLinePrice(String(service.effectivePrice)) } }}><option value="">Katalogdan seçin (isteğe bağlı)</option>{laborServices.map(service => <option key={service.id} value={service.id}>{service.name} · {money(service.effectivePrice)}</option>)}</select></label>}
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

