import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { API, api, json } from '../lib/api'
import { date } from '../lib/format'
import type { Act } from '../lib/feedback'
import { Empty, FieldLabel, LoadAlert, PageHeading } from '../components/ui'

type ImportKind = 'customers' | 'vehicles' | 'inventory'
type ImportManualField = { key: string; label: string; required?: boolean; type?: string; placeholder?: string; wide?: boolean; inputMode?: 'numeric' | 'decimal' | 'text' }
const importKindLabels: Record<ImportKind, string> = { customers: 'Müşteriler', vehicles: 'Araçlar', inventory: 'Stok kartları' }
const importKindHelp: Record<ImportKind, string> = {
  customers: 'Müşteri bilgileri ve varsa aracı aynı satırda aktarılır. Telefon veya e-posta ile eşleşen mevcut müşteri tekrar oluşturulmaz; yeni plaka varsa müşteriye bağlanır.',
  vehicles: 'Araçlar mevcut müşterilere bağlanır. Müşteriyi telefon veya e-posta ile belirtin; ad tek başına kullanılacaksa eşleşmenin tek olması gerekir.',
  inventory: 'Stok kodu zorunludur. Aynı stok kodu veya barkod tekrar aktarılmaz; mevcut kartlar atlanır.',
}
const importManualFields: Record<ImportKind, ImportManualField[]> = {
  customers: [
    { key: 'firstName', label: 'Ad' }, { key: 'lastName', label: 'Soyad' }, { key: 'companyName', label: 'Firma' },
    { key: 'phone', label: 'Telefon', type: 'tel', placeholder: '0532 000 00 00' }, { key: 'email', label: 'E-posta', type: 'email' },
    { key: 'plate', label: 'Plaka', placeholder: '34 ABC 123' }, { key: 'make', label: 'Marka' }, { key: 'model', label: 'Model' },
    { key: 'modelYear', label: 'Model yılı', type: 'number', inputMode: 'numeric' }, { key: 'notes', label: 'Not', wide: true },
  ],
  vehicles: [
    { key: 'plate', label: 'Plaka', required: true, placeholder: '34 ABC 123' },
    { key: 'customerPhone', label: 'Müşteri telefonu', type: 'tel' }, { key: 'customerEmail', label: 'Müşteri e-postası', type: 'email' },
    { key: 'customerName', label: 'Müşteri adı', placeholder: 'Ayşe Yılmaz' }, { key: 'make', label: 'Marka' }, { key: 'model', label: 'Model' },
    { key: 'modelYear', label: 'Model yılı', type: 'number', inputMode: 'numeric' }, { key: 'vin', label: 'Şasi / VIN', wide: true },
  ],
  inventory: [
    { key: 'sku', label: 'Stok kodu', required: true }, { key: 'name', label: 'Parça adı', required: true },
    { key: 'barcode', label: 'Barkod' }, { key: 'size', label: 'Boyut / ölçü' }, { key: 'unit', label: 'Birim', placeholder: 'Adet, takım…' },
    { key: 'unitsPerPackage', label: 'Ambalaj adedi', inputMode: 'numeric' }, { key: 'quantityOnHand', label: 'Stok miktarı', inputMode: 'decimal' },
    { key: 'reorderLevel', label: 'Kritik stok', inputMode: 'decimal' }, { key: 'costPrice', label: 'Alış fiyatı', inputMode: 'decimal' },
    { key: 'salePrice', label: 'Satış fiyatı', inputMode: 'decimal' },
  ],
}
const importStatusLabels: Record<string, string> = { ready: 'Hazır', skip: 'Atlanacak', skipped: 'Atlandı', error: 'Hatalı', created: 'Oluşturuldu', linked: 'Bağlandı', failed: 'Başarısız' }
const newImportKey = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return `imp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}
const importRowSummary = (kind: ImportKind, row: any) => {
  const values = row.values || {}
  if (kind === 'customers') return [values.firstName || values.companyName, values.lastName].filter(Boolean).join(' ') || '—'
  if (kind === 'vehicles') return values.plate || '—'
  return values.name || '—'
}
export function DataImportPage({ act, canUseInventory }: { act: Act; canUseInventory: boolean }) {
  const kinds: ImportKind[] = canUseInventory ? ['customers', 'vehicles', 'inventory'] : ['customers', 'vehicles']
  const [kind, setKind] = useState<ImportKind>('customers')
  const [preview, setPreview] = useState<any>(null)
  const [mapping, setMapping] = useState<Record<string, string>>({})
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [manual, setManual] = useState<Record<string, string>>({})
  const [pasteText, setPasteText] = useState('')
  const [showPaste, setShowPaste] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [result, setResult] = useState<any>(null)
  const [history, setHistory] = useState<any[]>([])
  const lastUpload = useRef<{ file: File; fileName: string } | null>(null)

  const loadHistory = useCallback(async () => {
    try { setHistory(await api<any[]>('/imports?take=12')) } catch { /* history is optional */ }
  }, [])
  useEffect(() => { void loadHistory() }, [loadHistory])

  const resetTransient = () => {
    setPreview(null); setResult(null); setError(''); setSelected(new Set()); setMapping({}); lastUpload.current = null
  }
  const changeKind = (next: ImportKind) => {
    if (next === kind) return
    setKind(next); setManual({}); setPasteText(''); setShowPaste(false); resetTransient()
  }
  const previewUpload = async (file: File, overrideMapping?: Record<string, string>) => {
    setBusy('preview'); setError(''); setResult(null)
    try {
      const form = new FormData()
      form.append('kind', kind)
      form.append('file', file)
      if (overrideMapping) form.append('mapping', JSON.stringify(overrideMapping))
      const data = await api<any>('/imports/preview', { method: 'POST', body: form })
      setPreview(data)
      setMapping(Object.fromEntries((data.columns || []).map((column: any) => [column.header, column.field || ''])))
      const ready = (data.rows || []).map((row: any, index: number) => row.status === 'ready' ? index : -1).filter((index: number) => index >= 0)
      setSelected(new Set(ready))
      lastUpload.current = { file, fileName: file.name }
    } catch (e: any) {
      setError(e.message || 'Dosya okunamadı.')
    } finally { setBusy('') }
  }
  const chooseFile = (file?: File | null) => {
    if (!file) return
    if (file.size > 4 * 1024 * 1024) { setError('Dosya en fazla 4 MB olabilir.'); return }
    void previewUpload(file)
  }
  const previewPasted = () => {
    const text = pasteText.trim()
    if (!text) { setError('Önce tablo başlığını ve satırları yapıştırın.'); return }
    const file = new File([`\uFEFF${text}`], `manuel-${kind}.csv`, { type: 'text/csv;charset=utf-8' })
    void previewUpload(file)
  }
  const applyMapping = () => {
    if (!lastUpload.current) return
    void previewUpload(lastUpload.current.file, mapping)
  }
  const downloadTemplate = async () => {
    setError('')
    try {
      const response = await fetch(`${API}/imports/template/${kind}`, { credentials: 'include' })
      if (!response.ok) throw new Error('Şablon indirilemedi.')
      const url = URL.createObjectURL(await response.blob())
      const link = document.createElement('a')
      link.href = url
      link.download = kind === 'customers' ? 'musteriler-sablonu.csv' : kind === 'vehicles' ? 'araclar-sablonu.csv' : 'stok-sablonu.csv'
      document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(url)
    } catch (e: any) { setError(e.message || 'Şablon indirilemedi.') }
  }
  const allReady = preview ? (preview.rows || []).map((row: any, index: number) => row.status === 'ready' ? index : -1).filter((index: number) => index >= 0) : []
  const toggleRow = (index: number) => setSelected(current => {
    const next = new Set(current)
    next.has(index) ? next.delete(index) : next.add(index)
    return next
  })
  const commitPreview = async () => {
    if (!preview) return
    const rows = (preview.rows || []).filter((row: any, index: number) => selected.has(index) && row.status === 'ready')
      .map((row: any) => ({ rowNumber: row.rowNumber, values: row.values }))
    if (!rows.length) { setError('Aktarılacak hazır satır seçin.'); return }
    setBusy('commit'); setError('')
    try {
      await act(async () => {
        const data = await api<any>('/imports/commit', json({ kind, fileName: preview.fileName, idempotencyKey: newImportKey(), rows }))
        setResult(data); setPreview(null); lastUpload.current = null
        setSelected(new Set()); await loadHistory()
        return data
      }, data => data?.failedCount ? `${data.createdCount} kayıt oluşturuldu, ${data.failedCount} satır aktarılamadı.` : `${data?.createdCount || 0} kayıt oluşturuldu.`)
    } finally { setBusy('') }
  }
  const saveManual = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const values = Object.fromEntries(Object.entries(manual).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value !== ''))
    if (!Object.keys(values).length) { setError('Kaydetmek için en az bir alan doldurun.'); return }
    setBusy('manual'); setError('')
    try {
      await act(async () => {
        try {
          const data = await api<any>('/imports/commit', json({ kind, fileName: 'Manuel giriş', idempotencyKey: newImportKey(), rows: [{ rowNumber: 1, values }] }))
          setResult(data); setManual({}); await loadHistory()
          return data
        } catch (e: any) {
          const detail = e?.body?.errors?.[0]?.message
          throw detail ? new Error(detail) : e
        }
      }, 'Kayıt eklendi.')
    } finally { setBusy('') }
  }
  const fields = importManualFields[kind]

  return <>
    <PageHeading eyebrow="HIZLI KAYIT" title="Veri aktarımı" description="Excel, CSV veya elle yazdığınız listeleri önizleyerek müşteri, araç ve stok kayıtlarına dönüştürün." action={<div className="heading-actions"><button type="button" className="button button-light" onClick={() => void downloadTemplate()}>↓ Şablon indir</button><button type="button" className="button button-light" onClick={() => { resetTransient(); setManual({}); setPasteText('') }}>↻ Temizle</button></div>} />
    <div className="import-tabs" role="tablist" aria-label="Aktarım türü">
      {kinds.map(value => <button key={value} type="button" role="tab" aria-selected={kind === value} className={kind === value ? 'selected' : ''} onClick={() => changeKind(value)}>{importKindLabels[value]}<small>{value === 'customers' ? 'Müşteri + araç' : value === 'vehicles' ? 'Mevcut müşteriye araç' : 'Parça ve stok'}</small></button>)}
      {!canUseInventory && <span className="import-plan-note">Stok aktarımı planınızda kapalı.</span>}
    </div>
    <div className="inline-note"><span>i</span>{importKindHelp[kind]} Dosyalar yalnızca aktarım sırasında okunur; yüklediğiniz dosya sunucuda saklanmaz.</div>
    {error && <div className="load-alert has-error"><span>{error}</span><button type="button" className="text-button" onClick={() => setError('')}>Kapat</button></div>}
    <div className="import-layout">
      <section className="panel import-upload-panel">
        <div className="panel-head"><div><h2>Dosyadan veya yapıştırarak aktar</h2><p>.xlsx, .csv, .tsv veya .txt · en fazla 4 MB ve 2.000 satır</p></div><span className="import-file-icon">⇧</span></div>
        <div className="import-upload-body">
          <label className={`import-dropzone ${busy === 'preview' ? 'busy' : ''}`}>
            <input type="file" accept=".xlsx,.xlsm,.csv,.tsv,.txt" onChange={event => { chooseFile(event.target.files?.[0]); event.target.value = '' }} />
            <span className="import-drop-icon">⇧</span>
            <b>{busy === 'preview' ? 'Dosya okunuyor…' : 'Dosya seçin veya sürükleyin'}</b>
            <small>Excel’de “Farklı Kaydet → .xlsx” veya “CSV UTF-8” seçeneğini kullanabilirsiniz.</small>
          </label>
          <div className="import-or"><span>veya</span></div>
          <button type="button" className="button button-light button-wide" onClick={() => setShowPaste(value => !value)}>{showPaste ? 'Yapıştırma alanını kapat' : 'Tabloyu yapıştır / elle yaz'}</button>
          {showPaste && <div className="import-paste">
            <p>Başlık satırını koruyun; sütunları virgül, noktalı virgül veya sekme ile ayırabilirsiniz.</p>
            <textarea value={pasteText} onChange={event => setPasteText(event.target.value)} rows={6} placeholder={kind === 'inventory' ? 'Stok kodu;Parça adı;Stok;Alış fiyatı;Satış fiyatı\nFRN-1;Fren balatası;5;850,00;1.250,00' : 'Ad;Soyad;Telefon;Plaka\nAyşe;Yılmaz;0532 000 00 00;34 ABC 123'} />
            <button type="button" className="button button-primary button-small" disabled={!pasteText.trim() || busy !== ''} onClick={previewPasted}>Önizle</button>
          </div>}
        </div>
      </section>
      <section className="panel import-manual-panel">
        <div className="panel-head"><div><h2>Tek kayıt ekle</h2><p>Hızlı kayıt için alanları doldurun.</p></div></div>
        <form className="modal-form import-manual-form" onSubmit={saveManual}>
          <div className="form-grid">{fields.map(field => <label key={field.key} className={field.wide ? 'span-two' : ''}><FieldLabel required={field.required}>{field.label}</FieldLabel><input type={field.type || 'text'} inputMode={field.inputMode} value={manual[field.key] || ''} onChange={event => setManual(current => ({ ...current, [field.key]: event.target.value }))} placeholder={field.placeholder} required={field.required} /></label>)}</div>
          <div className="import-manual-foot"><small>Kayıt, dosya önizlemesiyle aynı doğrulamalardan geçer.</small><button className="button button-primary" disabled={busy !== ''}>{busy === 'manual' ? 'Kaydediliyor…' : 'Kaydet'}</button></div>
        </form>
      </section>
    </div>
    {result && <section className={`panel import-result ${result.failedCount ? 'has-errors' : ''}`}>
      <div className="panel-head"><div><h2>{result.failedCount ? 'Aktarım tamamlandı, bazı satırlar aktarılamadı' : 'Aktarım tamamlandı'}</h2><p>{result.fileName} · {date(result.createdAt) === '-' ? 'az önce' : date(result.createdAt)}</p></div><button type="button" className="text-button" onClick={() => setResult(null)}>Kapat</button></div>
      <div className="import-result-stats"><div><small>Oluşturulan</small><b>{result.createdCount}</b></div><div><small>Bağlanan</small><b>{result.linkedCount}</b></div><div><small>Atlanan</small><b>{result.skippedCount}</b></div><div className={result.failedCount ? 'danger' : ''}><small>Başarısız</small><b>{result.failedCount}</b></div></div>
      {!!(result.rows || []).filter((row: any) => row.status === 'failed').length && <div className="import-error-list">{result.rows.filter((row: any) => row.status === 'failed').slice(0, 20).map((row: any) => <div key={row.rowNumber}><b>Satır {row.rowNumber}</b><span>{row.message}</span></div>)}</div>}
    </section>}
    {preview && <section className="panel import-preview-panel">
      <div className="panel-head"><div><h2>Önizleme · {preview.fileName}</h2><p>{preview.totalRows} satır · {preview.readyRows} hazır · {preview.skippedRows} atlanacak · {preview.errorRows} hatalı</p></div><div className="panel-head-actions"><button type="button" className="button button-light button-small" disabled={busy !== ''} onClick={() => void previewUpload(lastUpload.current?.file || new File([''], 'empty.csv'), mapping)}>Eşleştirmeyi uygula</button><button type="button" className="button button-primary button-small" disabled={busy !== '' || !selected.size} onClick={() => void commitPreview()}>{busy === 'commit' ? 'Aktarılıyor…' : `Seçilen ${selected.size} satırı aktar`}</button></div></div>
      <div className="import-mapping">{preview.columns.map((column: any) => <label key={column.header}><span>{column.header}</span><select value={mapping[column.header] || ''} onChange={event => setMapping(current => ({ ...current, [column.header]: event.target.value }))}><option value="">Yok say</option>{(preview.fields || []).map((field: any) => <option key={field.key} value={field.key}>{field.label}{field.required ? ' *' : ''}</option>)}</select></label>)}</div>
      <div className="import-select-bar"><label><input type="checkbox" checked={allReady.length > 0 && selected.size === allReady.length} onChange={event => setSelected(event.target.checked ? new Set(allReady) : new Set())} /> Tüm hazır satırları seç</label><span>{selected.size} / {preview.readyRows} seçili</span></div>
      <div className="table-scroll import-table-scroll"><table className="import-table"><thead><tr><th></th><th>SATIR</th><th>{kind === 'inventory' ? 'STOK' : 'KAYIT'}</th><th>DETAY</th><th>DURUM</th></tr></thead><tbody>{preview.rows.map((row: any, index: number) => <tr key={row.rowNumber} className={row.status === 'error' ? 'import-row-error' : row.status === 'skip' ? 'import-row-skip' : ''}>
        <td><input type="checkbox" checked={selected.has(index)} disabled={row.status !== 'ready'} onChange={() => toggleRow(index)} aria-label={`Satır ${row.rowNumber}`} /></td>
        <td className="mono">{row.rowNumber}</td>
        <td><b>{importRowSummary(kind, row)}</b>{kind === 'customers' && <small>{[row.values.companyName, row.values.phone].filter(Boolean).join(' · ')}</small>}</td>
        <td><div className="import-detail">{kind === 'customers' && <><span>{row.values.phone || 'Telefon yok'}</span><span>{row.values.email || 'E-posta yok'}</span><span>{row.values.plate || 'Araç yok'}</span></>}{kind === 'vehicles' && <><span>{row.values.customerName || row.values.customerPhone || row.values.customerEmail || 'Müşteri belirtilmedi'}</span><span>{[row.values.make, row.values.model, row.values.modelYear].filter(Boolean).join(' · ') || 'Araç bilgisi yok'}</span></>}{kind === 'inventory' && <><span>{row.values.sku}</span><span>{[row.values.size, row.values.unit].filter(Boolean).join(' · ') || 'Birim yok'}</span><span>{row.values.quantityOnHand || '0'} adet · {row.values.salePrice ? `${row.values.salePrice} TL` : 'Fiyat yok'}</span></>}</div>{(row.errors.length > 0 || row.warnings.length > 0) && <div className="import-row-messages">{row.errors.map((message: string) => <span className="import-row-message error" key={message}>{message}</span>)}{row.warnings.map((message: string) => <span className="import-row-message" key={message}>{message}</span>)}</div>}</td>
        <td><span className={`import-status ${row.status}`}>{importStatusLabels[row.status] || row.status}</span></td>
      </tr>)}</tbody></table></div>
    </section>}
    <section className="panel import-history-panel">
      <div className="panel-head"><div><h2>Son aktarımlar</h2><p>Bu işletmede yapılan içe aktarmaların özeti</p></div><button type="button" className="text-button" onClick={() => void loadHistory()}>Yenile</button></div>
      {history.length ? <div className="table-scroll"><table><thead><tr><th>TARİH</th><th>TÜR</th><th>DOSYA</th><th>SATIR</th><th>OLUŞTURULAN</th><th>ATLANAN</th><th>BAŞARISIZ</th></tr></thead><tbody>{history.map((batch: any) => <tr key={batch.id}><td>{date(batch.createdAt)}</td><td><b>{importKindLabels[batch.kind as ImportKind] || batch.kind}</b></td><td>{batch.fileName}</td><td>{batch.totalRows}</td><td>{batch.createdCount + batch.linkedCount}</td><td>{batch.skippedCount}</td><td className={batch.failedCount ? 'import-failed-cell' : ''}>{batch.failedCount}</td></tr>)}</tbody></table></div> : <Empty title="Henüz aktarım yapılmadı" body="İlk dosyanızı yükleyerek mevcut müşteri, araç veya stok listenizi içe aktarın." />}
    </section>
  </>
}

