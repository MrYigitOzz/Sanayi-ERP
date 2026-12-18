/** Display and pricing helpers shared by every page. */

export const money = (n?: number) => new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', maximumFractionDigits: 0 }).format(n || 0)
export const qty = (n?: number) => new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 3 }).format(Number(n) || 0)
export const isPackageUnit = (unit?: string) => /kutu|paket/i.test(unit || '')
export const partDisplayName = (part: any) => part?.size ? `${part.name} · ${part.size}` : String(part?.name || '')
export const partMeta = (part: any) => {
  const bits: string[] = []
  if (part?.size) bits.push(part.size)
  if (part?.unitsPerPackage) bits.push(`1 ${part.unit || 'paket'} = ${qty(part.unitsPerPackage)} adet`)
  return bits.join(' · ')
}
export const partOptionLabel = (part: any, withStock = true) => {
  const stock = withStock
    ? ` (${qty(part.quantityOnHand)} ${part.unit || 'adet'}${part.unitsPerPackage ? ` · ${qty(Number(part.quantityOnHand) * Number(part.unitsPerPackage))} adet` : ''})`
    : ''
  return `${part.sku} · ${partDisplayName(part)}${stock}`
}
export const cycleUnit = (billingCycle?: string) => billingCycle === 'Yearly' ? 'yıl' : 'ay'

/** Structural type so this helper stays usable without importing the session shape. */
export function planAllows(session: { planFeatures?: string[] }, feature?: string) {
  return !feature || !session.planFeatures || session.planFeatures.includes(feature)
}

export const date = (value?: string) => value ? new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : '—'
export const dateOnly = (value?: string) => {
  if (!value) return '—'
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value)
  return Number.isNaN(parsed.getTime()) ? value : new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium' }).format(parsed)
}
export const grantActive = (g: any) => !g.revokedAt && (!g.expiresAt || new Date(g.expiresAt).getTime() > Date.now())

export function greetingForNow(now = new Date()) {
  const hour = now.getHours()
  const dayKey = Math.floor(now.getTime() / 86400000)
  if (hour >= 5 && hour < 11) return ['Günaydın, işiniz yolunda mı?', 'Günaydın, servise hoş geldiniz.'][dayKey % 2]
  if (hour >= 11 && hour < 17) return ['İyi günler, servisiniz nasıl gidiyor?', 'İyi günler, bugünün işlerine göz atın.'][dayKey % 2]
  if (hour >= 17 && hour < 22) return ['İyi akşamlar, günün özetine göz atın.', 'İyi akşamlar, kapanışa hazır mısınız?'][dayKey % 2]
  return ['İyi geceler, yarının planını hazırlayın.', 'İyi geceler, servis özetiniz burada.'][dayKey % 2]
}

export const localDateInput = (value = new Date()) => `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
export const inDaysInput = (days: number) => localDateInput(new Date(Date.now() + days * 86400000))
