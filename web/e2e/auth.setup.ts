import { test as setup } from '@playwright/test'
import { login, owner, technician } from './support/auth'

setup('owner oturumu hazırla', async ({ page }) => {
  await login(page, owner)
  await page.context().storageState({ path: 'e2e/.auth/owner.json' })
})

setup('teknisyen oturumu hazırla', async ({ page }) => {
  await login(page, technician)
  await page.context().storageState({ path: 'e2e/.auth/technician.json' })
})
