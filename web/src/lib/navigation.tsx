import { Activity, Bell, CalendarDays, CarFront, ChartColumn, Check, ClipboardList, CreditCard, Gauge, LifeBuoy, Megaphone, Package, Settings, Upload, Users, Wallet, Wrench } from 'lucide-react'
import type { NavItem, Session } from './types'
import { planAllows } from './format'

export const shopNav: NavItem[] = [
  { key: 'overview', label: 'Genel bakış', icon: <Gauge />, group: 'ÇALIŞMA ALANI' },
  { key: 'orders', label: 'İş emirleri', icon: <ClipboardList />, group: 'ÇALIŞMA ALANI' },
  { key: 'customers', label: 'Müşteriler & araçlar', icon: <CarFront />, group: 'ÇALIŞMA ALANI' },
  { key: 'appointments', label: 'Randevular', icon: <CalendarDays />, group: 'OPERASYON' },
  { key: 'inventory', label: 'Stok yönetimi', icon: <Package />, group: 'OPERASYON' },
  { key: 'import', label: 'Hızlı veri aktarımı', icon: <Upload />, group: 'OPERASYON' },
  { key: 'finance', label: 'Gelir & gider', icon: <Wallet />, group: 'OPERASYON' },
  { key: 'notifications', label: 'Bildirimler', icon: <Bell />, group: 'OPERASYON' },
  { key: 'reports', label: 'Raporlar', icon: <ChartColumn />, group: 'OPERASYON' },
  { key: 'billing', label: 'Abonelik', icon: <CreditCard />, group: 'HESAP' },
  { key: 'team', label: 'Ekip yönetimi', icon: <Users />, group: 'HESAP' },
  { key: 'support', label: 'Destek', icon: <LifeBuoy />, group: 'HESAP' },
  { key: 'settings', label: 'Hesap & ayarlar', icon: <Settings />, group: 'HESAP' },
]
export const portalNav: NavItem[] = [
  { key: 'portal-home', label: 'Araçlarım', icon: <CarFront />, group: 'ARAÇ SAHİBİ' },
  { key: 'portal-history', label: 'Servis geçmişi', icon: <ClipboardList />, group: 'ARAÇ SAHİBİ' },
  { key: 'portal-access', label: 'Erişim izinleri', icon: <Check />, group: 'ARAÇ SAHİBİ' },
  { key: 'settings', label: 'Hesap & ayarlar', icon: <Settings />, group: 'HESAP' },
]
export const platformNav: NavItem[] = [
  { key: 'platform', label: 'İşletme yönetimi', icon: <Users />, group: 'PLATFORM' },
  { key: 'platform-support', label: 'Destek talepleri', icon: <LifeBuoy />, group: 'PLATFORM' },
  { key: 'platform-announcements', label: 'Duyurular', icon: <Megaphone />, group: 'PLATFORM' },
  { key: 'platform-plans', label: 'Planlar', icon: <CreditCard />, group: 'PLATFORM' },
  { key: 'platform-health', label: 'Sistem sağlığı', icon: <Activity />, group: 'PLATFORM' },
  { key: 'platform-audit', label: 'Denetim kaydı', icon: <ClipboardList />, group: 'PLATFORM' },
  { key: 'platform-maintenance', label: 'Bakım modu', icon: <Wrench />, group: 'PLATFORM' },
  { key: 'settings', label: 'Hesap & ayarlar', icon: <Settings />, group: 'HESAP' },
]

export function navForSession(session: Session): NavItem[] {
  if (session.role === 'Portal') return portalNav
  if (session.role === 'PlatformOwner') return platformNav
  const canManageTeam = session.membershipRole === 'Owner' || session.membershipRole === 'Manager'
  const canManageBilling = ['Owner', 'Manager', 'Accountant'].includes(session.membershipRole || '')
  const featureForView: Record<string, string> = { appointments: 'appointments', inventory: 'inventory', finance: 'finance', team: 'team', reports: 'reports' }
  return shopNav.filter(item => {
    if (item.key === 'team' && !canManageTeam) return false
    if (item.key === 'notifications' && !canManageTeam) return false
    if (item.key === 'import' && !canManageTeam) return false
    if (item.key === 'billing' && !canManageBilling) return false
    if (['inventory', 'finance', 'reports'].includes(item.key) && !canManageBilling) return false
    return planAllows(session, featureForView[item.key])
  })
}
