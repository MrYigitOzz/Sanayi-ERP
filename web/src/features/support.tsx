import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api, json } from '../lib/api'
import type { Act } from '../lib/feedback'
import { date } from '../lib/format'
import { Empty, LoadAlert, Modal, PageHeading, StatCard } from '../components/ui'

const statusLabel = (status: string) => status === 'Open' ? 'Açık' : status === 'InProgress' ? 'İşlemde' : status === 'Resolved' ? 'Çözüldü' : status

export function SupportPage({ act }: { act: Act }) {
  const [tickets, setTickets] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    setLoading(true); setError('')
    try { setTickets(await api<any[]>('/support/tickets')) }
    catch (e) { setError(e instanceof Error ? e.message : 'Destek talepleri yüklenemedi.') }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const saved = await act(() => api('/support/tickets', json({ subject: data.get('subject'), message: data.get('message') })), 'Destek talebiniz iletildi.')
    if (saved) { form.reset(); await load() }
  }
  return <>
    <PageHeading eyebrow="DESTEK" title="Destek talepleri" description="Sorununuzu platform ekibine iletin; yanıtlar bu sayfada görünür." />
    <LoadAlert message={error} busy={loading} retry={() => void load()} />
    <div className="support-layout">
      <section className="panel support-form-panel">
        <div className="panel-head"><div><h2>Yeni talep</h2><p>Konuyu ve sorunu kısaca yazın.</p></div></div>
        <form className="modal-form support-form" onSubmit={e => void submit(e)}>
          <label>Konu<input name="subject" required maxLength={160} placeholder="Örn. Teslimatta kasa kaydı oluşmadı" /></label>
          <label>Mesaj<textarea name="message" rows={6} required maxLength={4000} placeholder="Ne oldu, hangi ekranda, hangi işlem sırasında? Hata mesajı varsa ekleyin." /></label>
          <div className="modal-actions"><button className="button button-primary">Talebi gönder</button></div>
        </form>
      </section>
      <section className="panel table-panel support-list-panel">
        <div className="panel-head"><div><h2>Taleplerim <span className="count-pill">{tickets.length}</span></h2><p>Son 100 talep · yanıtlar burada</p></div><button type="button" className="button button-light button-small" onClick={() => void load()} disabled={loading}>↻ Yenile</button></div>
        {tickets.length ? <div className="support-ticket-list">{tickets.map(ticket => <article className="support-ticket" key={ticket.id}>
          <div className="support-ticket-head"><b>{ticket.subject}</b><span className={`support-status status-${String(ticket.status).toLowerCase()}`}>{statusLabel(ticket.status)}</span>{ticket.priority === 'High' && <span className="support-priority">Yüksek öncelik</span>}</div>
          <small>{date(ticket.createdAt)}{ticket.createdByName ? ` · ${ticket.createdByName}` : ''}</small>
          <p>{ticket.message}</p>
          {ticket.response && <div className="support-response"><b>Platform yanıtı{ticket.respondedByName ? ` · ${ticket.respondedByName}` : ''}</b><p>{ticket.response}</p>{ticket.respondedAt && <small>{date(ticket.respondedAt)}</small>}</div>}
        </article>)}</div> : <Empty title="Henüz destek talebi yok" body="Soldaki formdan ilk talebinizi oluşturun." />}
      </section>
    </div>
  </>
}

export function SupportTicketsPage({ act }: { act: Act }) {
  const [rows, setRows] = useState<any[]>([])
  const [statusFilter, setStatusFilter] = useState('')
  const [sort, setSort] = useState('newest')
  const [priorityFilter, setPriorityFilter] = useState('')
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [activeId, setActiveId] = useState('')
  const [response, setResponse] = useState('')
  const [status, setStatus] = useState('Open')
  const [busy, setBusy] = useState(false)
  const load = useCallback(async () => {
    setLoading(true); setError('')
    try { setRows(await api<any[]>(`/platform/support-tickets${statusFilter ? `?status=${statusFilter}` : ''}`)) }
    catch (e) { setError(e instanceof Error ? e.message : 'Destek talepleri yüklenemedi.') }
    finally { setLoading(false) }
  }, [statusFilter])
  useEffect(() => { void load() }, [load])
  const openTicket = (ticket: any) => {
    if (activeId === ticket.id) { setActiveId(''); return }
    setActiveId(ticket.id); setResponse(ticket.response || ''); setStatus(ticket.status)
  }
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!activeId || busy) return
    setBusy(true)
    const saved = await act(() => api(`/platform/support-tickets/${activeId}`, { method: 'PUT', body: JSON.stringify({ status, response }) }), 'Destek talebi güncellendi.')
    setBusy(false)
    if (saved) { setActiveId(''); setResponse(''); await load() }
  }
  const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0)
  const weekStart = dayStart.getTime() - 6 * 86400000
  const since = (value: any, from: number) => Boolean(value) && new Date(value).getTime() >= from
  const stats = {
    todayIncoming: rows.filter(row => since(row.createdAt, dayStart.getTime())).length,
    weekIncoming: rows.filter(row => since(row.createdAt, weekStart)).length,
    todayResolved: rows.filter(row => since(row.resolvedAt, dayStart.getTime())).length,
    weekResolved: rows.filter(row => since(row.resolvedAt, weekStart)).length
  }
  const searchedRows = rows
    .filter(row => !priorityFilter || row.priority === priorityFilter)
    .filter(row => {
      if (!query.trim()) return true
      const value = query.trim().toLocaleLowerCase('tr-TR')
      return `${row.tenantName || ''} ${row.subject || ''} ${row.message || ''} ${row.createdByName || ''}`.toLocaleLowerCase('tr-TR').includes(value)
    })
  const sortedRows = [...searchedRows].sort((a, b) => {
    if (sort === 'priority') {
      const rank = (b.priority === 'High' ? 1 : 0) - (a.priority === 'High' ? 1 : 0)
      if (rank !== 0) return rank
    }
    const diff = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    return sort === 'oldest' ? -diff : diff
  })
  return <>
    <PageHeading eyebrow="PLATFORM YÖNETİMİ" title="Destek talepleri" description="İşletmelerden gelen talepleri yanıtlayın ve durumlarını güncelleyin." />
    <div className="stats-grid">
      <StatCard label="Bugün gelen" value={stats.todayIncoming} icon="↧" tone="blue" />
      <StatCard label="Bu hafta gelen" value={stats.weekIncoming} icon="▤" tone="green" />
      <StatCard label="Bugün çözülen" value={stats.todayResolved} icon="✓" tone="amber" />
      <StatCard label="Bu hafta çözülen" value={stats.weekResolved} icon="✓" tone="purple" />
    </div>
    <section className="panel">
    <div className="modal-form">
      <div className="support-toolbar">
        <div className="segmented support-status-filter">
          {[['', 'Tümü'], ['Open', 'Açık'], ['InProgress', 'İşlemde'], ['Resolved', 'Çözüldü']].map(([value, label]) => <button key={value} type="button" className={statusFilter === value ? 'selected' : ''} onClick={() => setStatusFilter(value)}>{label}</button>)}
        </div>
        <div className="support-toolbar-right">
          <input className="support-search" value={query} onChange={e => setQuery(e.target.value)} placeholder="İşletme, konu veya mesaj ara" aria-label="Destek taleplerinde ara" />
          <select value={priorityFilter} onChange={e => setPriorityFilter(e.target.value)} aria-label="Önceliğe göre filtrele"><option value="">Tüm öncelikler</option><option value="High">Yüksek öncelik</option><option value="Normal">Normal</option></select>
          <select value={sort} onChange={e => setSort(e.target.value)} aria-label="Sıralama"><option value="newest">Yeniden eskiye</option><option value="oldest">Eskiden yeniye</option><option value="priority">Yüksek öncelikli</option></select>
        </div>
      </div>
      {error && <div className="form-error" role="alert">{error}</div>}
      {loading ? <div className="empty">Talepler yükleniyor…</div> : rows.length ? <div className="support-ticket-list">{sortedRows.map(ticket => <article className={`support-ticket${ticket.id === activeId ? ' is-active' : ''}`} key={ticket.id}>
        <div className="support-ticket-head"><b>{ticket.subject}</b><span className={`support-status status-${String(ticket.status).toLowerCase()}`}>{statusLabel(ticket.status)}</span>{ticket.priority === 'High' && <span className="support-priority">Yüksek öncelik</span>}</div>
        <small>{ticket.tenantName || 'İşletme'} · {date(ticket.createdAt)}{ticket.createdByName ? ` · ${ticket.createdByName}` : ''}</small>
        <p>{ticket.message}</p>
        {ticket.response && <div className="support-response"><b>Yanıt{ticket.respondedByName ? ` · ${ticket.respondedByName}` : ''}</b><p>{ticket.response}</p></div>}
        <div className="support-ticket-actions"><button type="button" className="button button-light button-small" onClick={() => openTicket(ticket)}>{ticket.id === activeId ? 'Formu kapat' : 'Yanıtla / durum'}</button></div>
        {ticket.id === activeId && <form className="support-reply" onSubmit={e => void save(e)}>
          <div className="support-reply-status"><span className="field-label">Durum</span><div className="segmented">{['Open', 'InProgress', 'Resolved'].map(value => <button key={value} type="button" className={status === value ? 'selected' : ''} onClick={() => setStatus(value)}>{statusLabel(value)}</button>)}</div></div>
          <label>Yanıt<textarea rows={3} maxLength={4000} value={response} onChange={e => setResponse(e.target.value)} placeholder="Kullanıcıya gösterilecek yanıt" /></label>
          <div className="modal-actions"><button type="button" className="button button-light button-small" onClick={() => setActiveId('')}>Vazgeç</button><button className="button button-primary button-small" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</button></div>
        </form>}
      </article>)}</div> : <Empty title="Destek talebi yok" body="Bu filtrede talep bulunmuyor." />}
    </div>
  </section>
  </>
}
