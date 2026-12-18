import { createHmac } from 'node:crypto'
import { expect, type Page } from '@playwright/test'

export type TestUser = {
  email: string
  password: string
  totpSecret?: string
}

export const tenantSlug = 'e2e-servis'

export const owner: TestUser = {
  email: 'e2e.owner@servis360.test',
  password: 'E2eOwner!2026#Test',
  totpSecret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',
}

export const technician: TestUser = {
  email: 'e2e.tech@servis360.test',
  password: 'E2eTech!2026#Test',
}

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

function base32Decode(value: string): Buffer {
  const cleaned = value.trim().replace(/=+$/, '').toUpperCase()
  const bytes: number[] = []
  let buffer = 0
  let bits = 0
  for (const character of cleaned) {
    const index = alphabet.indexOf(character)
    if (index < 0) throw new Error(`Geçersiz Base32 karakteri: ${character}`)
    buffer = (buffer << 5) | index
    bits += 5
    if (bits >= 8) {
      bytes.push((buffer >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return Buffer.from(bytes)
}

/** RFC 6238 TOTP, SHA-1, 6 digits, 30 second period. */
export function totp(secret: string, at = Date.now()): string {
  const step = Math.floor(at / 1000 / 30)
  const counter = Buffer.alloc(8)
  counter.writeUInt32BE(Math.floor(step / 2 ** 32), 0)
  counter.writeUInt32BE(step % 2 ** 32, 4)
  const digest = createHmac('sha1', base32Decode(secret)).update(counter).digest()
  const offset = digest[digest.length - 1] & 0x0f
  const binary = ((digest[offset] & 0x7f) << 24)
    | (digest[offset + 1] << 16)
    | (digest[offset + 2] << 8)
    | digest[offset + 3]
  return String(binary % 1_000_000).padStart(6, '0')
}

export async function login(page: Page, user: TestUser): Promise<void> {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Servis hesabınıza giriş yapın' })).toBeVisible()
  await page.getByLabel('E-posta adresi').fill(user.email)
  await page.getByLabel('İşletme kısa adı').fill(tenantSlug)
  await page.getByLabel('Parola').fill(user.password)
  await page.getByRole('button', { name: /^Giriş yap/ }).click()

  if (user.totpSecret) {
    await expect(page.getByRole('heading', { name: 'İki adımlı doğrulama' })).toBeVisible()
    await page.getByLabel('Doğrulama kodu').fill(totp(user.totpSecret))
    await page.getByRole('button', { name: /Doğrula ve giriş yap/ }).click()
  }

  await expect(page.getByRole('navigation', { name: 'Ana menü' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Ana menü' })).toContainText('Genel bakış')
}

export function uniqueSuffix(): string {
  return `${Date.now()}${Math.floor(Math.random() * 1000)}`
}
