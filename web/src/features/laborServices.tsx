import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api, json } from '../lib/api'
import type { Act } from '../lib/feedback'
import { money } from '../lib/format'
import { FieldLabel, Modal } from '../components/ui'

export function LaborServicesModal({ close, act, branches }: { close: () => void; act: Act; branches: any[] }) {
  const [rows, setRows] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<any>(null)
  const [name, setName] = useState('')
  const [defaultPrice, setDefaultPrice] = useState('0')
  const [note, setNote] = useState('')
  const [isActive, setIsActive] = useState(true)
  const [branchPrices, setBranchPrices] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const load = useCallback(async () => {
    setLoading(true); setError('')
    try { setRows(await api<any[]>('/labor-services')) }
    catch (e) { setError(e instanceof Error ? e.message : 'İşçilik hizmetleri yüklenemedi.') }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])
  const startEdit = async (row: any | null) => {
    setEditing(row)
    setName(row?.name || '')
    setDefaultPrice(String(row?.defaultPrice ?? 0))
    setNote(row?.note || '')
    setIsActive(row?.isActive ?? true)
    setBranchPrices({})
    if (row?.id && branches.length) {
      try {
        const prices = await api<any[]>(`/labor-services/${row.id}/branch-prices`)
        setBranchPrices(Object.fromEntries(prices.map(price => [price.branchId, String(price.salePrice)])))
      } catch { /* branch prices are optional */ }
    }
  }
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    const payload = {
      name,
      defaultPrice: Number(defaultPrice) || 0,
      note: note.trim() || null,
      isActive,
      branchPrices: Object.entries(branchPrices).filter(([, value]) => value.trim() !== '').map(([branchId, value]) => ({ branchId, salePrice: Number(value) || 0 }))
    }
    const saved = editing
      ? await act(() => api(`/labor-services/${editing.id}`, { method: 'PUT', body: JSON.stringify(payload) }), 'İşçilik hizmeti güncellendi.')
      : await act(() => api('/labor-services', json(payload)), 'İşçilik hizmeti eklendi.')
    setBusy(false)
    if (saved) { await startEdit(null); await load() }
  }
  return <Modal title="İşçilik hizmetleri" close={close} wide>
    <div className="modal-form">
      <div className="template-form-head"><b>Hizmet kataloğu</b><small>İş emri işçilik satırlarında seçilebilir; şube fiyatı tanımlıysa o şubede o fiyat önerilir.</small></div>
      {loading ? <div className="empty">Hizmetler yükleniyor…</div>
        : error ? <div className="form-error" role="alert">{error}</div>
        : rows.length ? <div className="announcement-admin-list">{rows.map(row => <div className={`announcement-admin-row${row.isActive ? '' : ' is-off'}`} key={row.id}>
          <div className="announcement-admin-copy"><b>{row.name}</b><small>{row.note || 'Not yok'}</small><small>Varsayılan {money(row.defaultPrice)} · Bu şubede {money(row.effectivePrice)}{row.isBranchOverride ? ' (şube fiyatı)' : ''} · {row.isActive ? 'aktif' : 'kapalı'}</small></div>
          <div className="announcement-admin-actions"><button type="button" className="button button-light button-small" onClick={() => void startEdit(row)}>Düzenle</button></div>
        </div>)}</div> : <div className="maintenance-empty"><span>◷</span><div><b>Henüz işçilik hizmeti yok</b><small>Aşağıdaki formdan ekleyin.</small></div></div>}
      <form className="announcement-form" onSubmit={e => void submit(e)}>
        <div className="template-form-head"><b>{editing ? 'Hizmeti düzenle' : 'Yeni işçilik hizmeti'}</b><small>Ad ve varsayılan fiyat zorunludur.</small></div>
        <div className="form-grid">
          <label className="span-two"><FieldLabel required>Hizmet adı</FieldLabel><input value={name} onChange={e => setName(e.target.value)} required maxLength={120} placeholder="Örn. Periyodik bakım işçiliği" /></label>
          <label><FieldLabel required>Varsayılan fiyat (₺)</FieldLabel><input type="number" min="0" step="0.01" value={defaultPrice} onChange={e => setDefaultPrice(e.target.value)} required /></label>
          {editing && <label className="checkbox-row"><input type="checkbox" checked={isActive} onChange={e => setIsActive(e.target.checked)} /> Hizmet aktif</label>}
          <label className="span-two">Not<input value={note} onChange={e => setNote(e.target.value)} maxLength={300} placeholder="İsteğe bağlı açıklama" /></label>
        </div>
        {editing && branches.length > 0 && <div className="branch-price-editor">
          <span className="field-label">Şube işçilik fiyatları</span>
          <small className="field-hint">Boş bırakılan şube varsayılan fiyatı kullanır.</small>
          {branches.map(branch => <label className="branch-price-row" key={branch.id}><span>{branch.name}</span><input type="number" min="0" step="0.01" value={branchPrices[branch.id] ?? ''} placeholder={defaultPrice} onChange={e => setBranchPrices(current => ({ ...current, [branch.id]: e.target.value }))} /></label>)}
        </div>}
        <div className="template-form-actions">
          {editing && <button type="button" className="button button-light" onClick={() => void startEdit(null)}>Yeniye geç</button>}
          <button className="button button-primary" disabled={busy}>{busy ? 'Kaydediliyor…' : editing ? 'Değişiklikleri kaydet' : 'Hizmeti ekle'}</button>
        </div>
      </form>
    </div>
  </Modal>
}
