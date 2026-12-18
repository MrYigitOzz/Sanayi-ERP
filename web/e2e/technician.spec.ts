import { expect, test } from '@playwright/test'

// storageState restores cookies but Playwright still starts each page on about:blank.
test.beforeEach(async ({ page }) => {
  await page.goto('/')
})

test('teknisyen KVKK dışa aktarma ve anonimleştirme yapamaz', async ({ page }) => {
  const customerId = '00000000-0000-0000-0000-000000000000'
  const exportResponse = await page.request.get(`/api/v1/customers/${customerId}/privacy/export`)
  expect(exportResponse.status()).toBe(403)

  const csrf = (await page.context().cookies()).find(cookie => cookie.name === 'oto-servis-csrf')?.value
  expect(csrf).toBeTruthy()
  const anonymizeResponse = await page.request.post(`/api/v1/customers/${customerId}/privacy/anonymize`, {
    data: { reason: 'Yetkisiz teknisyen denemesi.', confirmation: 'ANONİMLEŞTİR' },
    headers: { 'X-CSRF-Token': csrf! },
  })
  expect(anonymizeResponse.status()).toBe(403)

  await page.goto('/#customers')
  await expect(page.getByRole('heading', { name: 'Müşteri ve araçlar' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'KVKK' })).toHaveCount(0)
})

test('teknisyen yönetim ekranlarına erişemez', async ({ page }) => {
  await expect(page.getByRole('navigation', { name: 'Ana menü' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Hızlı veri aktarımı' })).toHaveCount(0)

  const response = await page.request.get('/api/v1/imports')
  expect(response.status()).toBe(403)

  await page.goto('/#import')
  await expect(page).not.toHaveURL(/#import$/)
  await expect(page.getByRole('navigation', { name: 'Ana menü' })).toContainText('Genel bakış')
})

test('teknisyen oturumu kapatır', async ({ page }) => {
  await page.getByTitle('Oturumu kapat').click()
  await expect(page.getByRole('heading', { name: 'Servis hesabınıza giriş yapın' })).toBeVisible()

  const me = await page.request.get('/api/v1/me')
  expect(me.status()).toBe(401)
})
