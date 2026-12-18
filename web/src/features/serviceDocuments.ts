import { printHtml } from './printHtml'

/**
 * Printable shop documents: vehicle intake receipt, price quote and payment receipt.
 * They share one small style sheet and the same hidden-iframe printing as the delivery
 * hand-over, so nothing here touches the application layout.
 */

export type DocumentBusiness = {
  name?: string | null
  phone?: string | null
  city?: string | null
  district?: string | null
  address?: string | null
  postalCode?: string | null
}

type DocumentInput = { order: any; business: DocumentBusiness; printedAt?: Date }
type PaymentInput = DocumentInput & { payments?: any[] }

const escapeHtml = (value: unknown) => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#39;')

const money = (value: number) => new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' }).format(Number(value) || 0)
const quantity = (value: number) => new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 3 }).format(Number(value) || 0)
const formatDate = (value?: string | Date | null, withTime = false) => {
  if (!value) return '—'
  const parsed = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(parsed.getTime())) return '—'
  return new Intl.DateTimeFormat('tr-TR', withTime ? { dateStyle: 'long', timeStyle: 'short' } : { dateStyle: 'long' }).format(parsed)
}
const addressOf = (business: DocumentBusiness) =>
  [business.address, business.district, business.city, business.postalCode].filter(Boolean).join(', ')

const style = `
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
  .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .strong { font-weight: 700; }
  .totals { display: flex; justify-content: flex-end; margin-top: 10px; }
  .totals table { width: 280px; }
  .totals td { padding: 4px 7px; }
  .totals tr:last-child td { border-top: 2px solid #1d3b33; font-size: 14px; font-weight: 700; padding-top: 7px; }
  .notes { margin-top: 14px; display: flex; gap: 12px; }
  .notes .card { flex: 1; }
  .notes p { white-space: pre-wrap; }
  .declaration { margin-top: 14px; border: 1px solid #dde4e1; border-radius: 7px; padding: 10px 12px; font-size: 10.5px; color: #46554e; line-height: 1.55; }
  .approval { margin-top: 12px; border: 1px solid #dde4e1; border-radius: 7px; padding: 10px 12px; display: flex; flex-direction: column; gap: 7px; font-size: 11px; color: #46554e; }
  .approval label { display: flex; align-items: center; gap: 7px; }
  .approval .box { width: 12px; height: 12px; border: 1px solid #6d7a74; border-radius: 2px; display: inline-block; }
  .approval p { margin: 4px 0 0; color: #7d8a84; }
  .signatures { display: flex; gap: 40px; margin-top: 34px; }
  .signature { flex: 1; }
  .signature .line { border-top: 1px solid #6d7a74; margin-top: 44px; padding-top: 5px; font-size: 10.5px; color: #46554e; }
  .signature small { display: block; color: #8a9891; font-size: 9.5px; margin-top: 2px; }
  footer { margin-top: 24px; border-top: 1px solid #e2e8e5; padding-top: 7px; display: flex; justify-content: space-between; color: #97a39d; font-size: 9px; }
`

function page(title: string, business: DocumentBusiness, orderNumber: string, meta: string, body: string, printedAt: Date) {
  const address = addressOf(business)
  return `<!doctype html>
<html lang="tr">
<head><meta charset="utf-8" /><title>${escapeHtml(title)} · ${escapeHtml(orderNumber)}</title><style>${style}</style></head>
<body>
  <header>
    <div class="shop">
      <h1>${escapeHtml(business.name || 'Servis360')}</h1>
      ${address ? `<p>${escapeHtml(address)}</p>` : ''}
      ${business.phone ? `<p>Tel: ${escapeHtml(business.phone)}</p>` : ''}
    </div>
    <div class="doc"><strong>${escapeHtml(title)}</strong><span>İş emri ${escapeHtml(orderNumber)}</span></div>
  </header>
  <div class="meta">${meta}</div>
  ${body}
  <footer><span>${escapeHtml(business.name || '')} · ${escapeHtml(orderNumber)}</span><span>Düzenleme: ${formatDate(printedAt, true)}</span></footer>
</body>
</html>`
}

function partyCards(order: any) {
  const customer = order?.customer ?? {}
  const vehicle = order?.vehicle ?? {}
  return `<div class="cards">
    <div class="card"><h2>Müşteri</h2><p><b>${escapeHtml(customer.name || `${customer.firstName ?? ''} ${customer.lastName ?? ''}`.trim() || '—')}</b></p>${customer.phone ? `<p>${escapeHtml(customer.phone)}</p>` : ''}${customer.email ? `<p>${escapeHtml(customer.email)}</p>` : ''}</div>
    <div class="card"><h2>Araç</h2><p><b>${escapeHtml(vehicle.plate || '—')}</b></p><p>${escapeHtml([vehicle.make, vehicle.model, vehicle.modelYear].filter(Boolean).join(' ') || 'Marka / model belirtilmedi')}</p>${vehicle.vin ? `<p>VIN: ${escapeHtml(vehicle.vin)}</p>` : ''}</div>
  </div>`
}

const lineRows = (order: any) => (Array.isArray(order?.lines) ? order.lines : []).map((line: any, index: number) => `<tr>
  <td class="num">${index + 1}</td><td>${line.type === 'Labor' ? 'İşçilik' : 'Parça'}</td>
  <td class="desc">${escapeHtml(line.description)}</td><td class="num">${quantity(line.quantity)}</td>
  <td class="num">${money(line.unitPrice)}</td><td class="num strong">${money(Number(line.quantity) * Number(line.unitPrice))}</td>
</tr>`).join('')

function linesTable(order: any) {
  return `<table>
    <thead><tr><th>#</th><th>Tür</th><th>Açıklama</th><th class="num">Miktar</th><th class="num">Birim fiyat</th><th class="num">Tutar</th></tr></thead>
    <tbody>${lineRows(order) || '<tr><td colspan="6">İş kalemi girilmedi.</td></tr>'}</tbody>
  </table>`
}

function totalsTable(order: any) {
  const lines: any[] = Array.isArray(order?.lines) ? order.lines : []
  const labor = lines.filter(line => line.type === 'Labor').reduce((sum, line) => sum + Number(line.quantity) * Number(line.unitPrice), 0)
  const part = lines.filter(line => line.type !== 'Labor').reduce((sum, line) => sum + Number(line.quantity) * Number(line.unitPrice), 0)
  return `<div class="totals"><table>
    <tr><td>İşçilik toplamı</td><td class="num">${money(labor)}</td></tr>
    <tr><td>Parça toplamı</td><td class="num">${money(part)}</td></tr>
    <tr><td>Genel toplam</td><td class="num">${money(labor + part)}</td></tr>
  </table></div>`
}

function signatures(left: string, right: string) {
  return `<div class="signatures">
    <div class="signature"><div class="line">${escapeHtml(left)}<div><small>Ad soyad / imza / tarih</small></div></div></div>
    <div class="signature"><div class="line">${escapeHtml(right)}<div><small>Ad soyad / imza / tarih</small></div></div></div>
  </div>`
}

// ---- Intake receipt -----------------------------------------------------

export function buildIntakeReceiptHtml({ order, business, printedAt = new Date() }: DocumentInput): string {
  const meta = `<span>Açılış: <b>${formatDate(order?.openedAt, true)}</b></span><span>Kilometre: <b>${order?.mileage == null ? '—' : `${Number(order.mileage).toLocaleString('tr-TR')} km`}</b></span>`
  const body = `${partyCards(order)}
    <div class="notes">
      <div class="card"><h2>Müşteri şikâyeti</h2><p>${escapeHtml(order?.customerComplaint || 'Belirtilmedi')}</p></div>
      <div class="card"><h2>Hasar / kabul notu</h2><p>${escapeHtml(order?.damageNotes || 'Belirtilmedi')}</p></div>
    </div>
    <div class="declaration">Aracı yukarıda belirtilen hasar ve notlarla servise teslim ettim. İnceleme sonrası hazırlanacak fiyat teklifi onayıma sunulacaktır; onay vermeden ücretli işlem yapılmayacağını biliyorum.</div>
    ${signatures('Teslim eden (servis)', 'Teslim alan (araç sahibi)')}`
  return page('ARAÇ KABUL FİŞİ', business, order?.number ?? '', meta, body, printedAt)
}

export function printIntakeReceipt(input: DocumentInput) {
  printHtml(buildIntakeReceiptHtml(input))
}

// ---- Price quote --------------------------------------------------------

export function buildQuoteHtml({ order, business, printedAt = new Date() }: DocumentInput): string {
  const meta = `<span>Teklif tarihi: <b>${formatDate(printedAt, false)}</b></span><span>Araç: <b>${escapeHtml(order?.vehicle?.plate || '—')}</b></span><span>Kilometre: <b>${order?.mileage == null ? '—' : `${Number(order.mileage).toLocaleString('tr-TR')} km`}</b></span>`
  const body = `${partyCards(order)}
    ${linesTable(order)}
    ${totalsTable(order)}
    <div class="declaration">Bu belge yukarıdaki iş kalemleri için fiyat teklifidir. Onay sonrası işleme başlanır; ek arıza tespit edilirse ayrıca bilgilendirilir ve onay alınır. Bu belge malî belge yerine geçmez.</div>
    <div class="approval">
      <label><span class="box"></span> Teklifi onaylıyorum</label>
      <label><span class="box"></span> Teklifi onaylamıyorum</label>
      <p>Müşteri notu: ____________________________________________</p>
    </div>
    ${signatures('Teklifi hazırlayan (servis)', 'Müşteri onayı (araç sahibi)')}`
  return page('FİYAT TEKLİFİ', business, order?.number ?? '', meta, body, printedAt)
}

export function printQuote(input: DocumentInput) {
  printHtml(buildQuoteHtml(input))
}

// ---- Payment receipt ----------------------------------------------------

export function buildPaymentReceiptHtml({ order, business, payments = [], printedAt = new Date() }: PaymentInput): string {
  const collected = Number(order?.collectedAmount) || 0
  const remaining = Number(order?.remainingAmount) || 0
  const rows = payments.map(payment => `<tr>
    <td>${formatDate(payment.entryDate, false)}</td>
    <td>${escapeHtml(payment.paymentMethodLabel || 'Belirtilmedi')}</td>
    <td class="desc">${escapeHtml(payment.description || payment.category || '')}</td>
    <td class="num strong">${money(payment.amount)}</td>
  </tr>`).join('')
  const totalPaid = payments.reduce((sum: number, payment: any) => sum + Number(payment.amount || 0), 0)
  const meta = `<span>Düzenleme: <b>${formatDate(printedAt, true)}</b></span><span>Araç: <b>${escapeHtml(order?.vehicle?.plate || '—')}</b></span>`
  const body = `${partyCards(order)}
    <div class="totals"><table>
      <tr><td>İş toplamı (tahsil edilen + kalan)</td><td class="num">${money(collected + remaining)}</td></tr>
      <tr><td>Tahsil edilen</td><td class="num">${money(collected)}</td></tr>
      <tr><td>Kalan bakiye</td><td class="num">${money(remaining)}</td></tr>
    </table></div>
    <table style="margin-top:14px">
      <thead><tr><th>Tarih</th><th>Ödeme yöntemi</th><th>Açıklama</th><th class="num">Tutar</th></tr></thead>
      <tbody>${rows || `<tr><td>${formatDate(printedAt, false)}</td><td>Belirtilmedi</td><td class="desc">İş emri tahsilat toplamı (ayrıntılı kayıt bulunamadı)</td><td class="num strong">${money(collected)}</td></tr>`}</tbody>
      ${rows ? `<tfoot><tr><td colspan="3"><b>Listelenen tahsilat toplamı</b></td><td class="num strong">${money(totalPaid)}</td></tr></tfoot>` : ''}
    </table>
    <div class="declaration">Yukarıda belirtilen tutarları tahsil ettiğimi / ödediğimi beyan ederim. Bu makbuz bilgilendirme amaçlıdır; malî belge yerine geçmez.</div>
    ${signatures('Tahsil eden (servis)', 'Ödeyen (müşteri)')}`
  return page('TAHSİLAT MAKBUZU', business, order?.number ?? '', meta, body, printedAt)
}

export function printPaymentReceipt(input: PaymentInput) {
  printHtml(buildPaymentReceiptHtml(input))
}
