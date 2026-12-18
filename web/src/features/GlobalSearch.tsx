import { useEffect, useMemo, useRef, useState } from 'react'

export type GlobalSearchNavItem = { key: string; label: string }

type Entry = { key: string; group: string; label: string; sub?: string; run: () => void }

/**
 * Ctrl+K command palette. It only renders results and forwards actions; the API call,
 * navigation and order opening are provided by the host page so the component stays
 * independent of the application shell.
 */
export default function GlobalSearch({ navItems, onNavigate, onOpenOrder, onSearch }: {
  navItems: GlobalSearchNavItem[]
  onNavigate: (key: string, searchTerm?: string) => void
  onOpenOrder: (id: string) => void
  onSearch: (query: string) => Promise<any>
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<any>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setOpen(value => !value)
      }
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    if (!open) return
    setQuery(''); setResults(null); setError(''); setActive(0)
    const timer = window.setTimeout(() => inputRef.current?.focus(), 30)
    return () => window.clearTimeout(timer)
  }, [open])

  useEffect(() => {
    if (!open) return
    const trimmed = query.trim()
    if (trimmed.length < 2) { setResults(null); setLoading(false); setError(''); return }
    let alive = true
    setLoading(true)
    const timer = window.setTimeout(() => {
      onSearch(trimmed)
        .then(data => { if (alive) { setResults(data); setLoading(false) } })
        .catch((e: unknown) => { if (alive) { setError(e instanceof Error ? e.message : 'Arama yapılamadı.'); setLoading(false) } })
    }, 220)
    return () => { alive = false; window.clearTimeout(timer) }
  }, [query, open, onSearch])

  const entries = useMemo(() => {
    const list: Entry[] = []
    const lowered = query.trim().toLocaleLowerCase('tr-TR')
    navItems
      .filter(item => !lowered || item.label.toLocaleLowerCase('tr-TR').includes(lowered))
      .slice(0, lowered ? 4 : navItems.length)
      .forEach(item => list.push({ key: `nav:${item.key}`, group: 'Sayfalar', label: item.label, run: () => onNavigate(item.key) }))
    if (results) {
      for (const row of results.customers || [])
        list.push({ key: `customer:${row.id}`, group: 'Müşteriler', label: row.name, sub: [row.phone, row.email].filter(Boolean).join(' · '), run: () => onNavigate('customers', row.name) })
      for (const row of results.vehicles || [])
        list.push({ key: `vehicle:${row.id}`, group: 'Araçlar', label: row.plate, sub: [row.make, row.model, row.modelYear].filter(Boolean).join(' '), run: () => onNavigate('customers', row.plate) })
      for (const row of results.workOrders || [])
        list.push({ key: `order:${row.id}`, group: 'İş emirleri', label: row.number, sub: [row.customer, row.plate, row.status].filter(Boolean).join(' · '), run: () => onOpenOrder(row.id) })
      for (const row of results.parts || [])
        list.push({ key: `part:${row.id}`, group: 'Stok', label: [row.name, row.size].filter(Boolean).join(' · '), sub: `${row.sku} · ${row.quantityOnHand} ${row.unit || 'adet'}`, run: () => onNavigate('inventory', row.sku) })
    }
    return list
  }, [query, navItems, results, onNavigate, onOpenOrder])

  useEffect(() => { setActive(current => Math.min(current, Math.max(0, entries.length - 1))) }, [entries.length])
  useEffect(() => {
    listRef.current?.querySelector('.command-item.active')?.scrollIntoView({ block: 'nearest' })
  }, [active, entries])

  const close = () => setOpen(false)
  const runEntry = (entry?: Entry) => { if (!entry) return; close(); entry.run() }

  if (!open) return null
  let flatIndex = -1
  return <div className="modal-backdrop command-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) close() }}>
    <div className="command-palette" role="dialog" aria-modal="true" aria-label="Genel arama">
      <div className="command-input-row">
        <span className="command-icon" aria-hidden="true">⌕</span>
        <input
          ref={inputRef}
          value={query}
          onChange={event => setQuery(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'ArrowDown') { event.preventDefault(); setActive(index => Math.min(index + 1, entries.length - 1)) }
            if (event.key === 'ArrowUp') { event.preventDefault(); setActive(index => Math.max(index - 1, 0)) }
            if (event.key === 'Enter') { event.preventDefault(); runEntry(entries[active]) }
            if (event.key === 'Escape') close()
          }}
          placeholder="Müşteri, plaka, iş emri veya sayfa ara…"
          aria-label="Genel arama"
        />
        <kbd>Ctrl K</kbd>
      </div>
      <div className="command-results" ref={listRef}>
        {loading && <div className="command-state">Aranıyor…</div>}
        {error && <div className="command-state command-error">{error}</div>}
        {!loading && !error && entries.length === 0 && <div className="command-state">Sonuç bulunamadı. Farklı bir ad, plaka veya iş emri numarası deneyin.</div>}
        {!loading && entries.map(entry => {
          flatIndex += 1
          const index = flatIndex
          const showGroup = index === 0 || entries[index - 1].group !== entry.group
          return <div key={entry.key}>
            {showGroup && <div className="command-group">{entry.group}</div>}
            <button type="button" className={`command-item ${index === active ? 'active' : ''}`} onMouseEnter={() => setActive(index)} onClick={() => runEntry(entry)}>
              <span className="command-item-main"><b>{entry.label}</b>{entry.sub && <small>{entry.sub}</small>}</span>
              <span className="command-enter" aria-hidden="true">↵</span>
            </button>
          </div>
        })}
      </div>
      <div className="command-foot"><span><kbd>↑</kbd><kbd>↓</kbd> gezin</span><span><kbd>↵</kbd> aç</span><span><kbd>esc</kbd> kapat</span></div>
    </div>
  </div>
}
