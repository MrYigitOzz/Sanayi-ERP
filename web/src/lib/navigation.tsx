import { Activity, Bell, CalendarDays, CarFront, ChartColumn, Check, ClipboardList, CreditCard, Gauge, LifeBuoy, Megaphone, Package, Settings, Upload, Users, Wallet, Wrench } from 'lucide-react'
import type { NavItem, Session } from './types'
import { planAllows } from './format'

export const shopNav: NavItem[] = [
  { key: 'overview', label: 'Genel bakış', icon: <Gauge />, group: 'ÇALIŞMA ALANI' },
  { key: 'orders', label: 'İş emirleri', icon: <ClipboardList /> },
  { key: 'customers', label: 'Müşteriler & araçlar', icon: <CarFront /> },
  { key: 'appointments', label: 'Randevular', icon: <CalendarDays />, group: 'OPERASYON' },
  { key: 'inventory', label: 'Stok yönetimi', icon: <Package /> },
  { key: 'import', label: 'Hızlı veri aktarımı', icon: <Upload /> },
  { key: 'finance', label: 'Gelir & gider', icon: <Wallet /> },
  { key: 'notifications', label: 'Bildirimler', icon: <Bell /> },
  { key: 'reports', label: 'Raporlar', icon: <ChartColumn /> },
  { key: 'billing', label: 'Abonelik', icon: <CreditCard />, group: 'HESAP' },
  { key: 'team', label: 'Ekip yönetimi', icon: <Users /> },
  { key: 'support', label: 'Destek', icon: <LifeBuoy /> },
  { key: 'settings', label: 'Hesap & ayarlar', icon: <Settings /> },
]
export const portalNav: NavItem[] = [
  { key: 'portal-home', label: 'Araçlarım', icon: <CarFront />, group: 'ARAÇ SAHİBİ' },
  { key: 'portal-history', label: 'Servis geçmişi', icon: <ClipboardList /> },
  { key: 'portal-access', label: 'Erişim izinleri', icon: <Check /> },
  { key: 'settings', label: 'Hesap & ayarlar', icon: <Settings /> },
]
export const platformNav: NavItem[] = [
  { key: 'platform', label: 'İşletme yönetimi', icon: <Users />, group: 'PLATFORM' },
  { key: 'platform-support', label: 'Destek talepleri', icon: <LifeBuoy /> },
  { key: 'platform-announcements', label: 'Duyurular', icon: <Megaphone /> },
  { key: 'platform-plans', label: 'Planlar', icon: <CreditCard /> },
  { key: 'platform-health', label: 'Sistem sağlığı', icon: <Activity /> },
  { key: 'platform-audit', label: 'Denetim kaydı', icon: <ClipboardList /> },
  { key: 'platform-maintenance', label: 'Bakım modu', icon: <Wrench /> },
  { key: 'settings', label: 'Hesap & ayarlar', icon: <Settings /> },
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
