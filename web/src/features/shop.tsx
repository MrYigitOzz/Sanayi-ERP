import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowLeftRight, Bell, CalendarDays, CarFront, ChartColumn, Check, ClipboardCheck, ClipboardList, CreditCard, Download, Gauge, Package, Plus, RotateCcw, ScanLine, Search, Settings, Upload, UserRound, Users, Wallet, Wrench, X } from 'lucide-react'
import { API, api, csrfHeaders, json } from '../lib/api'
import { randomId } from '../lib/ids'
import { cycleUnit, date, dateOnly, greetingForNow, inDaysInput, isPackageUnit, localDateInput, money, partDisplayName, partMeta, partOptionLabel, planAllows, qty } from '../lib/format'
import { appointmentWeekdays, documentCategoryLabels, jobTitleLabels, planFeatureLabels, roleLabels, statusLabels } from '../lib/labels'
import { navForSession } from '../lib/navigation'
import type { Act, ConfirmRequest } from '../lib/feedback'
import type { Session } from '../lib/types'
import { ConfirmModal, CopyButton, Empty, LoadAlert, Modal, PageHeading, StatCard, StepperInput } from '../components/ui'
import { ComingSoon, TeamRoleSelect } from '../components/forms'
import { DataImportPage } from './DataImportPage'
import { BranchModal, BranchesPanel, MemberBranchesModal } from './branches'
import { StockTransferModal } from './stockTransfers'
import { LaborServicesModal } from './laborServices'
import { SupportPage } from './support'
import { printCashDayReport } from './cashDayReport'
import MaintenancePanel from './MaintenancePanel'
import GlobalSearch from './GlobalSearch'
import { AppointmentAgenda, AppointmentModal, AppointmentSettingsModal, AppointmentTable, AppointmentWeekCalendar, startOfWeek } from './appointments'
import { CustomerModal, CustomerPrivacyModal, PortalInviteModal, SharedHistoryModal, VehicleListPanel } from './customers'
import { PartCardModal, PurchaseOrderModal, StockModal, StockReceiptModal, SupplierManagerModal } from './inventory'
import { ChangePlanModal } from './platform'
import { InstantIntakeModal, OrderTable, QuickIntakeModal, TemplateManagerModal } from './workOrders'
import { OrderDetailModal } from './orderDetail'

export function ShopPage({ view, refreshKey, act, session, onSession }: { view: string; refreshKey: number; act: Act; session: Session; onSession: (session: Session) => void }) {
  const [dashboard, setDashboard] = useState<any>(null)
  const [orders, setOrders] = useState<any[]>([])
  const [customers, setCustomers] = useState<any[]>([])
  const [vehicles, setVehicles] = useState<any[]>([])
  const [parts, setParts] = useState<any[]>([])
  const [suppliers, setSuppliers] = useState<any[]>([])
  const [purchaseSuggestions, setPurchaseSuggestions] = useState<any>(null)
  const [purchasePrefill, setPurchasePrefill] = useState<any>(null)
  const [appointments, setAppointments] = useState<any[]>([])
  const [appointmentView, setAppointmentView] = useState<'agenda' | 'week'>('agenda')
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()))
  const [followUps, setFollowUps] = useState<any[]>([])
  const [ratings, setRatings] = useState<any[]>([])
  const [quickPlate, setQuickPlate] = useState('')
  const [quickBusy, setQuickBusy] = useState(false)
  const [cash, setCash] = useState<any[]>([])
  const [dayClose, setDayClose] = useState<any>(null)
  const [dayClosings, setDayClosings] = useState<any[]>([])
  const [report, setReport] = useState<any>(null)
  const [reportFrom, setReportFrom] = useState(() => { const now = new Date(); return localDateInput(new Date(now.getFullYear(), now.getMonth(), 1)) })
  const [reportTo, setReportTo] = useState(() => localDateInput())
  const [exportBusy, setExportBusy] = useState(false)
  const [closingDate, setClosingDate] = useState(() => localDateInput())
  const [countedCash, setCountedCash] = useState('')
  const [closingNote, setClosingNote] = useState('')
  const [notifications, setNotifications] = useState<any[]>([])
  const [notificationChannel, setNotificationChannel] = useState('')
  const [notificationStatus, setNotificationStatus] = useState('')
  const [reminderSettings, setReminderSettings] = useState<any>(null)
  const [reminderBusy, setReminderBusy] = useState(false)
  const [billing, setBilling] = useState<any>(null)
  const [team, setTeam] = useState<any[]>([])
  const [branches, setBranches] = useState<any[]>([])
  const [technicians, setTechnicians] = useState<any[]>([])
  const [teamInvite, setTeamInvite] = useState<any>(null)
  const [greeting, setGreeting] = useState(() => greetingForNow())
  const [modal, setModal] = useState('')
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null)
  const [selectedOrder, setSelectedOrder] = useState<any>(null)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [loadError, setLoadError] = useState('')
  const [loadingData, setLoadingData] = useState(false)
  const [listLimits, setListLimits] = useState({ orders: 100, customers: 100, vehicles: 100, parts: 100 })
  const loadMore = (key: keyof typeof listLimits) => setListLimits(current => ({ ...current, [key]: current[key] + 100 }))
  const intakeUploads = useRef(new Map<string, { orderId: string; uploadedFiles: Set<string> }>())
  const canFinance = ['Owner', 'Manager', 'Accountant'].includes(session.membershipRole || '')
  const canManagePrivacy = ['Owner', 'Manager'].includes(session.membershipRole || '')
  const canChangePlan = ['Owner', 'Manager'].includes(session.membershipRole || '')
  const canUseFinance = canFinance && planAllows(session, 'finance')
  const canUseInventory = planAllows(session, 'inventory')
  const canUseTeam = planAllows(session, 'team')
  const canUseAppointments = planAllows(session, 'appointments')
  const canUsePortal = planAllows(session, 'portal')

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
        const requests: Promise<any>[] = [api('/dashboard'), api(`/work-orders?take=${listLimits.orders}`), api(`/customers?take=${listLimits.customers}`), api(`/vehicles?take=${listLimits.vehicles}`)]
        if (canUseInventory) requests.push(api(`${canFinance ? '/inventory' : '/inventory/catalog'}?take=${listLimits.parts}`))
        if (canUseTeam) requests.push(api('/team/technicians'))
        requests.push(api('/maintenance/follow-ups'))
        requests.push(api('/ratings?take=6'))
        const results = await Promise.allSettled(requests)
        record(results[0], 'Ana sayfa özeti yüklenemedi.', setDashboard); record(results[1], 'İş emirleri yüklenemedi.', setOrders)
        record(results[2], 'Müşteriler yüklenemedi.', setCustomers); record(results[3], 'Araçlar yüklenemedi.', setVehicles)
        let index = 4
        if (canUseInventory) record(results[index++], 'Parça listesi yüklenemedi.', setParts); else setParts([])
        if (canUseTeam) record(results[index++], 'Usta listesi yüklenemedi; diğer kayıtlar kullanılabilir.', setTechnicians); else setTechnicians([])
        record(results[index], 'Bakım hatırlatmaları yüklenemedi.', setFollowUps)
        record(results[index + 1], 'Değerlendirmeler yüklenemedi.', setRatings)
      }
      if (view === 'orders') {
        const orderQuery = new URLSearchParams({ take: String(listLimits.orders) })
        if (search) orderQuery.set('q', search)
        if (statusFilter) orderQuery.set('status', statusFilter)
        const requests: Promise<any>[] = [api(`/work-orders?${orderQuery}`), api(`/customers?take=${listLimits.customers}`), api(`/vehicles?take=${listLimits.vehicles}`)]
        if (canUseInventory) requests.push(api(`${canFinance ? '/inventory' : '/inventory/catalog'}?take=${listLimits.parts}`))
        if (canUseTeam) requests.push(api('/team/technicians'))
        const results = await Promise.allSettled(requests)
        record(results[0], 'İş emirleri yüklenemedi.', setOrders); record(results[1], 'Müşteriler yüklenemedi.', setCustomers)
        record(results[2], 'Araçlar yüklenemedi.', setVehicles)
        let index = 3
        if (canUseInventory) record(results[index++], 'Parça listesi yüklenemedi.', setParts); else setParts([])
        if (canUseTeam) record(results[index], 'Usta listesi yüklenemedi; müşteri ve araç kayıtları kullanılabilir.', setTechnicians); else setTechnicians([])
      }
      if (view === 'customers') {
        const customerQuery = new URLSearchParams({ take: String(listLimits.customers) })
        const vehicleQuery = new URLSearchParams({ take: String(listLimits.vehicles) })
        if (search) { customerQuery.set('q', search); vehicleQuery.set('q', search) }
        const results = await Promise.allSettled([api(`/customers?${customerQuery}`), api(`/vehicles?${vehicleQuery}`)])
        record(results[0], 'Müşteri listesi yüklenemedi.', setCustomers); record(results[1], 'Araç listesi yüklenemedi.', setVehicles)
      }
      if (view === 'inventory') {
        const inventoryQuery = new URLSearchParams({ take: String(listLimits.parts) })
        if (search) inventoryQuery.set('q', search)
        const results = await Promise.allSettled([api(`/inventory?${inventoryQuery}`), api('/inventory/suppliers'), api('/inventory/purchase-suggestions'), api('/branches')])
        record(results[0], 'Stok listesi yüklenemedi.', setParts)
        record(results[1], 'Tedarikçi listesi yüklenemedi.', setSuppliers)
        record(results[2], 'Satın alma önerileri yüklenemedi.', setPurchaseSuggestions)
        record(results[3], 'Şube listesi yüklenemedi.', setBranches)
      }
      if (view === 'appointments') {
        const results = await Promise.allSettled([api('/appointments'), api(`/customers?take=${listLimits.customers}`), api(`/vehicles?take=${listLimits.vehicles}`)])
        record(results[0], 'Randevular yüklenemedi.', setAppointments); record(results[1], 'Müşteriler yüklenemedi.', setCustomers); record(results[2], 'Araçlar yüklenemedi.', setVehicles)
      }
      if (view === 'finance') {
        const results = await Promise.allSettled([api('/cash-entries'), api(`/cash-entries/day-close?date=${closingDate}`), api('/cash-entries/day-closings?take=8')])
        record(results[0], 'Gelir ve gider kayıtları yüklenemedi.', setCash)
        record(results[1], 'Gün sonu özeti yüklenemedi.', setDayClose)
        record(results[2], 'Kapanış geçmişi yüklenemedi.', setDayClosings)
      }
      if (view === 'billing') record(await Promise.allSettled([api('/billing')]).then(x => x[0]), 'Abonelik bilgisi yüklenemedi.', setBilling)
      if (view === 'team') {
        const results = await Promise.allSettled([api('/team'), api('/branches')])
        record(results[0], 'Ekip bilgileri yüklenemedi.', setTeam)
        record(results[1], 'Şube listesi yüklenemedi.', setBranches)
      }
      if (view === 'reports') record(await Promise.allSettled([api(`/reports/summary?from=${reportFrom}&to=${reportTo}`)]).then(x => x[0]), 'Rapor verileri yüklenemedi.', setReport)
      if (view === 'notifications') {
        const query = new URLSearchParams()
        if (notificationChannel) query.set('channel', notificationChannel)
        if (notificationStatus) query.set('status', notificationStatus)
        const results = await Promise.allSettled([api(`/notifications?${query}`), api('/notifications/settings')])
        record(results[0], 'Bildirim kayıtları yüklenemedi.', setNotifications)
        record(results[1], 'Hatırlatma ayarları yüklenemedi.', setReminderSettings)
      }
      setLoadError(failures.join(' '))
    } finally { setLoadingData(false) }
  }, [view, search, statusFilter, listLimits, canFinance, canUseInventory, canUseTeam, closingDate, reportFrom, reportTo, notificationChannel, notificationStatus])
  useEffect(() => { void load() }, [load, refreshKey])
  useEffect(() => {
    const tick = () => setGreeting(greetingForNow())
    const timer = window.setInterval(tick, 60000)
    return () => window.clearInterval(timer)
  }, [])

  const changeReportFrom = (value: string) => { setReportFrom(value); if (value > reportTo) setReportTo(value) }
  const changeReportTo = (value: string) => { setReportTo(value); if (value < reportFrom) setReportFrom(value) }
  const applyReportPreset = (from: string, to: string) => { setReportFrom(from); setReportTo(to) }
  const exportReport = async () => {
    setExportBusy(true)
    try {
      await act(async () => {
        const response = await fetch(`${API}/reports/export?from=${reportFrom}&to=${reportTo}`, { credentials: 'include', cache: 'no-store' })
        if (!response.ok) throw new Error('Rapor dosyası indirilemedi; oturumunuzu yenileyip tekrar deneyin.')
        const blob = await response.blob()
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = `raporlar-${reportFrom}_${reportTo}.csv`
        document.body.appendChild(link)
        link.click()
        link.remove()
        URL.revokeObjectURL(url)
      }, 'Rapor indirildi (Excel uyumlu CSV).')
    } finally { setExportBusy(false) }
  }

  const createOrder = async (e: FormEvent<HTMLFormElement>, idempotencyKey: string) => {    e.preventDefault()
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
      const response = await fetch(`${API}/work-orders/${created.id}/documents?${query}`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': file.type, ...csrfHeaders('POST') }, body: file })
      if (!response.ok) throw new Error(`İş emri açıldı ancak ${file.name} fotoğrafı yüklenemedi.`)
      uploadState.uploadedFiles.add(fileKey)
    }
    intakeUploads.current.delete(idempotencyKey)
    setModal('')
  }
  const openOrder = async (id: string) => { try { const [detail, documents] = await Promise.all([api(`/work-orders/${id}`), api(`/work-orders/${id}/documents`)]); setSelectedOrder({ ...detail, documents }); setModal('order') } catch (e) { await act(async () => { throw e }) } }
  const searchGlobal = useCallback((query: string) => api(`/search?q=${encodeURIComponent(query)}`), [])
  const globalSearch = <GlobalSearch
    navItems={navForSession(session).map(item => ({ key: item.key, label: item.label }))}
    onNavigate={(key, term) => { setSearch(term || ''); window.location.hash = key }}
    onOpenOrder={id => void openOrder(id)}
    onSearch={searchGlobal}
  />
  const applyOrderUpdate = (detail: any) => {
    setSelectedOrder((current: any) => current ? { ...current, ...detail, documents: current.documents || [] } : current)
    setOrders((current: any[]) => current.map(order => order.id === detail.id
      ? { ...order, status: detail.status, total: (detail.lines || []).reduce((sum: number, line: any) => sum + line.quantity * line.unitPrice, 0), assignedUserId: detail.assignedUserId, mileage: detail.mileage }
      : order))
  }
  const quickIntakeByPlate = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const plate = quickPlate.trim()
    if (!plate || quickBusy) return
    setQuickBusy(true)
    try {
      let created: any = null
      const saved = await act(async () => { created = await api('/work-orders/quick-intake', json({ plate, createClaimLink: false })) }, `${plate.toLocaleUpperCase('tr-TR')} için iş emri açıldı.`)
      if (saved) {
        setQuickPlate('')
        await load()
        if (created?.id) void openOrder(created.id)
      }
    } finally { setQuickBusy(false) }
  }
  const changeStatus = async (status: string, note?: string, paymentMethod?: string, warrantyMonths?: number | null, warrantyKmLimit?: number | null) => {
    if (!selectedOrder) return
    const success = status === 'Delivered' ? 'Araç teslim edildi; iş tutarı gelir kayıtlarına işlendi.' : status === 'AwaitingApproval' ? 'Teklif müşteri onayına gönderildi.' : 'İş emri durumu güncellendi.'
    const changed = await act(() => api(`/work-orders/${selectedOrder.id}/status`, json({ status, note, paymentMethod, warrantyMonths, warrantyKmLimit })), success)
    if (!changed) return
    const [detail, documents] = await Promise.all([api(`/work-orders/${selectedOrder.id}`), api(`/work-orders/${selectedOrder.id}/documents`)])
    setSelectedOrder({ ...detail, documents })
    void load()
  }
  const handleAppointment = async (appointment: any) => {
    if (appointment.workOrderId) { await openOrder(appointment.workOrderId); return }
    await act(async () => {
      const created = await api<any>(`/appointments/${appointment.id}/convert-to-work-order`, { method: 'POST' })
      await load()
      if (created?.id) await openOrder(created.id)
    }, 'Randevu iş emrine dönüştürüldü.')
  }
  const saveBranch = async (payload: any) => {
    const editing = modal.startsWith('branch:') ? branches.find(branch => branch.id === modal.slice('branch:'.length)) : null
    const saved = editing
      ? await act(() => api(`/branches/${editing.id}`, { method: 'PUT', body: JSON.stringify(payload) }), 'Şube güncellendi.')
      : await act(() => api('/branches', json(payload)), 'Şube oluşturuldu.')
    if (!saved) return false
    setModal('')
    await load()
    const me = await api<Session>('/me').catch(() => null)
    if (me) onSession(me)
    return true
  }
  const closeDay = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const saved = await act(() => api('/cash-entries/day-close', json({ date: closingDate, countedCash: Number(countedCash), note: closingNote.trim() || null })), 'Gün sonu kapanışı kaydedildi.')
    if (saved) { setCountedCash(''); setClosingNote(''); await load() }
  }
  const reopenDay = async (closing: any) => {
    if (await act(() => api(`/cash-entries/day-close/${closing.id}`, { method: 'DELETE' }), 'Gün sonu kapanışı yeniden açıldı.')) await load()
  }
  const printDayReport = async () => {
    if (!dayClose) return
    await act(async () => {
      const profile = await api<any>('/account/profile')
      printCashDayReport({
        report: dayClose,
        business: {
          name: profile.businessName, phone: profile.businessPhone, city: profile.businessCity,
          district: profile.businessDistrict, address: profile.businessAddress, postalCode: profile.businessPostalCode
        }
      })
    })
  }
  const retryNotification = async (item: any) => {
    if (await act(() => api(`/notifications/${item.channel}/${item.id}/retry`, { method: 'POST' }), 'Bildirim yeniden kuyruğa alındı.')) await load()
  }
  const saveReminderSettings = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (reminderBusy) return
    const form = new FormData(event.currentTarget)
    setReminderBusy(true)
    const saved = await act(() => api('/notifications/settings', {
      method: 'PUT',
      body: JSON.stringify({
        maintenanceLeadDays: Number(form.get('maintenanceDays')),
        maintenanceLeadKm: Number(form.get('maintenanceKm')),
        appointmentHours: Number(form.get('appointmentHours')),
        maintenanceEmail: form.get('maintenanceEmail') === 'on',
        maintenanceSms: form.get('maintenanceSms') === 'on',
        appointmentEmail: form.get('appointmentEmail') === 'on',
        appointmentSms: form.get('appointmentSms') === 'on'
      })
    }), 'Hatırlatma ayarları kaydedildi.')
    setReminderBusy(false)
    if (saved) await load()
  }
  const visibleOrders = statusFilter ? orders.filter(order => order.status === statusFilter) : orders
  const now = Date.now()
  const isUpcomingAppointment = (appointment: any) => new Date(appointment.startsAt).getTime() >= now && appointment.status !== 'Cancelled' && appointment.status !== 'NoShow'
  const upcomingAppointments = appointments.filter(isUpcomingAppointment).sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime())
  const pastAppointments = appointments.filter(appointment => !isUpcomingAppointment(appointment)).sort((a, b) => new Date(b.startsAt).getTime() - new Date(a.startsAt).getTime())
  const todayAppointmentCount = upcomingAppointments.filter(appointment => new Date(appointment.startsAt).toDateString() === new Date().toDateString()).length
  const weekLimit = new Date(); weekLimit.setDate(weekLimit.getDate() + 7)
  const weekAppointmentCount = upcomingAppointments.filter(appointment => new Date(appointment.startsAt) < weekLimit).length
  const nextAppointment = upcomingAppointments[0]
  const purchaseItems: any[] = purchaseSuggestions?.items || []
  const purchaseOrderText = purchaseItems.map(item => `${item.supplierName || 'Tedarikçi atanmadı'}: ${item.name}${item.size ? ` (${item.size})` : ''} · ${item.suggestedQuantity} ${item.unit || 'adet'}`).join('\n')
  const purchaseGroups = purchaseItems.reduce((groups: any[], item) => {
    const key = item.supplierId || 'none'
    let group = groups.find(x => x.key === key)
    if (!group) { group = { key, label: item.supplierName || 'Tedarikçi atanmadı', items: [], total: 0 }; groups.push(group) }
    group.items.push(item)
    group.total += item.estimatedCost
    return groups
  }, [])
  const reportToday = new Date()
  const reportPresets = [
    { key: 'month', label: 'Bu ay', from: localDateInput(new Date(reportToday.getFullYear(), reportToday.getMonth(), 1)), to: localDateInput(reportToday) },
    { key: 'prev', label: 'Geçen ay', from: localDateInput(new Date(reportToday.getFullYear(), reportToday.getMonth() - 1, 1)), to: localDateInput(new Date(reportToday.getFullYear(), reportToday.getMonth(), 0)) },
    { key: 'quarter', label: 'Son 3 ay', from: localDateInput(new Date(reportToday.getFullYear(), reportToday.getMonth() - 2, 1)), to: localDateInput(reportToday) },
    { key: 'year', label: 'Bu yıl', from: localDateInput(new Date(reportToday.getFullYear(), 0, 1)), to: localDateInput(reportToday) },
  ]
  const reportActivePreset = reportPresets.find(preset => preset.from === reportFrom && preset.to === reportTo)?.key
  const reportMonths: any[] = report?.monthly || []
  const reportMax = Math.max(1, ...reportMonths.map((month: any) => Math.max(Number(month.income) || 0, Number(month.expense) || 0)))
  const reportTotals = report?.totals
  const orderDetailModal = modal === 'order' && selectedOrder
    ? <OrderDetailModal order={selectedOrder} close={() => setModal('')} changeStatus={changeStatus} act={act} session={session} parts={parts} technicians={technicians} onPartUsed={(partId, quantity) => setParts(old => old.map(part => part.id === partId ? { ...part, quantityOnHand: Math.max(0, Number(part.quantityOnHand) - quantity) } : part))} onOrderUpdated={applyOrderUpdate} onStockRefresh={() => { if (canUseInventory) void api(canFinance ? '/inventory' : '/inventory/catalog').then(setParts).catch(() => undefined) }} />
    : null

  if (view === 'overview') return <>{globalSearch}
    <PageHeading eyebrow={new Intl.DateTimeFormat('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date()).toLocaleUpperCase('tr-TR')} title={greeting} description="Servisinizde bugün olup bitenlere hızlıca göz atın." action={<button className="button button-primary" onClick={() => setModal('new-order')}><b>＋</b> Yeni iş emri</button>} />
    <LoadAlert message={loadError} busy={loadingData} retry={() => void load()} />
    <div className="stats-grid"><StatCard label="Açık iş emri" value={dashboard?.openOrders ?? '—'} delta="Servisteki araçlar" icon="▤" tone="blue" /><StatCard label="Onay bekliyor" value={dashboard?.awaitingApproval ?? '—'} delta="Müşteri yanıtı gerekli" icon="◷" tone="amber" /><StatCard label="Bugün tamamlanan" value={dashboard?.completedToday ?? '—'} delta="Teslime hazır" icon="✓" tone="green" />{canUseFinance ? <StatCard label="Bu ay tahsilat" value={dashboard?.monthIncome == null ? '—' : money(dashboard.monthIncome)} delta="Kayıtlı gelir" icon="₺" tone="purple" /> : <StatCard label="Kayıtlı müşteri" value={customers.length} delta="Müşteri ve araç kartları" icon="♙" tone="purple" />}</div>
    <div className="dashboard-grid"><div className="panel orders-panel"><div className="panel-head"><div><h2>Son iş emirleri</h2><p>Servis akışındaki güncel işler</p></div><button className="text-button" onClick={() => window.location.hash = '#orders'}>Tümünü gör <span>→</span></button></div><OrderTable orders={orders.slice(0, 6)} onOpen={id => void openOrder(id)} compact /><div className="panel-foot"><span>{orders.length} kayıt gösteriliyor</span><button className="text-button" onClick={() => setModal('new-order')}>＋ İş emri oluştur</button></div></div>
      {canUseAppointments ? <div className="panel side-panel"><div className="panel-head"><div><h2>Yaklaşan randevular</h2><p>Bugün ve sıradaki servisler</p></div><button className="text-button" onClick={() => window.location.hash = '#appointments'}>Tümünü gör</button></div>{dashboard?.nextAppointments?.length ? <div className="appointment-mini-list">{dashboard.nextAppointments.map((a: any) => { const startsAt = new Date(a.startsAt); return <div className="appointment-mini" key={a.id}><div className="date-chip"><b>{startsAt.getDate()}</b><small>{new Intl.DateTimeFormat('tr-TR', { month: 'short' }).format(startsAt)}</small></div><div><b>{a.name}</b><small>{new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' }).format(startsAt)}{a.plate ? ` · ${a.plate}` : ''} · {a.reason}</small></div><span className="mini-arrow">›</span></div> })}</div> : <div className="appointment-side-empty"><span><CalendarDays size={18} /></span><b>Yaklaşan randevu yok</b><small>İlk randevuyu oluşturarak servis takvimini başlatın.</small><button type="button" className="text-button" onClick={() => setModal('new-appointment')}>＋ Randevu oluştur</button></div>}<button className="button button-light button-wide" onClick={() => window.location.hash = '#appointments'}>Randevu takvimine git <span>→</span></button></div>
        : <div className="panel side-panel appointment-upsell">
          <div className="appointment-upsell-top"><span className="appointment-upsell-icon"><CalendarDays size={19} /></span><span className="appointment-plan-tag">PROFESYONEL</span></div>
          <h2>Randevu yönetimi</h2>
          <p>Takviminizi açın, müsait saatleri paylaşın; araç sahibi talepleri otomatik onaylansın.</p>
          <div className="appointment-preview"><span className="appointment-preview-date"><b>18</b><small>Ara</small></span><div className="appointment-preview-lines"><span /><span /><span /></div><span className="appointment-preview-chip">09:30</span></div>
          <ul className="appointment-upsell-list"><li><Check size={13} /> Haftalık randevu takvimi</li><li><Check size={13} /> Otomatik müsaitlik kontrolü</li><li><Check size={13} /> Araç sahibi randevu talepleri</li></ul>
          <button className="button button-primary button-wide" onClick={() => window.location.hash = '#billing'}>Planı yükselt <span>→</span></button>
          <small className="appointment-upsell-note">Başlangıç planında kapalı</small>
        </div>}</div>
    <MaintenancePanel rows={followUps} onOpenOrder={id => void openOrder(id)} />
    <section className="panel ratings-panel">
      <div className="panel-head"><div><h2>Müşteri değerlendirmeleri</h2><p>Son geri bildirimler · ortalama {dashboard?.ratingAverage != null ? `${dashboard.ratingAverage} / 5` : 'henüz yok'}{dashboard?.ratingCount ? ` (${dashboard.ratingCount})` : ''}</p></div><span className="count-pill">{ratings.length}</span></div>
      {ratings.length ? <div className="ratings-list">{ratings.map(rating => <div className={`rating-row rating-${rating.score >= 4 ? 'good' : rating.score >= 3 ? 'mid' : 'low'}`} key={rating.id}>
        <span className="rating-stars">{'★'.repeat(rating.score)}{'☆'.repeat(5 - rating.score)}</span>
        <div className="rating-copy"><b>{rating.customerName || 'Müşteri'}{rating.plate ? ` · ${rating.plate}` : ''}</b><small>{rating.number} · {date(rating.createdAt)}</small>{rating.comment && <p>{rating.comment}</p>}</div>
      </div>)}</div> : <div className="ratings-empty">Henüz değerlendirme yok. Araç sahibi teslim sonrası portalden puan verebilir.</div>}
    </section>
    <div className="panel quick-panel"><div className="panel-head"><div><h2>Hızlı işlemler</h2><p>Sık kullanılan servis adımları</p></div></div><div className="quick-actions"><button onClick={() => setModal('instant-intake')}><span className="quick-icon quick-blue"><CarFront size={19} /></span><b>Plaka ile hızlı kabul</b><small>Tek alan: plaka. İş emri anında açılır</small></button><button onClick={() => setModal('new-customer')}><span className="quick-icon quick-green"><UserRound size={18} /></span><b>Müşteri ekle</b><small>Müşteri ve araç kartı oluşturun</small></button>{canUseInventory && canFinance && <button onClick={() => setModal('receipt')}><span className="quick-icon quick-purple"><Package size={18} /></span><b>Mal kabulü</b><small>Barkodla stok girişini hızlandırın</small></button>}{canUseAppointments && <button onClick={() => setModal('new-appointment')}><span className="quick-icon quick-orange"><CalendarDays size={18} /></span><b>Randevu planla</b><small>Servis takvimini düzenleyin</small></button>}</div></div>
    {modal === 'new-order' && <QuickIntakeModal close={() => setModal('')} customers={customers} vehicles={vehicles} parts={parts} technicians={technicians} canOverrideMileage={['Owner', 'Manager'].includes(session.membershipRole || '')} canUseInventory={canUseInventory} autoAssignee={session.maxUsers === 1 ? { userId: session.userId, displayName: session.displayName } : null} onSubmit={async (e, key) => { let succeeded = false; await act(async () => { await createOrder(e, key); succeeded = true }, 'Araç kabulü ve iş emri oluşturuldu.'); return succeeded }} />}
    {modal === 'instant-intake' && <InstantIntakeModal close={() => setModal('')} act={act} onCreated={() => void load()} vehicles={vehicles} customers={customers} />}
    {modal === 'new-customer' && <CustomerModal close={() => setModal('')} onSubmit={async payload => { if (await act(() => api('/customers', json(payload)), payload.plate ? 'Müşteri ve araç kaydedildi.' : 'Müşteri kaydedildi.')) setModal('') }} />}
    {modal === 'new-part' && <PartCardModal close={() => setModal('')} onSubmit={async payload => { await api('/inventory', json(payload)); await act(async () => undefined, 'Stok kartı oluşturuldu.'); setModal('') }} />}
    {modal === 'new-appointment' && <AppointmentModal close={() => setModal('')} customers={customers} vehicles={vehicles} onSubmit={async payload => { const saved = await act(() => api('/appointments', json(payload)), 'Randevu oluşturuldu.'); if (saved) setModal(''); return saved }} />}
    {modal === 'receipt' && <StockReceiptModal parts={parts} close={() => setModal('')} onSubmit={async payload => { await api('/inventory/receipts', json(payload)); setModal(''); await act(async () => { await load() }, 'Mal kabulü kaydedildi.') }} />}
    {orderDetailModal}
  </>

  if (view === 'orders') return <>{globalSearch}
    <PageHeading eyebrow="SERVİS OPERASYONU" title="İş emirleri" description="Araç kabulünden teslimata kadar tüm servis işlerini yönetin." action={<div className="heading-actions"><button className="button button-light" onClick={() => setModal('templates')}><Wrench size={17} /> Bakım şablonları</button><button className="button button-primary" onClick={() => setModal('new-order')}>＋ Yeni iş emri</button></div>} />
    <LoadAlert message={loadError} busy={loadingData} retry={() => void load()} />
    <section className="panel quick-intake-panel">
      <div className="quick-intake-copy"><span className="quick-intake-icon"><CarFront size={20} /></span><div><b>Plaka ile hızlı kabul</b><small>Plakayı yazıp Enter'a basın; iş emri anında açılır. Müşteri bilgileri sonra tamamlanabilir.</small></div></div>
      <form className="quick-plate-form" onSubmit={e => void quickIntakeByPlate(e)}>
        <input value={quickPlate} onChange={e => setQuickPlate(e.target.value.toLocaleUpperCase('tr-TR'))} placeholder="34 ABC 123" aria-label="Hızlı kabul plakası" list="quick-intake-plates" autoComplete="off" />
        <datalist id="quick-intake-plates">{vehicles.slice(0, 200).map(v => <option key={v.id} value={v.plate}>{`${v.make || ''} ${v.model || ''}`.trim()}</option>)}</datalist>
        <button className="button button-primary" disabled={quickBusy || !quickPlate.trim()}>{quickBusy ? 'Açılıyor…' : 'Kabul et'}</button>
      </form>
    </section>
    <section className="panel quick-intake-panel search-panel">
      <div className="quick-intake-copy"><span className="quick-intake-icon"><Search size={19} /></span><div><b>İş emirlerinde ara</b><small>İş emri numarası, müşteri adı, telefon veya plaka ile arayın.</small></div></div>
      <div className="search-form">
        <div className="search-input"><Search size={16} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Örn. Mert Kara, 34 ABC 123 veya IS-261130-0014" aria-label="İş emri, müşteri veya plaka ara" />{search && <button type="button" className="search-clear" onClick={() => setSearch('')} aria-label="Aramayı temizle"><X size={13} /></button>}</div>
        <label className="filter-select"><span>Durum</span><select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} aria-label="Durum filtresi"><option value="">Tümü</option>{Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <button type="button" className="button button-light" onClick={() => void load()} disabled={loadingData}>↻ Yenile</button>
      </div>
    </section>
    <div className="panel table-panel"><div className="panel-head"><div><h2>Tüm işler <span className="count-pill">{visibleOrders.length}</span></h2><p>{search ? `“${search}” araması · ${visibleOrders.length} sonuç` : statusFilter ? `${statusLabels[statusFilter] || statusFilter} durumundaki işler` : 'En son güncellenenler üstte'}</p></div></div><OrderTable orders={visibleOrders} onOpen={id => void openOrder(id)} emptyTitle={search ? 'Aramanızla eşleşen iş emri yok' : statusFilter ? 'Bu durumda iş emri yok' : 'Gösterilecek iş emri yok'} emptyBody={search ? `“${search}” için müşteri adı, telefon, plaka veya iş emri numarasıyla sonuç bulunamadı.` : statusFilter ? 'Farklı bir durum filtresi seçerek tekrar deneyin.' : 'Yeni bir iş emri oluşturarak servis akışını başlatın.'} />{orders.length >= listLimits.orders && <div className="panel-foot"><span>{orders.length} kayıt gösteriliyor</span><button type="button" className="text-button" disabled={loadingData} onClick={() => loadMore('orders')}>{loadingData ? 'Yükleniyor…' : 'Daha fazla yükle'}</button></div>}</div>
    {modal === 'new-order' && <QuickIntakeModal close={() => setModal('')} customers={customers} vehicles={vehicles} parts={parts} technicians={technicians} canOverrideMileage={['Owner', 'Manager'].includes(session.membershipRole || '')} canUseInventory={canUseInventory} autoAssignee={session.maxUsers === 1 ? { userId: session.userId, displayName: session.displayName } : null} onSubmit={async (e, key) => { let succeeded = false; await act(async () => { await createOrder(e, key); succeeded = true }, 'Araç kabulü ve iş emri oluşturuldu.'); return succeeded }} />}
    {modal === 'instant-intake' && <InstantIntakeModal close={() => setModal('')} act={act} onCreated={() => void load()} vehicles={vehicles} customers={customers} />}
    {modal === 'templates' && <TemplateManagerModal close={() => setModal('')} act={act} canUseInventory={canUseInventory} canManage={['Owner', 'Manager'].includes(session.membershipRole || '')} parts={parts} />}
    {orderDetailModal}
  </>

  if (view === 'customers') return <>{globalSearch}
    <PageHeading eyebrow="MÜŞTERİ & ARAÇ KAYITLARI" title="Müşteri ve araçlar" description="Müşteri ilişkilerinizi ve servis verdiğiniz araçları tek yerde tutun." action={<button className="button button-primary" onClick={() => setModal('customer')}>＋ Müşteri ekle</button>} />
    <LoadAlert message={loadError} busy={loadingData} retry={() => void load()} />
    <div className="toolbar"><div className="search-box"><span>⌕</span><input value={search} onChange={e => setSearch(e.target.value)} placeholder="İsim, telefon veya plaka ara" /></div><span className="toolbar-count">{customers.length} müşteri · {vehicles.length} araç</span></div>
    <div className="panel table-panel"><div className="panel-head"><div><h2>Müşteri listesi <span className="count-pill">{customers.length}</span></h2><p>Servisinizde kayıtlı müşteriler</p></div></div>{customers.length ? <div className="table-scroll"><table><thead><tr><th>MÜŞTERİ</th><th>TELEFON</th><th>E-POSTA</th><th>KAYITLI ARAÇLAR</th><th>İŞLEM</th></tr></thead><tbody>{customers.filter(c => !search || `${c.name} ${c.phone} ${c.email} ${vehicles.filter(v => v.customerId === c.id).map(v => v.plate).join(' ')}`.toLowerCase().includes(search.toLowerCase())).map(c => <tr key={c.id}><td><div className="person-cell"><div className="person-avatar">{c.name.slice(0, 1)}</div><div className="stack-cell"><b>{c.name}</b>{c.kind === 'Company' && <small>{[c.taxNumber ? `Vergi no ${c.taxNumber}` : '', c.contactName].filter(Boolean).join(' · ') || 'Firma / filo'}</small>}</div>{c.kind === 'Company' && <span className="customer-kind-chip">Firma</span>}</div></td><td>{c.phone || '—'}</td><td>{c.email || '—'}</td><td>{vehicles.filter(v => v.customerId === c.id).map(v => v.plate).slice(0, 2).join(', ') || '—'}</td><td><div className="row-actions">{c.anonymizedAt ? <span className="privacy-badge">Anonimleştirildi</span> : canManagePrivacy && <><button className="button button-light button-small" onClick={() => setModal(`customer-edit:${c.id}`)}>Düzenle</button><button className="button button-light button-small" onClick={() => setModal(`invite:${c.id}`)}>Portal daveti</button></>}{canManagePrivacy && <button className="button button-light button-small" onClick={() => setModal(`privacy:${c.id}`)}>KVKK</button>}</div></td></tr>)}</tbody></table></div> : <Empty title="Henüz müşteri kaydı yok" body="İlk müşterinizi ekleyerek servis akışını başlatın." />}{customers.length >= listLimits.customers && <div className="panel-foot"><span>{customers.length} müşteri gösteriliyor</span><button type="button" className="text-button" disabled={loadingData} onClick={() => loadMore('customers')}>{loadingData ? 'Yükleniyor…' : 'Daha fazla yükle'}</button></div>}</div>
    <VehicleListPanel vehicles={vehicles.filter(v => !search || `${v.plate} ${v.vin} ${v.make} ${v.model}`.toLowerCase().includes(search.toLowerCase()))} onHistory={id => setModal(`history:${id}`)} />
    {modal === 'customer' && <CustomerModal close={() => setModal('')} onSubmit={async payload => { if (await act(() => api('/customers', json(payload)), payload.plate ? 'Müşteri ve araç kaydedildi.' : 'Müşteri kaydedildi.')) setModal('') }} />}
    {modal.startsWith('customer-edit:') && customers.find(c => c.id === modal.slice('customer-edit:'.length)) && <CustomerModal customer={customers.find(c => c.id === modal.slice('customer-edit:'.length))} close={() => setModal('')} onSubmit={async payload => { if (await act(() => api(`/customers/${modal.slice('customer-edit:'.length)}`, { method: 'PUT', body: JSON.stringify(payload) }), 'Müşteri kartı güncellendi.')) setModal('') }} />}
    {modal.startsWith('invite:') && <PortalInviteModal customer={customers.find(c => c.id === modal.slice(7))} vehicles={vehicles.filter(v => v.customerId === modal.slice(7))} close={() => setModal('')} act={act} />}
    {modal.startsWith('privacy:') && <CustomerPrivacyModal customer={customers.find(c => c.id === modal.slice('privacy:'.length))} close={() => setModal('')} act={act} />}
    {modal.startsWith('history:') && <SharedHistoryModal vehicle={vehicles.find(v => v.id === modal.slice('history:'.length))} close={() => setModal('')} />}
  </>

  if (view === 'inventory') return <>{globalSearch}
    <PageHeading eyebrow="PARÇA & DEPO" title="Stok yönetimi" description="Parça kartlarını, stok seviyelerini ve hareketleri izleyin." action={<div className="heading-actions"><button className="button button-light" onClick={() => setModal('labor')}><Wrench size={17} /> İşçilik</button><button className="button button-light" onClick={() => setModal('transfer')}><ArrowLeftRight size={17} /> Transfer</button><button className="button button-light" onClick={() => { setPurchasePrefill(null); setModal('purchase') }}><ClipboardList size={17} /> Satın alma</button><button className="button button-light" onClick={() => setModal('suppliers')}><Users size={17} /> Tedarikçiler</button><button className="button button-light" onClick={() => setModal('receipt')}><ScanLine size={17} /> Mal kabulü</button><button className="button button-primary" onClick={() => setModal('part')}><Plus size={17} /> Parça ekle</button></div>} />
    <LoadAlert message={loadError} busy={loadingData} retry={() => void load()} />
    <div className="stats-grid stats-three"><StatCard label="Toplam parça kartı" value={parts.length} icon="▧" tone="blue" /><StatCard label="Kritik stok" value={parts.filter(p => p.quantityOnHand <= p.reorderLevel).length} icon="◷" tone="amber" /><StatCard label="Depo değeri" value={money(parts.reduce((sum, p) => sum + p.quantityOnHand * p.costPrice, 0))} icon="₺" tone="purple" /></div>
    {canFinance && purchaseItems.length > 0 && <section className="panel purchase-panel">
      <div className="panel-head"><div><h2>Satın alma önerileri <span className="count-pill">{purchaseSuggestions.itemCount}</span></h2><p>Kritik seviyeye inen parçalar · tahmini {money(purchaseSuggestions.estimatedCost)}</p></div><CopyButton value={purchaseOrderText} label="Sipariş listesini kopyala" copiedLabel="Liste kopyalandı ✓" className="button button-light button-small" /></div>
      <div className="purchase-list">{purchaseGroups.map(group => <div className="purchase-group" key={group.key}>
        <div className="purchase-group-head"><b>{group.label}</b><span className="purchase-group-actions"><small>{group.items.length} kalem · {money(group.total)}</small><button type="button" className="text-button" onClick={() => { setPurchasePrefill({ supplierId: group.key === 'none' ? undefined : group.key, items: group.items.map((item: any) => ({ partId: item.partId, quantity: item.suggestedQuantity, unitCost: item.costPrice })) }); setModal('purchase') }}>Sipariş oluştur →</button></span></div>
        {group.items.map((item: any) => <div className="purchase-row" key={item.partId}>
          <div><b>{item.name}{item.size ? ` · ${item.size}` : ''}</b><small>{item.sku} · stok {qty(item.quantityOnHand)} {item.unit || 'adet'} / kritik {qty(item.reorderLevel)}</small></div>
          <span className="purchase-qty">{item.suggestedQuantity} {item.unit || 'adet'}</span>
          <span className="purchase-cost">{money(item.estimatedCost)}</span>
        </div>)}
      </div>)}</div>
    </section>}
    <div className="toolbar"><div className="search-box"><Search size={17} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Parça adı, boyut, stok kodu veya barkod" /></div><button className="button button-light" onClick={() => void load()}>Yenile</button></div>
    <div className="panel table-panel"><div className="panel-head"><div><h2>Parça listesi</h2><p>Stok miktarı, boyut, ambalaj ve fiyat bilgisi</p></div></div>{parts.length ? <div className="table-scroll"><table><thead><tr><th>STOK KODU</th><th>BARKOD</th><th>PARÇA</th><th>STOK</th><th>ALIŞ</th><th>SATIŞ</th><th>DURUM</th><th></th></tr></thead><tbody>{parts.map(p => <tr key={p.id}><td className="mono">{p.sku}</td><td className="mono">{p.barcode || '—'}</td><td><div className="stack-cell"><b>{p.name}</b>{partMeta(p) && <small>{partMeta(p)}</small>}{p.supplierName && <small className="supplier-hint">Tedarikçi: {p.supplierName}</small>}</div></td><td><div className="stack-cell"><b>{qty(p.quantityOnHand)} {p.unit || 'adet'}</b>{p.unitsPerPackage ? <small>{qty(Number(p.quantityOnHand) * Number(p.unitsPerPackage))} adet</small> : null}</div></td><td>{money(p.costPrice)}</td><td>{money(p.salePrice)}</td><td><span className={`stock-state ${p.quantityOnHand <= p.reorderLevel ? 'stock-low' : 'stock-ok'}`}><i />{p.quantityOnHand <= p.reorderLevel ? 'Stok az' : 'Stokta'}</span></td><td><div className="row-actions"><button className="button button-light button-small" onClick={() => setModal(`part-edit:${p.id}`)}>Düzenle</button><button className="row-more" title="Stok hareketi" aria-label={`${p.name} stok hareketi`} onClick={() => setModal(`adjust:${p.id}`)}>···</button></div></td></tr>)}</tbody></table></div> : <Empty title="Stok kartı bulunamadı" body="İlk parçanızı ekleyerek stok takibine başlayın." />}{parts.length >= listLimits.parts && <div className="panel-foot"><span>{parts.length} parça gösteriliyor</span><button type="button" className="text-button" disabled={loadingData} onClick={() => loadMore('parts')}>{loadingData ? 'Yükleniyor…' : 'Daha fazla yükle'}</button></div>}</div>
    {modal === 'part' && <PartCardModal close={() => setModal('')} suppliers={suppliers} onSubmit={async payload => { await api('/inventory', json(payload)); await act(async () => undefined, 'Stok kartı oluşturuldu.'); setModal('') }} />}
    {modal.startsWith('part-edit:') && parts.find(p => p.id === modal.slice('part-edit:'.length)) && <PartCardModal part={parts.find(p => p.id === modal.slice('part-edit:'.length))} suppliers={suppliers} branches={branches} close={() => setModal('')} onSubmit={async payload => { await api(`/inventory/${modal.slice('part-edit:'.length)}`, { method: 'PUT', body: JSON.stringify(payload) }); await act(async () => undefined, 'Parça kartı güncellendi.'); setModal('') }} />}
    {modal.startsWith('adjust:') && <StockModal part={parts.find(p => p.id === modal.split(':')[1])} close={() => setModal('')} onSubmit={async payload => { if (await act(() => api(`/inventory/${modal.split(':')[1]}/adjustments`, json({ ...payload, idempotencyKey: randomId() })), 'Stok hareketi kaydedildi.')) setModal('') }} />}
    {modal === 'suppliers' && <SupplierManagerModal close={() => setModal('')} act={act} onChanged={() => void load()} />}
    {modal === 'receipt' && <StockReceiptModal parts={parts} close={() => setModal('')} onSubmit={async payload => { await api('/inventory/receipts', json(payload)); setModal(''); await act(async () => { await load() }, 'Mal kabulü kaydedildi.') }} />}
    {modal === 'purchase' && <PurchaseOrderModal close={() => setModal('')} act={act} parts={parts} suppliers={suppliers} prefill={purchasePrefill} canApprove={['Owner', 'Manager'].includes(session.membershipRole || '')} approvalLimit={Number(session.purchaseApprovalLimit || 0)} isOwner={session.membershipRole === 'Owner'} />}
    {modal === 'transfer' && <StockTransferModal close={() => setModal('')} act={act} parts={parts} branches={branches} currentBranchId={session.branchId || session.defaultBranchId || ''} />}
    {modal === 'labor' && <LaborServicesModal close={() => setModal('')} act={act} branches={branches} />}
  </>

  if (view === 'appointments') return <>{globalSearch}
    <PageHeading eyebrow="SERVİS TAKVİMİ" title="Randevular" description="Araç kabullerini planlayın ve servis yoğunluğunu görün. Dolu saatler müşteri tarafında gizlenir." action={<div className="heading-actions">{['Owner', 'Manager'].includes(session.membershipRole || '') && <button className="button button-light" onClick={() => setModal('appointment-settings')}><Settings size={17} /> Müsaitlik ayarları</button>}<button className="button button-primary" onClick={() => setModal('appointment')}>＋ Randevu oluştur</button></div>} />
    <LoadAlert message={loadError} busy={loadingData} retry={() => void load()} />
    <div className="appointment-overview">
      <div className="appointment-overview-card"><span className="appointment-overview-icon"><CalendarDays size={18} /></span><div><small>Bugün kalan</small><b>{todayAppointmentCount} randevu</b></div></div>
      <div className="appointment-overview-card"><span className="appointment-overview-icon"><CalendarDays size={18} /></span><div><small>Önümüzdeki 7 gün</small><b>{weekAppointmentCount} randevu</b></div></div>
      <div className="appointment-overview-card"><span className="appointment-overview-icon"><ClipboardCheck size={18} /></span><div><small>Sıradaki randevu</small><b>{nextAppointment ? `${new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' }).format(new Date(nextAppointment.startsAt))} · ${new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' }).format(new Date(nextAppointment.startsAt))}` : 'Henüz planlanmadı'}</b></div></div>
    </div>
    <div className="inline-note"><span>i</span> Randevu talepleri servis kapasitesine göre otomatik onaylanır. Seçilen gün veya saat doluysa sistem talebi reddeder ve en yakın uygun saatleri önerir.</div>
    <div className="appointment-toolbar">
      <div className="segmented appointment-view-switch" role="tablist" aria-label="Randevu görünümü">
        <button type="button" role="tab" aria-selected={appointmentView === 'agenda'} className={appointmentView === 'agenda' ? 'selected' : ''} onClick={() => setAppointmentView('agenda')}>Ajanda</button>
        <button type="button" role="tab" aria-selected={appointmentView === 'week'} className={appointmentView === 'week' ? 'selected' : ''} onClick={() => setAppointmentView('week')}>Haftalık takvim</button>
      </div>
      <small>Randevu kartından iş emrini tek adımda açın.</small>
    </div>
    {appointmentView === 'week'
      ? <AppointmentWeekCalendar rows={appointments} weekStart={weekStart} onShiftWeek={days => setWeekStart(current => { const next = new Date(current); next.setDate(next.getDate() + days); return next })} onToday={() => setWeekStart(startOfWeek(new Date()))} onAction={appointment => void handleAppointment(appointment)} />
      : <div className="appointment-layout">
      <section className="panel appointment-panel appointment-agenda-panel">
        <div className="panel-head"><div><h2>Yaklaşan randevular <span className="count-pill">{upcomingAppointments.length}</span></h2><p>Güne göre planlanmış araç kabulleri</p></div><button className="button button-light" onClick={() => void load()}>↻ Yenile</button></div>
        <AppointmentAgenda rows={upcomingAppointments} vehicles={vehicles} onNew={() => setModal('appointment')} onAction={appointment => void handleAppointment(appointment)} />
      </section>
      <aside className="panel appointment-side-card">
        <span className="appointment-side-icon"><Settings size={18} /></span>
        <h2>Müsaitlik ayarları</h2>
        <p>Çalışma saatlerinizi, randevu aralığını ve aynı saatte kabul edilecek araç sayısını belirleyin. Dolu saatler araç sahibine gösterilmez.</p>
        <div className="appointment-side-tip"><CalendarDays size={15} /><span>Randevular kapasiteye göre otomatik onaylanır; çakışan talepler en yakın uygun saate yönlendirilir.</span></div>
        {['Owner', 'Manager'].includes(session.membershipRole || '') && <button type="button" className="button button-light button-wide" onClick={() => setModal('appointment-settings')}>Ayarları düzenle</button>}
      </aside>
    </div>}
    <div className="panel table-panel appointment-panel appointment-panel-past"><div className="panel-head"><div><h2>Geçmiş randevular <span className="count-pill">{pastAppointments.length}</span></h2><p>Zamanı geçen, gelinmeyen veya iptal edilen kayıtlar</p></div></div><AppointmentTable rows={pastAppointments} vehicles={vehicles} emptyTitle="Geçmiş randevu yok" emptyBody="Zamanı geçen randevular burada arşivlenir." /></div>
    {modal === 'appointment' && <AppointmentModal close={() => setModal('')} customers={customers} vehicles={vehicles} onSubmit={async payload => { const saved = await act(() => api('/appointments', json(payload)), 'Randevu oluşturuldu.'); if (saved) { setModal(''); await load() } return saved }} />}
    {modal === 'appointment-settings' && <AppointmentSettingsModal close={() => setModal('')} act={act} />}
  </>

  if (view === 'finance') return <>{globalSearch}
    <PageHeading eyebrow="GÜNLÜK KASA" title="Gelir ve gider" description="Operasyonel tahsilat ve harcamalarınızı basitçe takip edin." action={<button className="button button-primary" onClick={() => setModal('cash')}>＋ Kayıt ekle</button>} />
    <LoadAlert message={loadError} busy={loadingData} retry={() => void load()} />
    <div className="stats-grid stats-three"><StatCard label="Toplam tahsilat" value={money(cash.filter(c => c.type === 'Income').reduce((a, b) => a + b.amount, 0))} icon="↗" tone="green" /><StatCard label="Toplam gider" value={money(cash.filter(c => c.type === 'Expense').reduce((a, b) => a + b.amount, 0))} icon="↙" tone="amber" /><StatCard label="Net hareket" value={money(cash.reduce((a, b) => a + (b.type === 'Income' ? b.amount : -b.amount), 0))} icon="₺" tone="blue" /></div>
    {dayClose && <section className="panel day-close-panel">
      <div className="panel-head">
        <div><h2>Gün sonu · Z raporu</h2><p>Kasada beklenen tutarı sayılan nakit ile karşılaştırın.</p></div>
        <div className="panel-head-actions">
          <input className="day-close-date" type="date" value={closingDate} max={localDateInput()} onChange={event => { setClosingDate(event.target.value); setCountedCash(''); setClosingNote('') }} aria-label="Kapanış tarihi" />
          <button type="button" className="button button-light button-small" onClick={() => void printDayReport()}>Yazdır</button>
        </div>
      </div>
      <div className="day-close-methods">{(dayClose.byMethod || []).map((method: any) => <div className={`day-close-method method-${String(method.method).toLowerCase()}`} key={method.method}>
        <small>{method.label}</small><b>{money(method.net)}</b><span>{method.income ? `+${money(method.income)}` : ''}{method.expense ? ` −${money(method.expense)}` : ''}{!method.income && !method.expense ? 'hareket yok' : ''}</span>
      </div>)}</div>
      <div className="day-close-body">
        <div className="day-close-expected"><small>Kasada beklenen nakit</small><b>{money(dayClose.expectedCash)}</b><span>Kart {money(dayClose.expectedCard)} · Havale {money(dayClose.expectedTransfer)}{Number(dayClose.expectedUnspecified) ? ` · Belirtilmedi ${money(dayClose.expectedUnspecified)}` : ''}</span></div>
        {dayClose.closing ? <div className="day-close-closed">
          <span className="day-close-badge">Gün kapatıldı</span>
          <div><small>Sayılan nakit</small><b>{money(dayClose.closing.countedCash)}</b></div>
          <div><small>Fark</small><b className={Number(dayClose.closing.difference) === 0 ? '' : Number(dayClose.closing.difference) > 0 ? 'positive' : 'negative'}>{Number(dayClose.closing.difference) > 0 ? '+' : ''}{money(dayClose.closing.difference)}</b></div>
          {dayClose.closing.note && <p>{dayClose.closing.note}</p>}
          {session.membershipRole === 'Owner' && <button type="button" className="button button-light button-small" onClick={() => void reopenDay(dayClose.closing)}>Kapanışı aç</button>}
        </div> : <form className="day-close-form" onSubmit={event => void closeDay(event)}>
          <label>Sayılan nakit (₺)<input type="number" min="0" step="100" value={countedCash} onChange={event => setCountedCash(event.target.value)} required placeholder={String(dayClose.expectedCash)} /></label>
          <label>Not<input value={closingNote} onChange={event => setClosingNote(event.target.value)} maxLength={500} placeholder="Farkın nedeni, banka yatırımı…" /></label>
          <div className="day-close-difference"><small>Fark</small><b className={countedCash === '' ? '' : Number(countedCash) - Number(dayClose.expectedCash) === 0 ? '' : Number(countedCash) - Number(dayClose.expectedCash) > 0 ? 'positive' : 'negative'}>{countedCash === '' ? '—' : money(Number(countedCash) - Number(dayClose.expectedCash))}</b></div>
          <button className="button button-primary" disabled={countedCash === ''}>Günü kapat</button>
        </form>}
      </div>
      {dayClosings.length > 0 && <div className="day-close-history"><span className="subtle-label">SON KAPANIŞLAR</span>{dayClosings.map(closing => <div className="day-close-history-row" key={closing.id}>
        <b>{dateOnly(closing.closingDate)}</b><span>Sayılan {money(closing.countedCash)}</span><span className={Number(closing.difference) === 0 ? '' : Number(closing.difference) > 0 ? 'positive' : 'negative'}>Fark {money(closing.difference)}</span>{closing.note && <small>{closing.note}</small>}
      </div>)}</div>}
    </section>}
    <div className="panel table-panel"><div className="panel-head"><div><h2>Kasa hareketleri</h2><p>Teslim edilen işlerin gelirleri otomatik olarak işlenir</p></div></div>{cash.length ? <div className="table-scroll"><table><thead><tr><th>TARİH</th><th>TÜR</th><th>YÖNTEM</th><th>KATEGORİ</th><th>İLGİLİ İŞ</th><th>AÇIKLAMA</th><th>TUTAR</th></tr></thead><tbody>{cash.map(c => <tr key={c.id}><td>{dateOnly(c.entryDate)}</td><td><span className={`cash-kind ${c.type === 'Income' ? 'cash-in' : 'cash-out'}`}>{c.type === 'Income' ? 'Gelir' : 'Gider'}</span></td><td><span className="cash-method">{c.paymentMethodLabel || 'Belirtilmedi'}</span></td><td>{c.category}{c.automatic && <span className="auto-income-tag">Otomatik</span>}</td><td>{c.workOrderNumber ? <div className="cash-work"><b>{c.workOrderNumber}</b><small>{c.customerName || '—'}{c.vehiclePlate ? ` · ${c.vehiclePlate}` : ''}</small></div> : <span className="muted">—</span>}</td><td><span className="cash-description" title={c.description}>{c.description || '—'}</span></td><td className="amount-cell">{c.type === 'Expense' ? '−' : '+'}{money(c.amount)}</td></tr>)}</tbody></table></div> : <Empty title="Henüz kasa kaydı yok" body="Tahsilat ve giderlerinizi kaydettiğinizde burada listelenir." />}</div>
    {modal === 'cash' && <CashModal close={() => setModal('')} onSubmit={async payload => { if (await act(() => api('/cash-entries', json(payload)), 'Kasa kaydı eklendi.')) { setModal(''); await load() } }} />}
  </>

  if (view === 'reports') return <>{globalSearch}
    <PageHeading eyebrow="GELİŞMİŞ RAPORLAR" title="Raporlar" description="Ciro, teknisyen performansı, parça kârı ve müşteri geri dönüşünü tek ekranda izleyin." action={<button className="button button-primary" onClick={() => void exportReport()} disabled={exportBusy}><Download size={16} /> {exportBusy ? 'Hazırlanıyor…' : 'Excel/CSV indir'}</button>} />
    <LoadAlert message={loadError} busy={loadingData} retry={() => void load()} />
    <section className="panel report-filter">
      <div className="report-preset-list" role="group" aria-label="Hazır tarih aralıkları">
        {reportPresets.map(preset => <button key={preset.key} type="button" className={`preset-chip ${reportActivePreset === preset.key ? 'selected' : ''}`} onClick={() => applyReportPreset(preset.from, preset.to)}>{preset.label}</button>)}
      </div>
      <div className="report-range">
        <label>Başlangıç<input type="date" value={reportFrom} max={reportTo} onChange={event => changeReportFrom(event.target.value)} /></label>
        <span aria-hidden="true">–</span>
        <label>Bitiş<input type="date" value={reportTo} min={reportFrom} onChange={event => changeReportTo(event.target.value)} /></label>
      </div>
    </section>
    {report && <>
      <div className="stats-grid"><StatCard label="Dönem tahsilatı" value={money(reportTotals?.income)} delta="Kasa gelir kayıtları" icon="↗" tone="green" /><StatCard label="Dönem gideri" value={money(reportTotals?.expense)} delta="Kasa gider kayıtları" icon="↙" tone="amber" /><StatCard label="Net hareket" value={money(reportTotals?.net)} delta="Tahsilat − gider" icon="₺" tone="blue" /><StatCard label="İş emri" value={reportTotals?.workOrderCount ?? 0} delta={`Ortalama ${money(reportTotals?.averageOrderValue)} · toplam ${money(reportTotals?.workOrderRevenue)}`} icon="▤" tone="purple" /></div>
      <div className="report-grid">
        <section className="panel report-trend">
          <div className="panel-head"><div><h2>Aylık ciro ve gider</h2><p>Kasa hareketleri · seçili dönem</p></div><span className="report-head-icon"><ChartColumn size={16} /></span></div>
          {reportMonths.length ? <div className="report-chart-wrap"><div className="report-chart" role="img" aria-label="Aylık gelir ve gider grafiği">
            {reportMonths.map((month: any) => <div className="report-chart-month" key={month.month}>
              <div className="report-chart-bars">
                <span className="report-bar report-bar-income" style={{ height: `${Math.max(Number(month.income) ? 3 : 0, Math.min(100, Number(month.income) / reportMax * 100))}%` }} title={`${month.label} geliri: ${money(month.income)}`} />
                <span className="report-bar report-bar-expense" style={{ height: `${Math.max(Number(month.expense) ? 3 : 0, Math.min(100, Number(month.expense) / reportMax * 100))}%` }} title={`${month.label} gideri: ${money(month.expense)}`} />
              </div>
              <b>{month.label.split(' ')[0]}</b>
              <small className={Number(month.net) < 0 ? 'negative' : ''}>{money(month.net)}</small>
              <span className="report-month-orders">{month.workOrderCount} iş</span>
            </div>)}
          </div><div className="report-legend"><span className="report-legend-income">Gelir</span><span className="report-legend-expense">Gider</span><small>Alt satır: aylık net hareket · iş emri sayısı</small></div></div> : <Empty title="Grafik için kayıt yok" body="Seçili dönemde kasa hareketi bulunmuyor." />}
        </section>
        <section className="panel report-return">
          <div className="panel-head"><div><h2>Müşteri geri dönüşü</h2><p>Dönemde servis gören müşterilerin tekrar gelme oranı</p></div><span className="report-head-icon"><RotateCcw size={16} /></span></div>
          <div className="return-hero">
            <div className="return-gauge" style={{ '--rate': Math.min(100, Number(report.customerSummary?.returnRate) || 0) } as any}><b>%{qty(report.customerSummary?.returnRate)}</b></div>
            <div className="return-copy"><b>{report.customerSummary?.returningCustomers ?? 0} / {report.customerSummary?.activeCustomers ?? 0} müşteri tekrar geldi</b><small>Dönemde iş gören bir müşteri, toplamda birden fazla iş emrine sahipse “tekrar gelen” sayılır.</small></div>
          </div>
          {report.customers.length ? <div className="return-list">{report.customers.slice(0, 5).map((customer: any) => <div className="return-row" key={customer.customerId}><span className="person-avatar">{String(customer.name || '?').slice(0, 1)}</span><div><b>{customer.name}</b><small>{customer.orderCountInRange} dönemde · {customer.totalOrderCount} toplam iş emri</small></div><strong>{money(customer.revenue)}</strong></div>)}</div> : <div className="report-empty-note">Dönemde müşteri hareketi yok.</div>}
        </section>
      </div>
      <section className="panel table-panel report-table">
        <div className="panel-head"><div><h2>Teknisyen performansı <span className="count-pill">{report.technicians.length}</span></h2><p>Dönemde açılan iş emirleri ve bu emirlerin işçilik/parça geliri</p></div></div>
        {report.technicians.length ? <div className="table-scroll"><table><thead><tr><th>TEKNİSYEN</th><th>İŞ EMRİ</th><th>İŞÇİLİK</th><th>PARÇA</th><th>TOPLAM</th></tr></thead><tbody>{report.technicians.map((technician: any) => <tr key={technician.userId || 'unassigned'}><td><div className="person-cell"><div className="person-avatar">{String(technician.name || '?').slice(0, 1)}</div><b>{technician.name}</b></div></td><td>{technician.orderCount}</td><td>{money(technician.laborRevenue)}</td><td>{money(technician.partRevenue)}</td><td className="amount-cell">{money(technician.totalRevenue)}</td></tr>)}</tbody></table></div> : <Empty title="Teknisyen verisi yok" body="Dönemde atanmış bir iş emri bulunmuyor." />}
      </section>
      <section className="panel table-panel report-table">
        <div className="panel-head"><div><h2>Parça kâr marjı <span className="count-pill">{report.parts.length}</span></h2><p>Parça satışı ve güncel maliyet fiyatına göre tahmini kâr</p></div></div>
        {report.parts.length ? <div className="table-scroll"><table><thead><tr><th>PARÇA</th><th>MİKTAR</th><th>SATIŞ</th><th>MALİYET</th><th>KÂR</th><th>MARJ</th></tr></thead><tbody>{report.parts.map((part: any, index: number) => <tr key={`${part.partId || 'manual'}-${index}`}><td><div className="stack-cell"><b>{part.name}</b><small className="mono">{part.sku}</small></div></td><td>{qty(part.quantity)}</td><td>{money(part.revenue)}</td><td>{money(part.cost)}</td><td className={`amount-cell ${Number(part.profit) < 0 ? 'negative' : ''}`}>{money(part.profit)}</td><td><span className={`margin-chip ${Number(part.marginPercent) >= 30 ? 'good' : Number(part.marginPercent) >= 10 ? 'mid' : 'low'}`}>%{qty(part.marginPercent)}</span></td></tr>)}</tbody></table></div> : <Empty title="Parça satışı yok" body="Dönemde iş emirlerine parça eklenmemiş." />}
      </section>
    </>}
    {!report && !loadingData && <div className="panel"><Empty title="Rapor verisi yok" body="Seçili dönem için kayıt bulunamadı. Farklı bir tarih aralığı deneyin." /></div>}
  </>

  if (view === 'notifications') return <>{globalSearch}
    <PageHeading eyebrow="İLETİŞİM KAYITLARI" title="Bildirimler" description="Müşterilere giden e-posta ve SMS kayıtlarını izleyin; hatırlatma kurallarını ayarlayın." />
    <LoadAlert message={loadError} busy={loadingData} retry={() => void load()} />
    <div className="notification-layout">
      <section className="panel notification-settings-panel">
        <div className="panel-head"><div><h2>Hatırlatma ayarları</h2><p>Bakım ve randevu bildirimlerinin ne zaman gönderileceğini belirleyin.</p></div><span className="report-head-icon"><Bell size={16} /></span></div>
        {reminderSettings ? <form key={JSON.stringify(reminderSettings)} className="notification-settings-form" onSubmit={e => void saveReminderSettings(e)}>
          <div className="notification-setting-group">
            <div className="notification-setting-head"><b>Bakım hatırlatması</b><small>Sonraki bakım kaydına göre</small></div>
            <div className="form-grid">
              <label>Kaç gün önce<input name="maintenanceDays" type="number" min="0" max="90" defaultValue={reminderSettings.maintenanceLeadDays} required /></label>
              <label>Kaç km önce<input name="maintenanceKm" type="number" min="0" max="10000" step="100" defaultValue={reminderSettings.maintenanceLeadKm} required /></label>
            </div>
            <div className="notification-channel-row">
              <label className="checkbox-row"><input name="maintenanceEmail" type="checkbox" defaultChecked={reminderSettings.maintenanceEmail} /> E-posta</label>
              <label className="checkbox-row"><input name="maintenanceSms" type="checkbox" defaultChecked={reminderSettings.maintenanceSms} /> SMS</label>
            </div>
          </div>
          <div className="notification-setting-group">
            <div className="notification-setting-head"><b>Randevu hatırlatması</b><small>Onaylı randevulardan önce</small></div>
            <div className="form-grid">
              <label>Kaç saat önce<input name="appointmentHours" type="number" min="1" max="72" defaultValue={reminderSettings.appointmentHours} required /></label>
            </div>
            <div className="notification-channel-row">
              <label className="checkbox-row"><input name="appointmentEmail" type="checkbox" defaultChecked={reminderSettings.appointmentEmail} /> E-posta</label>
              <label className="checkbox-row"><input name="appointmentSms" type="checkbox" defaultChecked={reminderSettings.appointmentSms} /> SMS</label>
            </div>
          </div>
          <div className="notification-settings-actions"><small>Değişiklikler bir sonraki hatırlatma taramasında geçerli olur.</small><button className="button button-primary" disabled={reminderBusy}>{reminderBusy ? 'Kaydediliyor…' : 'Ayarları kaydet'}</button></div>
        </form> : <div className="empty">Ayarlar yükleniyor…</div>}
      </section>
      <section className="panel table-panel notification-log-panel">
        <div className="panel-head"><div><h2>Gönderim kayıtları <span className="count-pill">{notifications.length}</span></h2><p>Son e-posta ve SMS iletileri</p></div>
          <div className="panel-head-actions">
            <select value={notificationChannel} onChange={e => setNotificationChannel(e.target.value)} aria-label="Kanal filtresi"><option value="">Tüm kanallar</option><option value="email">E-posta</option><option value="sms">SMS</option></select>
            <select value={notificationStatus} onChange={e => setNotificationStatus(e.target.value)} aria-label="Durum filtresi"><option value="">Tüm durumlar</option><option value="Queued">Kuyrukta</option><option value="Sent">Gönderildi</option><option value="Failed">Başarısız</option></select>
          </div>
        </div>
        {notifications.length ? <div className="table-scroll"><table><thead><tr><th>KANAL</th><th>ALICI</th><th>İÇERİK</th><th>DURUM</th><th>TARİH</th><th></th></tr></thead><tbody>{notifications.map((item: any) => <tr key={`${item.channel}-${item.id}`}>
          <td><span className={`notify-channel notify-${item.channel}`}>{item.channel === 'email' ? 'E-posta' : 'SMS'}</span></td>
          <td>{item.to}</td>
          <td><div className="stack-cell"><b>{item.subject || (item.channel === 'sms' ? 'SMS iletisi' : 'E-posta')}</b><small className="notify-body" title={item.body}>{item.body}</small>{item.lastError && <small className="notify-error">{item.lastError}</small>}</div></td>
          <td><span className={`notify-status notify-${String(item.status).toLowerCase()}`}>{item.status === 'Queued' ? 'Kuyrukta' : item.status === 'Sent' ? 'Gönderildi' : 'Başarısız'}</span></td>
          <td>{date(item.createdAt)}</td>
          <td>{item.status === 'Failed' && <button type="button" className="button button-light button-small" onClick={() => void retryNotification(item)}>Tekrar dene</button>}</td>
        </tr>)}</tbody></table></div> : <Empty title="Bildirim kaydı yok" body="Hatırlatma gönderildiğinde e-posta ve SMS kayıtları burada listelenir." />}
      </section>
    </div>
  </>

  if (view === 'import') return <>{globalSearch}<DataImportPage act={act} canUseInventory={canUseInventory} /></>

  if (view === 'billing') return <>{globalSearch}
    <PageHeading eyebrow="İŞLETME HESABI" title="Abonelik ve faturalar" description="Deneme sürenizi, yenileme gününüzü ve SaaS faturalarınızı takip edin." />
    <LoadAlert message={loadError} busy={loadingData} retry={() => void load()} />
    <div className="billing-banner"><div className="billing-symbol">₺</div><div className="billing-banner-copy"><small>ABONELİK DURUMU{billing?.planName ? ` · ${billing.planName.toLocaleUpperCase('tr-TR')}` : ''}</small><h2>{billing?.status === 'Trial' ? (billing?.trialEndsAt && new Date(billing.trialEndsAt).getTime() > Date.now() ? 'Deneme süresi sürüyor' : 'Deneme süresi doldu') : billing?.status === 'Active' ? 'Aboneliğiniz aktif' : billing?.status === 'ReadOnly' ? 'Ödeme gerekiyor' : billing?.status === 'Cancelled' ? 'Abonelik iptal edildi' : 'Ödeme bekleniyor'}</h2><p>{billing?.billingCycle === 'Yearly' ? 'Yıllık yenileme · Hatırlatma 7 gün önce · 3 gün ek süre' : 'Yenileme günü her ayın 5’i · Hatırlatma ayın 1’inde · 3 gün ek süre'}{billing?.baseMonthlyPrice > billing?.monthlyPrice ? ` · Liste fiyatı ${money(billing.baseMonthlyPrice)}` : ''}</p></div><div className="billing-price"><div className="billing-price-line"><strong>{money(billing?.monthlyPrice)}</strong><small>/ {cycleUnit(billing?.billingCycle)} · {billing?.currency || 'TRY'}</small></div>{billing?.billingCycle === 'Yearly' && <small className="billing-price-note">Aylık {money(billing?.monthlyEquivalent)} eşdeğeri</small>}<button type="button" className="button button-light button-small billing-plan-button" onClick={() => setModal('change-plan')} disabled={!billing || billing?.status === 'Cancelled' || !canChangePlan}>Planı değiştir</button></div></div>
    {billing?.pendingChange && <div className="pending-plan-banner"><div className="pending-plan-icon">◷</div><div className="pending-plan-copy"><b>Plan değişikliği planlandı</b><p>{billing.planName} → {billing.pendingChange.planName || billing.pendingChange.planCode} · {dateOnly(billing.pendingChange.effectiveOn)} tarihinden itibaren geçerli.</p><small>Mevcut planınız ve fiyatınız dönem sonuna kadar korunur. Yeni plan ve fiyat, dönem sonundan sonraki faturaya yansır.</small></div>{canChangePlan && <button type="button" className="button button-light button-small" onClick={async () => { if (await act(() => api('/billing/plan', json({ planCode: billing.planCode, billingCycle: billing.billingCycle })), result => result?.message || 'Planlanan değişiklik iptal edildi.')) await load() }}>Planlanan değişikliği iptal et</button>}</div>}
    <div className="billing-cards"><div className="panel billing-info"><span className="subtle-label">DENEME DÖNEMİ</span><h3>{date(billing?.trialEndsAt)}</h3><p>İlk 30 gün ücretsiz. Deneme 5’inden önce biterse, deneme bitişinden sonraki 5’ine kadar olan süre ilk faturada orantılı hesaplanır.</p><div className="info-line"><span>İlk hatırlatma</span><b>Ayın 1’i veya deneme bitiş günü</b></div><div className="info-line"><span>Ödeme sonrası</span><b>Ödeme doğrulanınca anında erişim</b></div></div><div className="panel invoice-panel"><div className="panel-head"><div><h2>Abonelik takvimi</h2><p>Deneme, kesilmiş faturalar ve yaklaşan dönemler</p></div><div className="panel-head-actions"><ComingSoon><button type="button" className="button button-light button-small" disabled>Online ödeme</button></ComingSoon><span className="count-pill">{billing?.schedule?.length || 0}</span></div></div>{billing?.schedule?.length ? <div className="invoice-list">{billing.schedule.map((row: any) => {
      const statusClass = row.status === 'Paid' ? 'paid' : row.status === 'Trial' ? 'trial' : row.status === 'Upcoming' ? 'scheduled' : row.status === 'Void' || row.status === 'Uncollectible' ? 'void' : 'open'
      return <div className={`invoice-row schedule-row ${row.kind}`} key={row.key}>
        <div className="invoice-file">{row.kind === 'trial' ? '★' : row.kind === 'upcoming' ? '◷' : '▤'}</div>
        <div className="invoice-copy"><b>{row.planName}{row.kind === 'trial' ? ' · Deneme' : ''}</b><small>{row.periodStart ? `${dateOnly(row.periodStart)} – ${dateOnly(row.periodEnd)}` : 'Dönem bilgisi yok'}{row.number ? ` · ${row.number}` : ''}</small><small>{row.dueAt ? `Son ödeme ${dateOnly(row.dueAt)}` : row.isFree ? 'İlk 30 gün ücretsiz' : 'Henüz faturalanmadı'}</small></div>
        <b>{row.isFree ? 'Ücretsiz' : money(row.amount)}</b>
        <span className={`invoice-status ${statusClass}`}>{row.statusLabel}</span>
        {row.checkoutUrl && <a className="button button-primary button-small" href={row.checkoutUrl}>Öde</a>}
      </div>
    })}</div> : <Empty title="Henüz fatura oluşmadı" body="Deneme dönemi ve sonraki abonelik faturaları burada listelenecek." />}</div></div>
    <div className="panel plan-scope-panel"><div className="panel-head"><div><h2>Plan kapsamı</h2><p>{billing?.planName || 'Abonelik'} planına dahil özellikler</p></div><div className="panel-head-actions"><span className="plan-limit-chip">{billing?.maxUsers ? `En fazla ${billing.maxUsers} kullanıcı` : 'Sınırsız kullanıcı'}</span></div></div><div className="plan-feature-grid">{Object.entries(planFeatureLabels).map(([key, label]) => { const included = !!billing?.planFeatures?.includes(key); return <div className={`plan-feature ${included ? 'included' : 'locked'}`} key={key}><span>{included ? '✓' : '—'}</span><b>{label}</b><small>{included ? 'Planınızda açık' : 'Plan yükseltmesi gerekir'}</small></div> })}</div>{billing?.planCode !== 'enterprise' && <div className="plan-scope-foot"><span>Araç sahibi portalı, stok, randevu ve finans özellikleri daha üst planlarda açılır.</span>{canChangePlan ? <button type="button" className="text-button" onClick={() => setModal('change-plan')}>Planları karşılaştır <span>→</span></button> : <small>Plan değişikliği için işletme sahibine başvurun.</small>}</div>}</div>
    <div className="coming-soon-note"><span className="coming-soon-ribbon">Yakında</span><div className="inline-note"><span>i</span> Resmî e-Fatura/e-Arşiv sağlayıcısı ve kesim kuralları muhasebeciyle doğrulanana kadar bu ekran SaaS abonelik kayıtlarını gösterir. Servis müşterilerine kesilen belgelerden ayrıdır.</div></div>
    {modal === 'change-plan' && billing && <ChangePlanModal billing={billing} close={() => setModal('')} onSubmit={async (planCode, billingCycle) => {
      const saved = await act(() => api('/billing/plan', json({ planCode, billingCycle })), result => result?.message || 'Abonelik planı güncellendi.')
      if (saved) {
        setModal('')
        const me = await api<Session>('/me').catch(() => null)
        if (me) onSession(me)
        await load()
      }
      return saved
    }} />}
  </>
  if (view === 'team') return <>{globalSearch}
    <PageHeading eyebrow="İŞLETME ERİŞİMİ" title="Ekip yönetimi" description="Her çalışana ayrı hesap verin; rolü gerektiğinde değiştirin veya erişimi kapatın." action={<button className="button button-primary" onClick={() => setModal('team-invite')}>＋ Ekip üyesi davet et</button>} />
    <LoadAlert message={loadError} busy={loadingData} retry={() => void load()} />
    <div className="privacy-banner"><div className="privacy-icon">♙</div><div><b>Her çalışan kendi hesabını kullanır</b><p>Yönetici ve muhasebe izinleri ayrıdır. Bir çalışanın üyeliğini kaldırdığınızda sonraki isteğinde erişimi kapanır.</p></div></div>
    <BranchesPanel branches={branches} canManage={['Owner', 'Manager'].includes(session.membershipRole || '')} onAdd={() => setModal('branch')} onEdit={branch => setModal(`branch:${branch.id}`)} />
    <div className="panel table-panel"><div className="panel-head"><div><h2>Aktif ekip üyeleri <span className="count-pill">{team.length}</span></h2><p>İşletme hesabına erişebilen kullanıcılar</p></div></div><div className="panel-note">Rol değişikliği üyenin sonraki girişinde etkin olur; mevcut oturumunda eski yetkisi devam eder.</div>{team.length ? <div className="table-scroll"><table><thead><tr><th>ÇALIŞAN</th><th>E-POSTA</th><th>ERİŞİM YETKİSİ</th><th>MESLEK UNVANI</th><th>EKİBE KATILMA</th><th>ŞUBELER</th><th></th></tr></thead><tbody>{team.map(m => <tr key={m.userId}><td><div className="person-cell"><div className="person-avatar">{m.displayName.slice(0, 1)}</div><b>{m.displayName}</b></div></td><td>{m.email}</td><td>{m.role === 'Owner' || m.userId === session.userId ? <span className={`role-chip role-${m.role.toLowerCase()}`}>{roleLabels[m.role] || m.role}</span> : <TeamRoleSelect member={m} act={act} />}</td><td>{m.jobTitle ? jobTitleLabels[m.jobTitle] || m.jobTitle : '—'}</td><td>{date(m.joinedAt)}</td><td data-label="Şubeler"><div className="branch-chips">{m.role === 'Owner' || m.role === 'Manager' || !(m.branchIds?.length) ? <span className="branch-chip">Tüm şubeler</span> : m.branchIds.map((id: string) => <span className="branch-chip" key={id}>{branches.find(branch => branch.id === id)?.name || 'Şube'}</span>)}{['Owner', 'Manager'].includes(session.membershipRole || '') && m.role !== 'Owner' && <button type="button" className="text-button" onClick={() => setModal(`member-branches:${m.userId}`)}>Düzenle</button>}</div></td><td>{m.role !== 'Owner' && m.userId !== session.userId && <button className="button button-danger-small" onClick={() => setConfirmRequest({ title: 'Ekip erişimi kaldırılsın mı?', body: `${m.displayName} bu işletmeye bir sonraki isteğinde erişemeyecek. Geçmiş iş kayıtları ve atandığı iş emirleri korunur.`, confirmLabel: 'Erişimi kaldır', run: async () => { if (await act(() => api(`/team/${m.userId}`, { method: 'DELETE' }), 'Ekip erişimi kaldırıldı.')) await load() } })}>Erişimi kaldır</button>}</td></tr>)}</tbody></table></div> : <Empty title="Henüz ekip üyesi yok" body="İlk çalışan davetinizi oluşturarak ekibinizi kurun." />}</div>
    {modal === 'team-invite' && <Modal title="Ekip üyesi davet et" close={() => { setModal(''); setTeamInvite(null) }}><form className="modal-form" onSubmit={async e => { e.preventDefault(); const f = new FormData(e.currentTarget); let result: any; await act(async () => { result = await api('/team/invites', json({ email: f.get('email'), role: f.get('role'), jobTitle: f.get('jobTitle') })) }, 'Ekip daveti oluşturuldu.'); if (result) setTeamInvite(result) }}><label>E-posta<input name="email" type="email" required placeholder="calisan@servis.com" /></label><label>Erişim yetkisi<select name="role" required defaultValue=""><option value="" disabled>Yetki seçin</option><option value="Technician">Teknisyen</option><option value="Advisor">Servis danışmanı</option><option value="Accountant">Muhasebe</option><option value="Manager">Yönetici</option></select></label><label>Meslek unvanı<select name="jobTitle"><option value="Mechanic">Oto mekanik ustası</option><option value="Apprentice">Çırak</option><option value="Intern">Stajyer</option><option value="Journeyman">Kalfa</option><option value="AutoElectrician">Oto elektrik ustası</option><option value="BodyTechnician">Kaporta ustası</option><option value="Painter">Boya ustası</option><option value="TireTechnician">Lastik / ön düzen ustası</option><option value="DiagnosticTechnician">Diagnostik ustası</option><option value="PartsWarehouse">Depo / yedek parça sorumlusu</option><option value="ServiceAdvisor">Servis danışmanı</option><option value="ServiceManager">Servis yöneticisi</option><option value="Accountant">Muhasebe personeli</option></select></label>{teamInvite && <div className="invite-result"><b>Davet kodu hazır · {teamInvite.email}</b><small>{roleLabels[teamInvite.role] || teamInvite.role} · {jobTitleLabels[teamInvite.jobTitle] || teamInvite.jobTitle} · Son kullanım {date(teamInvite.expiresAt)}</small><code>{teamInvite.token}</code><a href={`/?teamInvite=${encodeURIComponent(teamInvite.token)}&email=${encodeURIComponent(teamInvite.email)}`} target="_blank">Davet bağlantısını aç ↗</a><CopyButton key={teamInvite.token} value={`${window.location.origin}/?teamInvite=${encodeURIComponent(teamInvite.token)}&email=${encodeURIComponent(teamInvite.email)}`} label="Bağlantıyı kopyala" copiedLabel="Davet bağlantısı kopyalandı ✓" /></div>}<div className="modal-actions"><button type="button" className="button button-light" onClick={() => { setModal(''); setTeamInvite(null) }}>Kapat</button><button className="button button-primary">Davet kodu oluştur</button></div></form></Modal>}
    {modal === 'branch' && <BranchModal branch={null} close={() => setModal('')} onSubmit={saveBranch} />}
    {modal.startsWith('branch:') && branches.find(branch => branch.id === modal.slice('branch:'.length)) && <BranchModal branch={branches.find(branch => branch.id === modal.slice('branch:'.length))} close={() => setModal('')} onSubmit={saveBranch} />}
    {modal.startsWith('member-branches:') && <MemberBranchesModal member={team.find(member => member.userId === modal.slice('member-branches:'.length))} branches={branches} close={() => setModal('')} act={act} onSaved={() => void load()} />}
    {confirmRequest && <ConfirmModal request={confirmRequest} close={() => setConfirmRequest(null)} />}
  </>
  if (view === 'support') return <>{globalSearch}<SupportPage act={act} /></>
  return <div />
}


export function CashModal({ close, onSubmit }: { close: () => void; onSubmit: (payload: any) => void }) { return <Modal title="Kasa kaydı ekle" close={close}><form className="modal-form" onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); onSubmit({ type: f.get('type'), category: f.get('category'), description: f.get('description'), amount: Number(f.get('amount')), entryDate: f.get('entryDate') || new Date().toISOString().slice(0, 10), paymentMethod: f.get('paymentMethod') }) }}><label>Kayıt türü<select name="type"><option value="Income">Gelir / tahsilat</option><option value="Expense">Gider</option></select></label><label>Kategori<input name="category" required placeholder="İşçilik tahsilatı / kira" /></label><label>Açıklama<input name="description" placeholder="İsteğe bağlı detay" /></label><label>Tutar (₺)<input name="amount" required type="number" min="0.01" step="0.01" /></label><label>Ödeme yöntemi<select name="paymentMethod" defaultValue="Cash"><option value="Cash">Nakit</option><option value="Card">Kart</option><option value="Transfer">Havale / EFT</option><option value="Other">Diğer</option></select></label><label>Tarih<input name="entryDate" type="date" defaultValue={new Date().toISOString().slice(0, 10)} /></label><div className="modal-actions"><button type="button" className="button button-light" onClick={close}>Vazgeç</button><button className="button button-primary">Kaydı ekle</button></div></form></Modal> }

