export type MaintenanceFollowUp = {
  activityId: string
  workOrderId: string
  workOrderNumber: string
  plate: string
  make?: string | null
  model?: string | null
  customerName: string
  customerEmail?: string | null
  summary: string
  dueAtMileage?: number | null
  dueAt?: string | null
  latestMileage?: number | null
  status: 'Due' | 'DueSoon' | 'Scheduled' | string
  reminderQueuedAt?: string | null
}

const dateLabel = (value?: string | null) => {
  if (!value) return ''
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? '' : new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: 'short', year: 'numeric' }).format(parsed)
}
const kmLabel = (value?: number | null) => value == null ? '' : `${new Intl.NumberFormat('tr-TR').format(value)} km`
const statusLabel: Record<string, string> = { Due: 'Zamanı geldi', DueSoon: 'Yaklaşıyor', Scheduled: 'Planlı' }

function dueLabel(row: MaintenanceFollowUp) {
  const bits: string[] = []
  if (row.dueAt) bits.push(dateLabel(row.dueAt))
  if (row.dueAtMileage != null) bits.push(row.latestMileage != null ? `${kmLabel(row.dueAtMileage)} (son ${kmLabel(row.latestMileage)})` : kmLabel(row.dueAtMileage))
  return bits.join(' · ')
}

export default function MaintenancePanel({ rows, onOpenOrder }: { rows: MaintenanceFollowUp[]; onOpenOrder?: (workOrderId: string) => void }) {
  const visible = rows.slice(0, 6)
  const dueCount = rows.filter(row => row.status === 'Due').length
  return <section className="panel maintenance-panel">
    <div className="panel-head">
      <div><h2>Bakım hatırlatmaları</h2><p>Sonraki bakımı yaklaşan araçlar · e-posta hatırlatması otomatik kuyruğa alınır</p></div>
      <span className="count-pill">{dueCount > 0 ? `${dueCount} acil` : rows.length}</span>
    </div>
    {visible.length ? <div className="maintenance-list">
      {visible.map(row => {
        const content = <>
          <span className={`maintenance-state maintenance-${row.status.toLowerCase()}`}>{statusLabel[row.status] || row.status}</span>
          <span className="maintenance-copy">
            <b>{row.plate} · {row.customerName}</b>
            <small>{row.summary}{row.dueAt || row.dueAtMileage != null ? ` · ${dueLabel(row)}` : ''}</small>
          </span>
          <span className="maintenance-side">
            <small>{row.workOrderNumber}</small>
            {row.reminderQueuedAt ? <em title="Müşteriye hatırlatma e-postası kuyruğa alındı">✉ gönderildi</em> : row.customerEmail ? <em className="muted">otomatik</em> : <em className="muted">e-posta yok</em>}
          </span>
        </>
        return onOpenOrder
          ? <button type="button" className="maintenance-row" key={row.activityId} onClick={() => onOpenOrder(row.workOrderId)}>{content}</button>
          : <div className="maintenance-row" key={row.activityId}>{content}</div>
      })}
    </div> : <div className="maintenance-empty"><span>◷</span><div><b>Yaklaşan bakım yok</b><small>İş emrinde “Sonraki bakım” kaydı girildiğinde tarih veya kilometreye göre burada listelenir.</small></div></div>}
    {rows.length > visible.length && <div className="panel-foot"><span>{rows.length} kayıttan ilk {visible.length} tanesi gösteriliyor</span><span>En yakın bakımlar üstte</span></div>}
  </section>
}
