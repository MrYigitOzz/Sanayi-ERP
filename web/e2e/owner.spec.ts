import { expect, test } from '@playwright/test'
import { uniqueSuffix } from './support/auth'

test('owner CSV müşterilerini aktarır, tekrar aktarımı atlar ve kaydı listede görür', async ({ page }) => {
  const suffix = uniqueSuffix()
  const lastName = `E2E${suffix}`
  const phoneSuffix = suffix.slice(-9)
  const csv = [
    'Ad;Soyad;Telefon;E-posta;Plaka;Marka;Model',
    `E2E;${lastName};0555 ${phoneSuffix};e2e.${suffix}.1@example.com;34 E2E ${suffix.slice(-4)};Renault;Clio`,
    `E2E;${lastName}B;0556 ${phoneSuffix};e2e.${suffix}.2@example.com;34 E2E ${suffix.slice(-4)}B;Fiat;Egea`,
  ].join('\n')

  await page.goto('/#import')
  await expect(page.getByRole('heading', { name: 'Veri aktarımı' })).toBeVisible()

  await page.getByRole('button', { name: 'Tabloyu yapıştır / elle yaz' }).click()
  await page.locator('.import-paste textarea').fill(csv)
  await page.getByRole('button', { name: 'Önizle', exact: true }).click()

  const preview = page.locator('.import-preview-panel')
  await expect(preview.getByRole('heading', { name: 'Önizleme · manuel-customers.csv' })).toBeVisible()
  await expect(preview).toContainText('2 satır · 2 hazır')

  await page.getByRole('button', { name: 'Seçilen 2 satırı aktar' }).click()
  await expect(page.getByRole('heading', { name: 'Aktarım tamamlandı' })).toBeVisible()
  // Each CSV row creates one customer and one vehicle, so the counter reports 4 records.
  await expect(page.locator('.import-result-stats > div').filter({ hasText: 'Oluşturulan' }).locator('b')).toHaveText('4')

  await page.getByRole('navigation', { name: 'Ana menü' })
    .getByRole('button', { name: 'Müşteriler & araçlar' }).click()
  await expect(page.getByRole('heading', { name: 'Müşteri ve araçlar' })).toBeVisible()
  await page.getByPlaceholder('İsim, telefon veya plaka ara').fill(lastName)
  await expect(page.locator('.table-panel').first()).toContainText(lastName)

  await page.getByRole('navigation', { name: 'Ana menü' })
    .getByRole('button', { name: 'Hızlı veri aktarımı' }).click()
  await page.getByRole('button', { name: 'Tabloyu yapıştır / elle yaz' }).click()
  await page.locator('.import-paste textarea').fill(csv)
  await page.getByRole('button', { name: 'Önizle', exact: true }).click()

  const duplicatePreview = page.locator('.import-preview-panel')
  await expect(duplicatePreview).toContainText('2 satır · 2 hazır')
  await expect(duplicatePreview).toContainText('mevcut müşteri kullanılacak')
  await expect(duplicatePreview).toContainText('mevcut araç kullanılacak')

  // Re-importing the same rows must not create duplicates; the commit skips them.
  await page.getByRole('button', { name: 'Seçilen 2 satırı aktar' }).click()
  await expect(page.getByRole('heading', { name: 'Aktarım tamamlandı' })).toBeVisible()
  await expect(page.locator('.import-result-stats > div').filter({ hasText: 'Oluşturulan' }).locator('b')).toHaveText('0')
  await expect(page.locator('.import-result-stats > div').filter({ hasText: 'Atlanan' }).locator('b')).toHaveText('2')
})

test('owner aynı idempotency anahtarıyla ikinci kez kayıt oluşturmaz', async ({ page }) => {
  const suffix = uniqueSuffix()
  const csrf = (await page.context().cookies()).find(cookie => cookie.name === 'oto-servis-csrf')?.value
  expect(csrf).toBeTruthy()

  const payload = {
    kind: 'customers',
    fileName: 'e2e-idempotency.csv',
    idempotencyKey: `e2e-${suffix}`,
    rows: [{
      rowNumber: 2,
      values: {
        firstName: 'E2E',
        lastName: `Idem${suffix}`,
        phone: `0557 ${suffix.slice(-9)}`,
        email: `e2e.idem.${suffix}@example.com`,
        plate: `34 IDM ${suffix.slice(-4)}`,
      },
    }],
  }
  const headers = { 'X-CSRF-Token': csrf! }

  const first = await page.request.post('/api/v1/imports/commit', { data: payload, headers })
  expect(first.status()).toBe(200)
  const firstBody = await first.json()
  expect(firstBody.duplicate).toBe(false)
  expect(firstBody.createdCount).toBe(2)

  const second = await page.request.post('/api/v1/imports/commit', { data: payload, headers })
  expect(second.status()).toBe(200)
  const secondBody = await second.json()
  expect(secondBody.duplicate).toBe(true)
  expect(secondBody.batchId).toBe(firstBody.batchId)
  expect(secondBody.createdCount).toBe(2)
})

test('owner KVKK veri özetini indirir ve müşteriyi anonimleştirir', async ({ page }) => {
  const suffix = uniqueSuffix()
  const lastName = `Kvkk${suffix}`
  const email = `e2e.kvkk.${suffix}@example.com`
  const phone = `0558 ${suffix.slice(-9)}`
  const plate = `34 KVK ${suffix.slice(-4)}`
  const normalizedPlate = plate.replace(/\s/g, '')
  const csrf = (await page.context().cookies()).find(cookie => cookie.name === 'oto-servis-csrf')?.value
  expect(csrf).toBeTruthy()
  const headers = { 'X-CSRF-Token': csrf! }

  const created = await page.request.post('/api/v1/customers', {
    data: { firstName: 'Gizem', lastName, phone, email, plate, make: 'Renault', model: 'Clio' },
    headers,
  })
  expect(created.status()).toBe(201)
  const customer = await created.json()

  const exported = await page.request.get(`/api/v1/customers/${customer.id}/privacy/export`)
  expect(exported.status()).toBe(200)
  expect(exported.headers()['content-type']).toContain('application/json')
  const exportBody = await exported.json()
  expect(exportBody.customer.email).toBe(email)
  expect(exportBody.vehicles[0].plate).toBe(normalizedPlate)
  expect(JSON.stringify(exportBody)).not.toContain('storageKey')

  await page.goto('/#customers')
  await expect(page.getByRole('heading', { name: 'Müşteri ve araçlar' })).toBeVisible()
  await page.getByPlaceholder('İsim, telefon veya plaka ara').fill(lastName)
  const row = page.locator('.table-panel').first().locator('tbody tr').filter({ hasText: lastName })
  await expect(row).toBeVisible()
  await row.getByRole('button', { name: 'KVKK' }).click()

  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'KVKK veri işlemleri' })).toBeVisible()
  await expect(dialog).toContainText(email)
  const download = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Veri özetini indir (JSON)' }).click(),
  ])
  expect(download[0].suggestedFilename()).toBe(`kvkk-veri-ozeti-${customer.id}.json`)

  await dialog.getByLabel('Talep gerekçesi').fill('Veri sahibi 10.12.2026 tarihli e-posta ile silme talebinde bulundu.')
  await dialog.getByRole('checkbox').check()
  await dialog.getByPlaceholder('ANONİMLEŞTİR').fill('ANONİMLEŞTİR')
  await dialog.getByRole('button', { name: 'Müşteriyi anonimleştir' }).click()
  await expect(dialog).toBeHidden()

  const repeat = await page.request.post(`/api/v1/customers/${customer.id}/privacy/anonymize`, {
    data: { reason: 'Tekrarlanan silme talebi denemesi.', confirmation: 'ANONİMLEŞTİR' },
    headers,
  })
  expect(repeat.status()).toBe(409)

  const after = await page.request.get(`/api/v1/customers/${customer.id}/privacy/export`)
  expect(after.status()).toBe(200)
  const afterBody = await after.json()
  expect(afterBody.customer.name).toBe('Anonim Müşteri')
  expect(afterBody.customer.email).toBeNull()
  expect(afterBody.customer.phone).toBeNull()
  expect(JSON.stringify(afterBody)).not.toContain(email)

  const blockedUpdate = await page.request.put(`/api/v1/customers/${customer.id}`, {
    data: { firstName: 'Gizem', lastName, companyName: null, phone, email, reason: 'Anonim kaydı yeniden kimliklendirme denemesi.' },
    headers,
  })
  expect(blockedUpdate.status()).toBe(409)

  const blockedInvite = await page.request.post('/api/v1/portal-invites', {
    data: { customerId: customer.id, vehicleId: afterBody.vehicles[0].id, email },
    headers,
  })
  expect(blockedInvite.status()).toBe(409)

  await page.getByPlaceholder('İsim, telefon veya plaka ara').fill(normalizedPlate)
  const anonymized = page.locator('.table-panel').first().locator('tbody tr').filter({ hasText: normalizedPlate })
  await expect(anonymized).toContainText('Anonim Müşteri')
  await expect(anonymized.getByText('Anonimleştirildi')).toBeVisible()
})

test('owner plaka ile iş emri açar ve arıza tespitine alır', async ({ page }) => {
  const suffix = uniqueSuffix()
  const plate = `34E2E${suffix.slice(-6)}`

  await page.goto('/#orders')
  await expect(page.getByRole('heading', { name: 'İş emirleri' })).toBeVisible()

  await page.getByLabel('Hızlı kabul plakası').fill(plate)
  await page.locator('.quick-plate-form').getByRole('button', { name: 'Kabul et' }).click()

  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText(plate)
  await expect(dialog.locator('.order-detail-status .status-badge')).toContainText('Kabul edildi')

  const number = (await dialog.locator('.modal-head h3').innerText()).trim()
  await dialog.getByRole('button', { name: /Arıza tespitine al/ }).click()
  await expect(dialog.locator('.order-detail-status .status-badge')).toContainText('Arıza tespiti')
  await expect(dialog.locator('.roadmap-step.current')).toContainText('Arıza tespiti')

  await dialog.getByRole('button', { name: 'Pencereyi kapat' }).click()
  await page.getByLabel('İş emri, müşteri veya plaka ara').fill(plate)
  await expect(page.locator('.orders-table')).toContainText(number)
  await expect(page.locator('.orders-table')).toContainText(plate)
})
