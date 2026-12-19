import type { ReactNode } from 'react'

export type Session = { userId: string; displayName: string; email: string; role: 'Shop' | 'Portal' | 'PlatformOwner'; tenantId?: string; membershipRole?: string; platformOwner?: boolean; supportSession?: boolean; supportReason?: string | null; planCode?: string; planName?: string; billingCycle?: string; planFeatures?: string[]; maxUsers?: number | null; maintenanceActive?: boolean; maintenanceMessage?: string | null; maintenanceStartsAt?: string | null; maintenanceEndsAt?: string | null; branches?: { id: string; name: string; city?: string | null; district?: string | null; isActive: boolean }[]; branchId?: string | null; defaultBranchId?: string | null; purchaseApprovalLimit?: number; subscriptionStatus?: string | null; trialEndsAt?: string | null; paymentRequired?: boolean; readOnly?: boolean }
export type MfaState =
  | { kind: 'verify'; token: string }
  | { kind: 'setup'; token: string; secret: string; uri: string }
  | { kind: 'codes'; codes: string[]; response: any }
export type NavItem = { key: string; label: string; icon: ReactNode; group?: string }
