import { expect, test, type Page } from '@playwright/test'
import { uniqueSuffix } from './support/auth'

async function csrfHeaders(page: Page) {
  const token = (await page.context().cookies()).find(cookie => cookie.name === 'oto-servis-csrf')?.value
  expect(token).toBeTruthy()
  return { 'X-CSRF-Token': token! }
}

async function createQuickOrder(page: Page) {
  const suffix = uniqueSuffix()
  const plate = `34E2E${suffix.slice(-6)}`
  const response = await page.request.post('/api/v1/work-orders/quick-intake', {
    data: { plate, createClaimLink: false },
    headers: await csrfHeaders(page),
  })
  expect(response.ok()).toBeTruthy()
  const order = await response.json()
  return { plate: order.plate as string, number: order.number as string, id: order.id as string }
}

test('owner Ctrl+K ile iş emrini bulur ve açar', async ({ page }) => {
  const order = await createQuickOrder(page)
  await page.goto('/#overview')
  await expect(page.getByRole('heading', { name: /Genel bakış|Günaydın|İyi/ })).toBeVisible()

  await page.keyboard.press('Control+k')
  const palette = page.locator('.command-palette')
  await expect(palette).toBeVisible()
  await palette.getByLabel('Genel arama').fill(order.number)

  const orderItem = palette.locator('.command-item').filter({ hasText: order.number })
  await expect(orderItem).toBeVisible()
  await orderItem.click()

  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText(order.number)
  await expect(dialog).toContainText(order.plate)
})

test('owner iş emri sekmelerinde gezinir ve ilk kalemi ekler', async ({ page }) => {
  const order = await createQuickOrder(page)
  await page.goto('/#orders')
  await page.getByLabel('İş emri, müşteri veya plaka ara').fill(order.plate)
  await page.locator('.orders-table tbody tr').filter({ hasText: order.plate }).first().click()

  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: /Arıza tespitine al/ }).click()
  await expect(dialog.locator('.order-detail-status .status-badge')).toContainText('Arıza tespiti')

  await dialog.getByRole('tab', { name: /Belgeler/ }).click()
  await expect(dialog.getByText('Yazdırılabilir belgeler')).toBeVisible()
  await dialog.getByRole('tab', { name: 'Geçmiş' }).click()
  await expect(dialog.getByText('Durum geçmişi')).toBeVisible()

  await dialog.getByRole('tab', { name: /Kalemler/ }).click()
  await dialog.getByRole('button', { name: '＋ Kalem ekle' }).click()
  const lineForm = dialog.locator('.line-add-form')
  await lineForm.getByLabel('Açıklama').fill(`E2E işçilik ${uniqueSuffix()}`)
  const description = await lineForm.getByLabel('Açıklama').inputValue()
  await lineForm.getByRole('button', { name: 'Kalemi ekle' }).click()
  await expect(dialog.locator('.line-list-v2')).toContainText(description)
})

test('owner firma müşteri kartı oluşturur', async ({ page }) => {
  const suffix = uniqueSuffix()
  const companyName = `E2E Filo ${suffix}`
  const taxNumber = String(Date.now()).slice(-10)
  await page.goto('/#customers')
  await expect(page.getByRole('heading', { name: 'Müşteri ve araçlar' })).toBeVisible()
  await page.getByRole('button', { name: /Müşteri ekle/ }).first().click()

  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Firma / filo' }).click()
  await dialog.getByLabel('Firma adı').fill(companyName)
  await dialog.getByLabel('Vergi / TC kimlik no').fill(taxNumber)
  await dialog.getByLabel('Yetkili kişi').fill('E2E Filo Yetkilisi')
  await dialog.getByRole('button', { name: 'Müşteriyi kaydet' }).click()
  await expect(dialog).toBeHidden()

  await page.getByPlaceholder('İsim, telefon veya plaka ara').fill(companyName)
  const row = page.locator('.table-panel').first().locator('tbody tr').filter({ hasText: companyName })
  await expect(row).toBeVisible()
  await expect(row).toContainText('Firma')
  await expect(row).toContainText(taxNumber)
})

test('owner hatırlatma ayarlarını kaydeder ve geri alır', async ({ page }) => {
  await page.goto('/#notifications')
  await expect(page.getByRole('heading', { name: 'Bildirimler' })).toBeVisible()
  await page.getByLabel('Kaç gün önce').fill('9')
  await page.getByLabel('Kaç saat önce').fill('12')
  await page.getByRole('button', { name: 'Ayarları kaydet' }).click()
  await expect(page.locator('.toast-success')).toContainText('Hatırlatma ayarları kaydedildi')

  await page.reload()
  await expect(page.getByLabel('Kaç gün önce')).toHaveValue('9')
  await expect(page.getByLabel('Kaç saat önce')).toHaveValue('12')

  await page.getByLabel('Kaç gün önce').fill('7')
  await page.getByLabel('Kaç saat önce').fill('24')
  await page.getByRole('button', { name: 'Ayarları kaydet' }).click()
  await expect(page.locator('.toast-success')).toContainText('Hatırlatma ayarları kaydedildi')
})

test('owner gün sonunu kapatır ve yeniden açar', async ({ page }) => {
  await page.goto('/#finance')
  await expect(page.getByRole('heading', { name: 'Gelir ve gider' })).toBeVisible()
  const panel = page.locator('.day-close-panel')
  await expect(panel).toBeVisible()

  // A previous run may have left the day closed; wait for the panel before checking.
  const reopen = panel.getByRole('button', { name: 'Kapanışı aç' })
  if (await reopen.isVisible().catch(() => false)) {
    await reopen.click()
    await expect(panel.getByLabel('Sayılan nakit (₺)')).toBeVisible()
  }
  await panel.getByLabel('Sayılan nakit (₺)').fill('0')
  await panel.getByRole('button', { name: 'Günü kapat' }).click()
  await expect(panel.getByText('Gün kapatıldı')).toBeVisible()

  await panel.getByRole('button', { name: 'Kapanışı aç' }).click()
  await expect(panel.getByLabel('Sayılan nakit (₺)')).toBeVisible()
})

test('owner destek talebi oluşturur ve listede görür', async ({ page }) => {
  const subject = `E2E destek ${uniqueSuffix()}`
  await page.goto('/#support')
  await expect(page.getByRole('heading', { name: 'Destek talepleri' })).toBeVisible()
  await page.getByLabel('Konu').fill(subject)
  await page.getByLabel('Mesaj').fill('Otomatik test talebi.')
  await page.getByRole('button', { name: 'Talebi gönder' }).click()
  const ticket = page.locator('.support-ticket').filter({ hasText: subject })
  await expect(ticket).toBeVisible()
  await expect(ticket).toContainText('Açık')
})

test('owner firma müşteri kartını düzenler', async ({ page }) => {
  const suffix = uniqueSuffix()
  const companyName = `E2E Düzenleme ${suffix}`
  const created = await page.request.post('/api/v1/customers', {
    data: { companyName, kind: 'Company', firstName: '', lastName: '', taxNumber: String(Date.now()).slice(-10), contactName: 'İlk Yetkili' },
    headers: await csrfHeaders(page),
  })
  expect(created.status()).toBe(201)

  await page.goto('/#customers')
  await page.getByPlaceholder('İsim, telefon veya plaka ara').fill(companyName)
  const row = page.locator('.table-panel').first().locator('tbody tr').filter({ hasText: companyName })
  await expect(row).toBeVisible()
  await row.getByRole('button', { name: 'Düzenle' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Yetkili kişi').fill('Yeni Yetkili')
  await dialog.getByLabel('Değişiklik gerekçesi').fill('E2E müşteri kartı düzenleme testi.')
  await dialog.getByRole('button', { name: 'Değişiklikleri kaydet' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.locator('.table-panel').first().locator('tbody tr').filter({ hasText: 'Yeni Yetkili' })).toBeVisible()
})
