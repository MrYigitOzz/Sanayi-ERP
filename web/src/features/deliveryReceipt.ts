/**
 * Printable vehicle hand-over receipt ("teslim tutanağı").
 *
 * The document is generated as self-contained HTML and printed through a hidden
 * iframe, so it never touches the application layout and does not need a popup.
 * It is a hand-over document, not a financial invoice.
 */

export type ReceiptBusiness = {
  name?: string | null
  phone?: string | null
  city?: string | null
  district?: string | null
  address?: string | null
  postalCode?: string | null
}

export type ReceiptInput = {
  order: any
  business: ReceiptBusiness
  printedAt?: Date
}

const escapeHtml = (value: unknown) => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#39;')

const money = (value: number) => new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' }).format(Number(value) || 0)
const quantity = (value: number) => new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 3 }).format(Number(value) || 0)
const formatDate = (value?: string | Date | null, withTime = true) => {
  if (!value) return '—'
  const parsed = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(parsed.getTime())) return '—'
  return new Intl.DateTimeFormat('tr-TR', withTime ? { dateStyle: 'long', timeStyle: 'short' } : { dateStyle: 'long' }).format(parsed)
}

export function buildDeliveryReceiptHtml({ order, business, printedAt = new Date() }: ReceiptInput): string {
  const lines: any[] = Array.isArray(order?.lines) ? order.lines : []
  const rows = lines.map((line, index) => {
    const total = Number(line.quantity) * Number(line.unitPrice)
    return `<tr>
      <td class="num">${index + 1}</td>
      <td>${line.type === 'Labor' ? 'İşçilik' : 'Parça'}</td>
      <td class="desc">${escapeHtml(line.description)}</td>
      <td class="num">${quantity(line.quantity)}</td>
      <td class="num">${money(line.unitPrice)}</td>
      <td class="num strong">${money(total)}</td>
    </tr>`
  }).join('')
  const laborTotal = lines.filter(line => line.type === 'Labor').reduce((sum, line) => sum + Number(line.quantity) * Number(line.unitPrice), 0)
  const partTotal = lines.filter(line => line.type !== 'Labor').reduce((sum, line) => sum + Number(line.quantity) * Number(line.unitPrice), 0)
  const grandTotal = laborTotal + partTotal
  const vehicle = order?.vehicle ?? {}
  const customer = order?.customer ?? {}
  const address = [business.address, business.district, business.city, business.postalCode].filter(Boolean).join(', ')
  const deliveryDate = order?.deliveredAt || order?.completedAt || printedAt

  return `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(order?.number)} · Teslim Tutanağı</title>
<style>
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  body { margin: 0; color: #1c2a35; font: 12px/1.5 "Segoe UI", Arial, sans-serif; }
  header { display: flex; justify-content: space-between; gap: 24px; border-bottom: 2px solid #1d3b33; padding-bottom: 14px; }
  h1 { font-size: 20px; margin: 0 0 5px; letter-spacing: -.2px; }
  .shop p { margin: 1px 0; color: #55636d; font-size: 11px; }
  .doc { text-align: right; white-space: nowrap; }
  .doc strong { display: block; font-size: 15px; letter-spacing: .6px; color: #1d3b33; }
  .doc span { display: block; margin-top: 4px; font-size: 12px; color: #55636d; }
  .meta { display: flex; gap: 18px; flex-wrap: wrap; margin: 12px 0 14px; color: #55636d; font-size: 11px; }
  .meta b { color: #1c2a35; }
  .cards { display: flex; gap: 12px; margin-bottom: 14px; }
  .card { flex: 1; border: 1px solid #dde4e1; border-radius: 7px; padding: 9px 11px; }
  .card h2 { margin: 0 0 5px; font-size: 10px; letter-spacing: .8px; color: #7c8a84; text-transform: uppercase; }
  .card p { margin: 1px 0; font-size: 11.5px; }
  .card p b { font-size: 12.5px; }
  table { width: 100%; border-collapse: collapse; margin-top: 4px; }
  thead th { background: #f1f5f3; border-top: 1px solid #cfd9d4; border-bottom: 1px solid #cfd9d4; text-align: left; padding: 6px 7px; font-size: 9.5px; letter-spacing: .5px; color: #5a6a63; text-transform: uppercase; }
  tbody td { border-bottom: 1px solid #e7ece9; padding: 6px 7px; vertical-align: top; }
  tbody td.desc { white-space: normal; }
  .num { text-align: right; white-space: nowrap; }
  .strong { font-weight: 700; }
  .totals { display: flex; justify-content: flex-end; margin-top: 10px; }
  .totals table { width: 270px; }
  .totals td { padding: 4px 7px; }
  .totals tr:last-child td { border-top: 2px solid #1d3b33; font-size: 14px; font-weight: 700; padding-top: 7px; }
  .notes { margin-top: 14px; display: flex; gap: 12px; }
  .notes .card { flex: 1; }
  .notes p { white-space: pre-wrap; }
  .declaration { margin-top: 16px; border: 1px solid #dde4e1; border-radius: 7px; padding: 10px 12px; font-size: 10.5px; color: #46554e; line-height: 1.55; }
  .signatures { display: flex; gap: 40px; margin-top: 30px; }
  .signature { flex: 1; }
  .signature .line { border-top: 1px solid #6d7a74; margin-top: 44px; padding-top: 5px; font-size: 10.5px; color: #46554e; }
  .signature small { display: block; color: #8a9891; font-size: 9.5px; margin-top: 2px; }
  footer { margin-top: 24px; border-top: 1px solid #e2e8e5; padding-top: 7px; display: flex; justify-content: space-between; color: #97a39d; font-size: 9px; }
</style>
</head>
<body>
  <header>
    <div class="shop">
      <h1>${escapeHtml(business.name || 'Servis360')}</h1>
      ${address ? `<p>${escapeHtml(address)}</p>` : ''}
      ${business.phone ? `<p>Tel: ${escapeHtml(business.phone)}</p>` : ''}
    </div>
    <div class="doc">
      <strong>ARAÇ TESLİM TUTANAĞI</strong>
      <span>İş emri ${escapeHtml(order?.number)}</span>
    </div>
  </header>

  <div class="meta">
    <span>Açılış: <b>${formatDate(order?.openedAt)}</b></span>
    <span>Teslim: <b>${formatDate(deliveryDate)}</b></span>
    <span>Kilometre: <b>${order?.mileage == null ? '—' : `${Number(order.mileage).toLocaleString('tr-TR')} km`}</b></span>
  </div>

  <div class="cards">
    <div class="card">
      <h2>Müşteri</h2>
      <p><b>${escapeHtml(customer.name || `${customer.firstName ?? ''} ${customer.lastName ?? ''}`.trim() || '—')}</b></p>
      ${customer.phone ? `<p>${escapeHtml(customer.phone)}</p>` : ''}
      ${customer.email ? `<p>${escapeHtml(customer.email)}</p>` : ''}
    </div>
    <div class="card">
      <h2>Araç</h2>
      <p><b>${escapeHtml(vehicle.plate || '—')}</b></p>
      <p>${escapeHtml([vehicle.make, vehicle.model, vehicle.modelYear].filter(Boolean).join(' ') || 'Marka / model belirtilmedi')}</p>
      ${vehicle.vin ? `<p>VIN: ${escapeHtml(vehicle.vin)}</p>` : ''}
    </div>
  </div>

  <table>
    <thead><tr><th>#</th><th>Tür</th><th>Açıklama</th><th class="num">Miktar</th><th class="num">Birim fiyat</th><th class="num">Tutar</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="6">İş kalemi girilmedi.</td></tr>'}</tbody>
  </table>

  <div class="totals">
    <table>
      <tr><td>İşçilik toplamı</td><td class="num">${money(laborTotal)}</td></tr>
      <tr><td>Parça toplamı</td><td class="num">${money(partTotal)}</td></tr>
      <tr><td>Genel toplam</td><td class="num">${money(grandTotal)}</td></tr>
    </table>
  </div>

  <div class="notes">
    <div class="card"><h2>Müşteri şikâyeti</h2><p>${escapeHtml(order?.customerComplaint || 'Belirtilmedi')}</p></div>
    <div class="card"><h2>Hasar / kabul notu</h2><p>${escapeHtml(order?.damageNotes || 'Belirtilmedi')}</p></div>
  </div>

  <div class="declaration">
    Aracı yukarıda açıklanan işlemler tamamlanmış olarak teslim aldım. Araç üzerindeki eşyaları ve değiştirilen parçaları eksiksiz teslim aldığımı,
    yapılan işçilik ve parça kalemlerini kontrol ettiğimi beyan ederim. Servis sonrası bir arıza veya eksiklik fark edersem işletmeye başvuracağımı kabul ederim.
  </div>

  <div class="signatures">
    <div class="signature"><div class="line">Teslim eden<div><small>${escapeHtml(order?.assignedUserName || 'Servis yetkilisi')}</small></div></div></div>
    <div class="signature"><div class="line">Teslim alan (araç sahibi)<div><small>Ad soyad / imza / tarih</small></div></div></div>
  </div>

  <footer>
    <span>${escapeHtml(order?.number)} · ${escapeHtml(business.name || '')}</span>
    <span>Bu belge teslim tutanağıdır; malî belge yerine geçmez. Düzenleme: ${formatDate(printedAt)}</span>
  </footer>
</body>
</html>`
}

export function printDeliveryReceipt(input: ReceiptInput) {
  printHtml(buildDeliveryReceiptHtml(input))
}

function printHtml(html: string) {
  const iframe = document.createElement('iframe')
  iframe.setAttribute('aria-hidden', 'true')
  iframe.title = 'Teslim tutanağı çıktısı'
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;'
  document.body.appendChild(iframe)
  const win = iframe.contentWindow
  if (!win) { iframe.remove(); return }
  win.document.open()
  win.document.write(html)
  win.document.close()
  let cleaned = false
  const cleanup = () => {
    if (cleaned) return
    cleaned = true
    window.setTimeout(() => iframe.remove(), 500)
  }
  win.addEventListener('afterprint', cleanup)
  window.setTimeout(() => {
    win.focus()
    win.print()
    window.setTimeout(cleanup, 300000)
  }, 150)
}
