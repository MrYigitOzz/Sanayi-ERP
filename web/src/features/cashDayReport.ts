import { printHtml } from './printHtml'

export type CashReportBusiness = {
  name?: string | null
  phone?: string | null
  city?: string | null
  district?: string | null
  address?: string | null
  postalCode?: string | null
}

export type CashReportInput = {
  report: any
  business: CashReportBusiness
  printedAt?: Date
}

const escapeHtml = (value: unknown) => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#39;')

const money = (value: number) => new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' }).format(Number(value) || 0)
const formatDate = (value?: string | Date | null, withTime = false) => {
  if (!value) return '—'
  const parsed = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(parsed.getTime())) return '—'
  return new Intl.DateTimeFormat('tr-TR', withTime ? { dateStyle: 'long', timeStyle: 'short' } : { dateStyle: 'long' }).format(parsed)
}

export function buildCashDayReportHtml({ report, business, printedAt = new Date() }: CashReportInput): string {
  const methods: any[] = Array.isArray(report?.byMethod) ? report.byMethod : []
  const address = [business.address, business.district, business.city, business.postalCode].filter(Boolean).join(', ')
  const closing = report?.closing
  const difference = Number(closing?.difference ?? 0)
  return `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8" />
<title>Kasa gün sonu · ${escapeHtml(report?.date)}</title>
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
  .meta { display: flex; gap: 18px; flex-wrap: wrap; margin: 12px 0 16px; color: #55636d; font-size: 11px; }
  .meta b { color: #1c2a35; }
  table { width: 100%; border-collapse: collapse; }
  thead th { background: #f1f5f3; border-top: 1px solid #cfd9d4; border-bottom: 1px solid #cfd9d4; text-align: left; padding: 7px 8px; font-size: 9.5px; letter-spacing: .5px; color: #5a6a63; text-transform: uppercase; }
  tbody td { border-bottom: 1px solid #e7ece9; padding: 7px 8px; }
  .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .summary { margin-top: 14px; display: flex; justify-content: flex-end; }
  .summary table { width: 340px; }
  .summary td { padding: 4px 8px; }
  .summary tr.total td { border-top: 2px solid #1d3b33; font-weight: 700; font-size: 14px; padding-top: 7px; }
  .closing { margin-top: 18px; border: 1px solid #dde4e1; border-radius: 8px; padding: 12px 14px; }
  .closing h2 { margin: 0 0 9px; font-size: 11px; letter-spacing: .7px; text-transform: uppercase; color: #6d7a74; }
  .closing-grid { display: flex; gap: 26px; flex-wrap: wrap; }
  .closing-grid div { display: flex; flex-direction: column; gap: 2px; }
  .closing-grid small { color: #7d8a84; font-size: 9.5px; }
  .closing-grid b { font-size: 15px; }
  .negative { color: #b4504a; }
  .positive { color: #1f7d55; }
  .note { margin: 9px 0 0; color: #55636d; font-size: 10.5px; white-space: pre-wrap; }
  .not-closed { margin-top: 18px; padding: 12px 14px; border: 1px dashed #cfd9d4; border-radius: 8px; color: #74817b; font-size: 11px; }
  .signatures { display: flex; gap: 40px; margin-top: 36px; }
  .signature { flex: 1; }
  .signature .line { border-top: 1px solid #6d7a74; margin-top: 44px; padding-top: 5px; font-size: 10.5px; color: #46554e; }
  .signature small { display: block; color: #8a9891; font-size: 9.5px; margin-top: 2px; }
  footer { margin-top: 26px; border-top: 1px solid #e2e8e5; padding-top: 7px; display: flex; justify-content: space-between; color: #97a39d; font-size: 9px; }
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
      <strong>KASA GÜN SONU · Z RAPORU</strong>
      <span>${formatDate(report?.date)}</span>
    </div>
  </header>

  <div class="meta">
    <span>Hareket sayısı: <b>${Number(report?.entryCount ?? 0)}</b></span>
    <span>Yazdırma: <b>${formatDate(printedAt, true)}</b></span>
    <span>Kapanış: <b>${closing ? formatDate(closing.closedAt, true) : 'Yapılmadı'}</b></span>
  </div>

  <table>
    <thead><tr><th>Ödeme yöntemi</th><th class="num">Tahsilat</th><th class="num">Gider</th><th class="num">Net</th></tr></thead>
    <tbody>${methods.map(method => `<tr>
      <td>${escapeHtml(method.label)}</td>
      <td class="num">${money(method.income)}</td>
      <td class="num">${money(method.expense)}</td>
      <td class="num"><b>${money(method.net)}</b></td>
    </tr>`).join('') || '<tr><td colspan="4">Bu gün için kasa hareketi yok.</td></tr>'}</tbody>
  </table>

  <div class="summary"><table>
    <tr><td>Kasada beklenen nakit</td><td class="num">${money(report?.expectedCash)}</td></tr>
    <tr><td>Kart</td><td class="num">${money(report?.expectedCard)}</td></tr>
    <tr><td>Havale / EFT</td><td class="num">${money(report?.expectedTransfer)}</td></tr>
    <tr><td>Diğer</td><td class="num">${money(report?.expectedOther)}</td></tr>
    ${Number(report?.expectedUnspecified) ? `<tr><td>Belirtilmedi</td><td class="num">${money(report?.expectedUnspecified)}</td></tr>` : ''}
    <tr class="total"><td>Günün net hareketi</td><td class="num">${money(report?.netTotal)}</td></tr>
  </table></div>

  ${closing ? `<div class="closing">
    <h2>Kapanış</h2>
    <div class="closing-grid">
      <div><small>Sayılan nakit</small><b>${money(closing.countedCash)}</b></div>
      <div><small>Beklenen nakit</small><b>${money(closing.expectedCash)}</b></div>
      <div><small>Fark</small><b class="${difference === 0 ? '' : difference > 0 ? 'positive' : 'negative'}">${difference > 0 ? '+' : ''}${money(difference)}</b></div>
    </div>
    ${closing.note ? `<p class="note">${escapeHtml(closing.note)}</p>` : ''}
  </div>` : '<div class="not-closed">Bu gün için kapanış yapılmadı. Yukarıdaki tutarlar şu anki kayıtlara göre hesaplanmıştır.</div>'}

  <div class="signatures">
    <div class="signature"><div class="line">Kasayı sayan<div><small>Ad soyad / imza</small></div></div></div>
    <div class="signature"><div class="line">Onaylayan<div><small>Ad soyad / imza</small></div></div></div>
  </div>

  <footer>
    <span>${escapeHtml(business.name || '')} · ${formatDate(report?.date)}</span>
    <span>Bu belge kasa mutabakatı içindir; malî belge yerine geçmez.</span>
  </footer>
</body>
</html>`
}

export function printCashDayReport(input: CashReportInput) {
  printHtml(buildCashDayReportHtml(input))
}
