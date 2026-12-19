import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Check } from 'lucide-react'
import { api, json } from '../lib/api'
import { date, dateOnly, grantActive, inDaysInput, localDateInput, money } from '../lib/format'
import { activityTypeLabels, diagnosisOutcomeLabels, jobTitleLabels, statusLabels } from '../lib/labels'
import type { Act, ConfirmRequest } from '../lib/feedback'
import { ConfirmModal, Empty, LoadAlert, Modal, PageHeading, StatusBadge } from '../components/ui'
import { SlotPicker, useAvailability } from '../components/forms'

export function PortalAppointmentModal({ vehicles, shops, close, act, onSaved, initialVehicleId = '', initialShopSlug = '' }: { vehicles: any[]; shops: any[]; close: () => void; act: Act; onSaved: () => void; initialVehicleId?: string; initialShopSlug?: string }) {
  const [vehicleId, setVehicleId] = useState(initialVehicleId)
  const [shopSlug, setShopSlug] = useState(initialShopSlug)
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


export function SharedHistoryDetails({ entry }: { entry: any }) {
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

export function PortalPage({ view, refreshKey, act }: { view: string; refreshKey: number; act: Act }) {
  const [vehicles, setVehicles] = useState<any[]>([]); const [history, setHistory] = useState<any[]>([]); const [grants, setGrants] = useState<any[]>([]); const [shops, setShops] = useState<any[]>([]); const [workOrders, setWorkOrders] = useState<any[]>([]); const [appointments, setAppointments] = useState<any[]>([]); const [maintenance, setMaintenance] = useState<any[]>([]); const [maintenanceVehicleId, setMaintenanceVehicleId] = useState(''); const [maintenanceShopSlug, setMaintenanceShopSlug] = useState(''); const [ratings, setRatings] = useState<any[]>([]); const [ratingTarget, setRatingTarget] = useState<any>(null); const [modal, setModal] = useState(''); const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null)
  const [loadError, setLoadError] = useState(''); const [loadingData, setLoadingData] = useState(false)
  const [editingVehicle, setEditingVehicle] = useState<any>(null)
  const [nicknameDraft, setNicknameDraft] = useState('')
  const [rescheduleTarget, setRescheduleTarget] = useState<any>(null)
  const [rescheduleDate, setRescheduleDate] = useState(() => localDateInput())
  const [rescheduleStartsAt, setRescheduleStartsAt] = useState('')
  const rescheduleEndpoint = rescheduleTarget && rescheduleDate
    ? `/portal/shops/${encodeURIComponent(rescheduleTarget.shopSlug)}/availability?date=${encodeURIComponent(rescheduleDate)}&vehicleId=${rescheduleTarget.vehicleId}`
    : null
  const rescheduleAvailability = useAvailability(rescheduleEndpoint)
  const load = useCallback(async () => {
    setLoadingData(true); setLoadError('')
    const failures: string[] = []
    const record = (result: PromiseSettledResult<any>, label: string, set: (value: any) => void) => {
      if (result.status === 'fulfilled') set(result.value)
      else failures.push(label)
    }
    try {
      const results = await Promise.allSettled([api('/portal/vehicles'), api('/portal/history'), api('/portal/history-grants'), api('/portal/shops'), api('/portal/work-orders'), api('/portal/appointments'), api('/portal/maintenance'), api('/portal/ratings')])
      record(results[0], 'araçlar', setVehicles); record(results[1], 'servis geçmişi', setHistory); record(results[2], 'erişim izinleri', setGrants)
      record(results[3], 'servis listesi', setShops); record(results[4], 'iş emirleri', setWorkOrders); record(results[5], 'randevular', setAppointments)
      record(results[6], 'yaklaşan bakımlar', setMaintenance); record(results[7], 'değerlendirmeler', setRatings)
    } catch (error) {
      failures.push(error instanceof Error ? error.message : 'Portal bilgileri yüklenemedi.')
    } finally {
      setLoadError(failures.length ? `Portal bilgilerinin bir bölümü yüklenemedi: ${failures.join(', ')}.` : '')
      setLoadingData(false)
    }
  }, [])
  useEffect(() => { void load() }, [load, refreshKey, view])
  const saveNickname = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!editingVehicle) return
    if (await act(() => api(`/portal/vehicles/${editingVehicle.id}`, { method: 'PATCH', body: JSON.stringify({ nickname: nicknameDraft.trim() || null }) }), 'Araç takma adı güncellendi.')) {
      setEditingVehicle(null)
      await load()
    }
  }
  const reschedule = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!rescheduleTarget || !rescheduleStartsAt) return
    if (await act(() => api(`/portal/appointments/${rescheduleTarget.id}/reschedule`, json({ startsAt: rescheduleStartsAt })), 'Randevunuz ertelendi.')) {
      setRescheduleTarget(null)
      setRescheduleStartsAt('')
      await load()
    }
  }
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
    <PageHeading eyebrow="ARAÇ SAHİBİ PORTALI" title="Araçlarım" description="Araçlarınızın güncel servis durumunu ve bekleyen onayları takip edin." action={<button className="button button-primary" onClick={() => { setMaintenanceVehicleId(''); setMaintenanceShopSlug(''); setModal('portal-appointment') }}>＋ Randevu iste</button>} />
    <LoadAlert message={loadError} busy={loadingData} retry={() => void load()} />
    <div className="portal-hero"><div><span className="eyebrow">SERVİS SÜRECİ HER AN GÖRÜNÜR</span><h2>Araçlarınız emin ellerde.</h2><p>Servis durumunu takip edin, gereken işleri onaylayın ve bakım geçmişinizi koruyun.</p></div><div className="hero-car">▰</div></div>
    {maintenance.length > 0 && <section className="panel portal-maintenance">
      <div className="panel-head"><div><h2>Yaklaşan bakım <span className="count-pill">{maintenance.length}</span></h2><p>Servis kayıtlarınıza göre önerilen sonraki bakımlar</p></div></div>
      <div className="portal-maintenance-list">{maintenance.map(item => <div className={`portal-maintenance-row status-${String(item.status).toLowerCase()}`} key={item.activityId}>
        <span className="portal-maintenance-badge">{item.status === 'Due' ? 'Zamanı geldi' : item.status === 'DueSoon' ? 'Yaklaşıyor' : 'Planlı'}</span>
        <div className="portal-maintenance-copy"><b>{item.plate} · {item.summary}</b><small>{item.shop} · {[item.dueAt ? date(item.dueAt) : '', item.dueAtMileage ? `${item.dueAtMileage.toLocaleString('tr-TR')} km` : '', item.latestMileage != null ? `son ${item.latestMileage.toLocaleString('tr-TR')} km` : ''].filter(Boolean).join(' · ')}</small></div>
        <button type="button" className="button button-light button-small" onClick={() => { setMaintenanceVehicleId(item.vehicleId); setMaintenanceShopSlug(item.shopSlug); setModal('portal-appointment') }}>Randevu iste</button>
      </div>)}</div>
    </section>}
    {activeOrders.length ? <div className="portal-order-grid">{activeOrders.map(o => <PortalOrderCard key={o.id} order={o} act={act} reload={load} />)}</div> : <div className="panel"><Empty title="Aktif servis işi yok" body="Aracınız servise alındığında güncel durum burada görünür." /></div>}
    {deliveredOrders.length > 0 && <section className="portal-delivered-section">
      <div className="portal-section-head"><div><span className="subtle-label">TESLİM EDİLENLER</span><h2>Geçmişe taşınan işler</h2><p>Teslim edilen iş emirleri 90 gün boyunca burada kalır.</p></div><button type="button" className="text-button" onClick={() => { window.location.hash = 'portal-history' }}>Servis geçmişi <span>→</span></button></div>
      <div className="portal-order-grid">{deliveredOrders.map(o => <PortalOrderCard key={o.id} order={o} act={act} reload={load} delivered rating={ratings.find(rating => rating.workOrderId === o.id)} onRate={() => setRatingTarget(o)} />)}</div>
    </section>}
    <div className="panel table-panel vehicle-list-panel"><div className="panel-head"><div><h2>Randevularım <span className="count-pill">{appointments.length}</span></h2><p>Servislerden istediğiniz araç kabulleri</p></div></div>{appointments.length ? <div className="table-scroll"><table><thead><tr><th>SERVİS</th><th>ARAÇ</th><th>TARİH & SAAT</th><th>NEDEN</th><th>DURUM</th><th>İŞLEM</th></tr></thead><tbody>{appointments.map(a => <tr key={a.id}><td><b>{a.shop}</b></td><td className="mono">{a.plate}</td><td>{date(a.startsAt)}</td><td>{a.reason}</td><td><span className={`stock-state ${a.status === 'Scheduled' ? 'stock-ok' : 'stock-low'}`}><i />{a.status === 'Scheduled' ? 'Onaylandı' : a.status}</span></td><td><div className="row-actions">{a.status === 'Scheduled' && !a.workOrderId && <><button type="button" className="button button-light button-small" onClick={() => { setRescheduleTarget(a); setRescheduleDate(localDateInput(new Date(a.startsAt))); setRescheduleStartsAt('') }}>Ertele</button><button type="button" className="button button-danger-small" onClick={() => setConfirmRequest({ title: 'Randevu iptal edilsin mi?', body: `${a.shop} · ${a.plate} için ${date(a.startsAt)} randevunuz iptal edilecek.`, confirmLabel: 'Randevuyu iptal et', run: async () => { if (await act(() => api(`/portal/appointments/${a.id}/cancel`, { method: 'POST' }), 'Randevu iptal edildi.')) await load() } })}>İptal</button></>}{a.workOrderId && <span className="muted">İş emrinde</span>}</div></td></tr>)}</tbody></table></div> : <Empty title="Henüz randevu yok" body="Bir servise randevu isteyin; durumunu burada takip edebilirsiniz." />}</div>
    <div className="panel table-panel vehicle-list-panel"><div className="panel-head"><div><h2>Kayıtlı araçlar</h2><p>Araç sahibi hesabınıza bağlı araçlar</p></div></div>{vehicles.length ? <div className="table-scroll"><table><thead><tr><th>ARAÇ</th><th>PLAKA</th><th>TAKMA AD</th><th>ŞASİ NO</th><th>HESABA EKLENME</th><th></th></tr></thead><tbody>{vehicles.map(v => <tr key={v.id}><td><b>{v.make} {v.model} {v.modelYear}</b></td><td className="mono">{v.plate}</td><td>{v.nickname || '—'}</td><td>{v.vin || '—'}</td><td>{date(v.validFrom)}</td><td><button type="button" className="button button-light button-small" onClick={() => { setEditingVehicle(v); setNicknameDraft(v.nickname || '') }}>Takma ad</button></td></tr>)}</tbody></table></div> : <Empty title="Hesabınıza bağlı araç yok" body="Servisinizden size bir portal daveti göndermesini isteyin." />}</div>
    {modal === 'portal-appointment' && <PortalAppointmentModal vehicles={vehicles} shops={shops} close={() => setModal('')} act={act} onSaved={() => void load()} initialVehicleId={maintenanceVehicleId} initialShopSlug={maintenanceShopSlug} />}
    {ratingTarget && <ServiceRatingModal order={ratingTarget} close={() => setRatingTarget(null)} act={act} onSaved={async () => { setRatingTarget(null); await load() }} />}
    {editingVehicle && <Modal title="Araç takma adı" close={() => setEditingVehicle(null)}><form className="modal-form" onSubmit={e => void saveNickname(e)}><div className="part-summary"><b>{editingVehicle.plate}</b><span>Takma ad yalnızca sizin portalınızda görünür.</span></div><label>Takma ad<input value={nicknameDraft} onChange={e => setNicknameDraft(e.target.value)} maxLength={60} placeholder="Örn. Şirket aracı, Kırmızı Clio" /></label><div className="modal-actions"><button type="button" className="button button-light" onClick={() => setEditingVehicle(null)}>Vazgeç</button><button className="button button-primary">Kaydet</button></div></form></Modal>}
    {rescheduleTarget && <Modal title="Randevuyu ertele" close={() => setRescheduleTarget(null)}><form className="modal-form" onSubmit={e => void reschedule(e)}>
      <div className="part-summary"><b>{rescheduleTarget.shop} · {rescheduleTarget.plate}</b><span>Mevcut randevu: {date(rescheduleTarget.startsAt)}</span></div>
      <label>Tarih<input type="date" value={rescheduleDate} min={localDateInput()} onChange={e => { setRescheduleDate(e.target.value); setRescheduleStartsAt('') }} /></label>
      <SlotPicker data={rescheduleAvailability.data} loading={rescheduleAvailability.loading} error={rescheduleAvailability.error} selected={rescheduleStartsAt} onSelect={setRescheduleStartsAt} />
      <div className="modal-actions"><button type="button" className="button button-light" onClick={() => setRescheduleTarget(null)}>Vazgeç</button><button className="button button-primary" disabled={!rescheduleStartsAt}>Randevuyu taşı</button></div>
    </form></Modal>}
  </>
}

export function PortalOrderCard({ order, act, reload, delivered = false, rating, onRate }: { order: any; act: Act; reload: () => Promise<void> | void; delivered?: boolean; rating?: any; onRate?: () => void }) {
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
    {delivered && (rating
      ? <div className="portal-rating"><span className="rating-stars">{'★'.repeat(rating.score)}{'☆'.repeat(5 - rating.score)}</span><small>{rating.comment || 'Yorum yazılmadı'}</small></div>
      : onRate && <div className="portal-rating-cta"><span>Bu servisi değerlendirin</span><button type="button" className="button button-light button-small" onClick={onRate}>Puan ver</button></div>)}
    {!delivered && order.status === 'AwaitingApproval' && <>
      <div className="portal-approval-note"><b>Onayınız gerekiyor</b><p>Servis işlem listesini ve toplam tutarı hazırladı. Onaylamadan işleme başlanamaz. Reddederseniz iş emri iptal edilir.</p></div>
      <input className="approval-note-input" value={note} onChange={e => setNote(e.target.value)} placeholder="Onay veya ret notu (isteğe bağlı)" aria-label="Onay notu" />
      <div className="approval-actions"><button className="button button-light" onClick={() => void decide(false)}>Reddet</button><button className="button button-primary" onClick={() => void decide(true)}>İşi onayla ✓</button></div>
    </>}
  </div>
}

function ServiceRatingModal({ order, close, act, onSaved }: { order: any; close: () => void; act: Act; onSaved: () => Promise<void> | void }) {
  const [score, setScore] = useState(0)
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!score || busy) return
    setBusy(true)
    const saved = await act(() => api(`/portal/work-orders/${order.id}/rating`, json({ score, comment: comment.trim() || null })), 'Değerlendirmeniz için teşekkürler.')
    setBusy(false)
    if (saved) await onSaved()
  }
  return <Modal title="Servisi değerlendir" close={close}><form className="modal-form" onSubmit={e => void submit(e)}>
    <div className="part-summary"><b>{order.shop} · {order.number}</b><span>{order.plate}</span></div>
    <div className="rating-picker"><span className="field-label">Puanınız</span><div>{[1, 2, 3, 4, 5].map(value => <button type="button" key={value} className={`rating-star${value <= score ? ' selected' : ''}`} aria-label={`${value} yıldız`} onClick={() => setScore(value)}>★</button>)}</div></div>
    <label>Yorum <span className="optional">İsteğe bağlı</span><textarea rows={3} maxLength={1000} value={comment} onChange={e => setComment(e.target.value)} placeholder="İşçilik, iletişim veya süre hakkında düşünceleriniz" /></label>
    <div className="modal-actions"><button type="button" className="button button-light" onClick={close}>Vazgeç</button><button className="button button-primary" disabled={!score || busy}>{busy ? 'Gönderiliyor…' : 'Değerlendirmeyi gönder'}</button></div>
  </form></Modal>
}
