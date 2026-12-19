import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api, json } from '../lib/api'
import type { Act } from '../lib/feedback'
import { date, partOptionLabel, qty } from '../lib/format'
import { Modal } from '../components/ui'

type TransferLineDraft = { partId: string; quantity: string }
const emptyTransferLine = (): TransferLineDraft => ({ partId: '', quantity: '1' })

export function StockTransferModal({ close, act, parts, branches, currentBranchId }: { close: () => void; act: Act; parts: any[]; branches: any[]; currentBranchId?: string }) {
  const [rows, setRows] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [fromBranchId, setFromBranchId] = useState(currentBranchId || branches.find(branch => branch.isDefault)?.id || branches[0]?.id || '')
  const [toBranchId, setToBranchId] = useState('')
  const [note, setNote] = useState('')
  const [lines, setLines] = useState<TransferLineDraft[]>([emptyTransferLine()])
  const [busy, setBusy] = useState(false)
  const load = useCallback(async () => {
    setLoading(true); setError('')
    try { setRows(await api<any[]>('/stock-transfers')) }
    catch (e) { setError(e instanceof Error ? e.message : 'Transferler yüklenemedi.') }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])
  const updateLine = (index: number, patch: Partial<TransferLineDraft>) =>
    setLines(current => current.map((line, i) => i === index ? { ...line, ...patch } : line))
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    if (!fromBranchId || !toBranchId || fromBranchId === toBranchId) { setError('Farklı bir hedef şube seçin.'); return }
    const payloadLines = lines.filter(line => line.partId).map(line => ({ partId: line.partId, quantity: Number(line.quantity) || 0 }))
    if (!payloadLines.length || payloadLines.some(line => line.quantity <= 0)) { setError('En az bir parça ve pozitif miktar girin.'); return }
    setBusy(true); setError('')
    const saved = await act(() => api('/stock-transfers', json({ fromBranchId, toBranchId, note: note.trim() || null, lines: payloadLines })), 'Transfer oluşturuldu; stok kaynak şubeden düşüldü.')
    setBusy(false)
    if (saved) { setLines([emptyTransferLine()]); setNote(''); await load() }
  }
  const receive = async (row: any) => {
    if (await act(() => api(`/stock-transfers/${row.id}/receive`, { method: 'POST' }), 'Transfer teslim alındı; stok hedef şubeye eklendi.')) await load()
  }
  const cancel = async (row: any) => {
    if (await act(() => api(`/stock-transfers/${row.id}/cancel`, { method: 'POST' }), 'Transfer iptal edildi; stok kaynak şubeye döndü.')) await load()
  }
  return <Modal title="Şubeler arası transfer" close={close} wide>
    <div className="modal-form">
      <div className="template-form-head"><b>Transferler</b><small>Gönderim kaynak şubeden stoğu düşer; teslim alınca hedef şubeye eklenir.</small></div>
      {loading ? <div className="empty">Transferler yükleniyor…</div>
        : rows.length ? <div className="transfer-list">{rows.map(row => <div className={`transfer-row transfer-${String(row.status).toLowerCase()}`} key={row.id}>
          <div className="transfer-copy"><b>{row.number} · {row.fromBranch} → {row.toBranch}</b><small>{date(row.createdAt)} · {row.lines.length} kalem{row.note ? ` · ${row.note}` : ''}</small><small>{row.lines.map((line: any) => `${line.name} × ${qty(line.quantity)}`).join(', ')}</small></div>
          <span className={`transfer-status transfer-status-${String(row.status).toLowerCase()}`}>{row.status === 'Sent' ? 'Yolda' : row.status === 'Received' ? 'Teslim alındı' : 'İptal'}</span>
          <div className="transfer-actions">{row.status === 'Sent' && <><button type="button" className="button button-primary button-small" onClick={() => void receive(row)}>Teslim al</button><button type="button" className="button button-light button-small" onClick={() => void cancel(row)}>İptal</button></>}</div>
        </div>)}</div> : <div className="maintenance-empty"><span>◷</span><div><b>Henüz transfer yok</b><small>Aşağıdan ilk transferi oluşturun.</small></div></div>}
      {error && <div className="form-error" role="alert">{error}</div>}
      <form className="transfer-form" onSubmit={e => void submit(e)}>
        <div className="template-form-head"><b>Yeni transfer</b><small>Kaynak ve hedef şubeyi, ardından parçaları seçin.</small></div>
        <div className="form-grid">
          <label>Kaynak şube<select value={fromBranchId} onChange={e => setFromBranchId(e.target.value)}>{branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
          <label>Hedef şube<select value={toBranchId} onChange={e => setToBranchId(e.target.value)}><option value="">Hedef seçin</option>{branches.filter(branch => branch.id !== fromBranchId).map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
          <label className="span-two">Not<input value={note} onChange={e => setNote(e.target.value)} maxLength={300} placeholder="İsteğe bağlı" /></label>
        </div>
        <div className="transfer-lines">{lines.map((line, index) => <div className="transfer-line" key={index}>
          <select value={line.partId} onChange={e => updateLine(index, { partId: e.target.value })} aria-label={`${index + 1}. parça`}><option value="">Parça seçin</option>{parts.map(part => <option key={part.id} value={part.id}>{partOptionLabel(part)}</option>)}</select>
          <input type="number" min="0.001" step="any" value={line.quantity} onChange={e => updateLine(index, { quantity: e.target.value })} aria-label={`${index + 1}. miktar`} placeholder="Miktar" />
          <button type="button" className="line-action line-action-danger" aria-label={`${index + 1}. kalemi kaldır`} disabled={lines.length === 1} onClick={() => setLines(current => current.filter((_, i) => i !== index))}>✕</button>
        </div>)}</div>
        <div className="template-form-actions"><button type="button" className="button button-light" onClick={() => setLines(current => [...current, emptyTransferLine()])}>＋ Kalem ekle</button><button className="button button-primary" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Transferi oluştur'}</button></div>
      </form>
    </div>
  </Modal>
}
