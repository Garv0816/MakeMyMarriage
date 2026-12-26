import { test, expect } from '@playwright/test'

test('React reads health through the Vite proxy and can refresh', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('status')).toHaveText('Express API connected')
  const response = page.waitForResponse('**/api/v1/health')
  await page.getByRole('button', { name: 'Check again' }).click()
  expect((await response).status()).toBe(200)
  await expect(page.getByRole('status')).toHaveText('Express API connected')
})
