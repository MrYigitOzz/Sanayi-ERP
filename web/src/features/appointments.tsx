import { useEffect, useState, type FormEvent } from 'react'
import { CalendarDays, Check, Settings } from 'lucide-react'
import { api, json } from '../lib/api'
import { dateOnly, inDaysInput, localDateInput } from '../lib/format'
import { appointmentWeekdays } from '../lib/labels'
import type { Act } from '../lib/feedback'
import { Empty, Modal } from '../components/ui'
import { SlotPicker, useAvailability } from '../components/forms'

export function AppointmentTable({ rows, vehicles, emptyTitle, emptyBody }: { rows: any[]; vehicles: any[]; emptyTitle: string; emptyBody: string }) {
  if (!rows.length) return <Empty title={emptyTitle} body={emptyBody} />
  const statusLabels: Record<string, string> = { Scheduled: 'Onaylandı', Arrived: 'Araç geldi', Completed: 'Tamamlandı', Cancelled: 'İptal', NoShow: 'Gelmedi' }
  return <div className="table-scroll"><table className="responsive-table appointment-table"><thead><tr><th>TARİH & SAAT</th><th>MÜŞTERİ</th><th>ARAÇ</th><th>AÇIKLAMA</th><th>DURUM</th></tr></thead><tbody>{rows.map(a => {
    const startsAt = new Date(a.startsAt)
    const plate = vehicles.find(v => v.id === a.vehicleId)?.plate
    return <tr key={a.id}>
      <td data-label="Tarih & saat"><div className="appointment-when"><b>{new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' }).format(startsAt)}</b><small>{dateOnly(a.startsAt)}</small></div></td>
      <td data-label="Müşteri"><div className="appointment-person"><b>{a.customer}</b>{a.phone && <small>{a.phone}</small>}</div></td>
      <td data-label="Araç">{plate ? <span className="agenda-plate">{plate}</span> : <span className="muted">—</span>}</td>
      <td data-label="Açıklama"><span className="appointment-reason">{a.reason}</span></td>
      <td data-label="Durum"><span className={`appointment-status ${a.status === 'Arrived' || a.status === 'Completed' ? 'arrived' : a.status === 'NoShow' || a.status === 'Cancelled' ? 'missed' : 'scheduled'}`}>{statusLabels[a.status] || a.status}</span></td>
    </tr>
  })}</tbody></table></div>
}
export function appointmentDayLabel(value: Date) {
  const today = new Date()
  const tomorrow = new Date(); tomorrow.setDate(today.getDate() + 1)
  if (value.toDateString() === today.toDateString()) return 'Bugün'
  if (value.toDateString() === tomorrow.toDateString()) return 'Yarın'
  return new Intl.DateTimeFormat('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' }).format(value)
}
export function AppointmentAgenda({ rows, vehicles, onNew, onAction }: { rows: any[]; vehicles: any[]; onNew: () => void; onAction: (appointment: any) => void }) {
  if (!rows.length) return <div className="appointment-empty"><span className="appointment-empty-icon"><CalendarDays size={19} /></span><b>Yaklaşan randevu yok</b><small>Yeni bir randevu oluşturarak servis takvimini planlamaya başlayın.</small><button type="button" className="button button-light button-small" onClick={onNew}>＋ Randevu oluştur</button></div>
  const groups: { key: string; label: string; rows: any[] }[] = []
  rows.forEach(row => {
    const startsAt = new Date(row.startsAt)
    const key = startsAt.toDateString()
    let group = groups.find(item => item.key === key)
    if (!group) { group = { key, label: appointmentDayLabel(startsAt), rows: [] }; groups.push(group) }
    group.rows.push(row)
  })
  return <div className="appointment-agenda">{groups.map(group => <section className="agenda-day" key={group.key}>
    <div className="agenda-day-head"><b>{group.label}</b><small>{group.rows.length} randevu</small></div>
    {group.rows.map(appointment => {
      const startsAt = new Date(appointment.startsAt)
      const plate = appointment.plate || vehicles.find(vehicle => vehicle.id === appointment.vehicleId)?.plate
      const statusLabel = appointment.workOrderId ? 'İş emri açıldı' : appointment.status === 'Arrived' ? 'Araç geldi' : appointment.status === 'Completed' ? 'Tamamlandı' : 'Onaylandı'
      return <div className="agenda-card" key={appointment.id}>
        <div className="agenda-time">{new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' }).format(startsAt)}</div>
        <div className="agenda-card-main"><div className="agenda-card-top"><b>{appointment.customer}</b><span className={`agenda-status${appointment.workOrderId || appointment.status === 'Arrived' || appointment.status === 'Completed' ? ' arrived' : ''}`}>{statusLabel}</span></div><div className="agenda-card-meta">{plate && <span className="agenda-plate">{plate}</span>}<span>{appointment.reason}</span>{appointment.phone && <span>· {appointment.phone}</span>}</div><div className="agenda-card-actions"><button type="button" className="button button-light button-small" onClick={() => onAction(appointment)}>{appointment.workOrderId ? 'İş emrini aç' : 'İş emri aç'}</button></div></div>
      </div>
    })}
  </section>)}</div>
}
export const startOfWeek = (value: Date) => {
  const day = new Date(value)
  const offset = (day.getDay() + 6) % 7
  day.setDate(day.getDate() - offset)
  day.setHours(0, 0, 0, 0)
  return day
}

export function AppointmentWeekCalendar({ rows, weekStart, onShiftWeek, onToday, onAction }: { rows: any[]; weekStart: Date; onShiftWeek: (days: number) => void; onToday: () => void; onAction: (appointment: any) => void }) {
  const days = Array.from({ length: 7 }, (_, index) => { const day = new Date(weekStart); day.setDate(day.getDate() + index); return day })
  const dayKey = (value: Date) => `${value.getFullYear()}-${value.getMonth()}-${value.getDate()}`
  const today = new Date()
  const grouped = new Map<string, any[]>()
  rows.forEach(row => {
    const key = dayKey(new Date(row.startsAt))
    grouped.set(key, [...(grouped.get(key) || []), row])
  })
  const weekLabel = `${new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' }).format(days[0])} – ${new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' }).format(days[6])}`
  return <section className="panel week-calendar-panel">
    <div className="panel-head">
      <div><h2>Haftalık takvim</h2><p>{weekLabel} · randevular güne göre</p></div>
      <div className="week-calendar-nav">
        <button type="button" className="button button-light button-small" onClick={() => onShiftWeek(-7)} aria-label="Önceki hafta">←</button>
        <button type="button" className="button button-light button-small" onClick={onToday}>Bu hafta</button>
        <button type="button" className="button button-light button-small" onClick={() => onShiftWeek(7)} aria-label="Sonraki hafta">→</button>
      </div>
    </div>
    <div className="week-calendar-grid">{days.map(day => {
      const dayRows = (grouped.get(dayKey(day)) || []).sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime())
      return <div className={`week-day${day.toDateString() === today.toDateString() ? ' today' : ''}`} key={dayKey(day)}>
        <div className="week-day-head"><b>{new Intl.DateTimeFormat('tr-TR', { weekday: 'short' }).format(day)}</b><span>{day.getDate()}</span></div>
        <div className="week-day-body">{dayRows.length ? dayRows.map(row => {
          const startsAt = new Date(row.startsAt)
          return <button type="button" key={row.id} className={`week-event${row.workOrderId ? ' converted' : row.status === 'Arrived' ? ' arrived' : ''}`} onClick={() => onAction(row)} title={`${row.customer} · ${row.reason || ''}`}>
            <b>{new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' }).format(startsAt)}</b>
            <span>{row.customer}</span>
            <small>{[row.plate, row.reason].filter(Boolean).join(' · ')}</small>
            {row.workOrderId && <i>İş emri açık</i>}
          </button>
        }) : <small className="week-empty">Randevu yok</small>}</div>
      </div>
    })}</div>
  </section>
}

export function AppointmentModal({ close, customers, vehicles, onSubmit }: { close: () => void; customers: any[]; vehicles: any[]; onSubmit: (payload: any) => Promise<boolean> }) {
  const [customerId, setCustomerId] = useState('')
  const [vehicleId, setVehicleId] = useState('')
  const [date, setDate] = useState(localDateInput())
  const [startsAt, setStartsAt] = useState('')
  const [availabilityVersion, setAvailabilityVersion] = useState(0)
  const filteredVehicles = vehicles.filter(v => v.customerId === customerId)
  const endpoint = date ? `/appointments/availability?date=${encodeURIComponent(date)}&_=${availabilityVersion}${vehicleId ? `&vehicleId=${vehicleId}` : ''}` : null
  const { data, loading, error } = useAvailability(endpoint)
  useEffect(() => { setStartsAt('') }, [endpoint])
  useEffect(() => { if (vehicleId && !filteredVehicles.some(v => v.id === vehicleId)) setVehicleId('') }, [customerId, vehicleId, filteredVehicles])
  return <Modal title="Randevu oluştur" close={close}><form className="modal-form" onSubmit={async e => { e.preventDefault(); if (!startsAt) return; const f = new FormData(e.currentTarget); const saved = await onSubmit({ customerId, vehicleId, startsAt, reason: f.get('reason') }); if (!saved) setAvailabilityVersion(value => value + 1) }}>
    <div className="form-grid"><label>Müşteri<select required value={customerId} onChange={e => { setCustomerId(e.target.value); setVehicleId('') }}><option value="">Müşteri seçin</option>{customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label>Araç<select required value={vehicleId} onChange={e => setVehicleId(e.target.value)} disabled={!customerId}><option value="">Araç seçin</option>{filteredVehicles.map(v => <option value={v.id} key={v.id}>{v.plate} · {v.make} {v.model}</option>)}</select></label></div>
    <label>Tarih<input type="date" value={date} min={localDateInput()} max={inDaysInput(90)} required onChange={e => setDate(e.target.value)} /></label>
    <SlotPicker data={data} loading={loading} error={error} selected={startsAt} onSelect={setStartsAt} />
    <label>Servis nedeni<input name="reason" required placeholder="Periyodik bakım" /></label>
    <div className="inline-note"><span>i</span> Liste yalnızca o gün gerçekten müsait olan saatleri gösterir. Dolu saatler seçilemez.</div>
    <div className="modal-actions"><button type="button" className="button button-light" onClick={close}>Vazgeç</button><button className="button button-primary" disabled={!startsAt}>Randevuyu kaydet</button></div>
  </form></Modal>
}

export function AppointmentSettingsModal({ close, act }: { close: () => void; act: Act }) {
  const [settings, setSettings] = useState<any>(null)
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5, 6])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  useEffect(() => {
    let alive = true
    setLoading(true); setError('')
    void api<any>('/appointments/settings')
      .then(value => {
        if (!alive) return
        setSettings(value)
        const parsed = String(value.workingDays || '').split(',').map(Number).filter((day: number) => day >= 1 && day <= 7)
        setDays(parsed.length ? parsed : [1, 2, 3, 4, 5, 6])
      })
      .catch(e => { if (alive) setError(e instanceof Error ? e.message : 'Müsaitlik ayarları yüklenemedi.') })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [])
  const toggleDay = (day: number) => setDays(old => old.includes(day) ? old.filter(value => value !== day) : [...old, day].sort((a, b) => a - b))
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const saved = await act(() => api('/appointments/settings', {
      method: 'PUT',
      body: JSON.stringify({
        openTime: data.get('openTime'),
        closeTime: data.get('closeTime'),
        slotMinutes: Number(data.get('slotMinutes')),
        capacityPerSlot: Number(data.get('capacityPerSlot')),
        workingDays: days,
      }),
    }), 'Randevu müsaitlik ayarları kaydedildi.')
    if (saved) close()
  }
  return <Modal title="Randevu müsaitlik ayarları" close={close}>
    {loading ? <div className="empty">Ayarlar yükleniyor…</div> : error ? <div className="modal-form"><div className="form-error" role="alert">{error}</div></div> : settings && <form className="modal-form" onSubmit={e => void submit(e)}>
      <div className="form-grid">
        <label>Açılış saati<input name="openTime" type="time" required defaultValue={settings.openTime || '09:00'} /></label>
        <label>Kapanış saati<input name="closeTime" type="time" required defaultValue={settings.closeTime || '18:00'} /></label>
        <label>Randevu aralığı<select name="slotMinutes" defaultValue={String(settings.slotMinutes || 30)}><option value="15">15 dakika</option><option value="30">30 dakika</option><option value="45">45 dakika</option><option value="60">60 dakika</option><option value="90">90 dakika</option><option value="120">120 dakika</option></select></label>
        <label>Aynı saatte kapasite<input name="capacityPerSlot" type="number" min="1" max="20" step="1" required defaultValue={settings.capacityPerSlot || 2} /></label>
      </div>
      <div className="settings-day-picker">
        <span>Çalışma günleri</span>
        <div className="day-chips">{appointmentWeekdays.map(day => <button type="button" key={day.value} className={`day-chip ${days.includes(day.value) ? 'selected' : ''}`} onClick={() => toggleDay(day.value)}>{day.label}</button>)}</div>
      </div>
      <div className="inline-note"><span>i</span> Aynı saat diliminde en fazla kapasite kadar araç randevu alabilir. Dolu dilimler müşteri portalında hiç gösterilmez; kapasite dolduğunda sistem en yakın uygun saatleri önerir.</div>
      <div className="modal-actions"><button type="button" className="button button-light" onClick={close}>Vazgeç</button><button className="button button-primary" disabled={!days.length}>Ayarları kaydet</button></div>
    </form>}
  </Modal>
}

