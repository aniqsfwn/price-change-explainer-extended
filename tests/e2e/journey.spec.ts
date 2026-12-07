import { expect, test, type Page } from '../../src/e2e-kit.ts'

const DEMO = 'Demo-Only-2026!'

async function signIn(page: Page, email: string, password = DEMO) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
}

async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
}

test('a supplier submits, the item manager approves, procurement reads the reason', async ({ page }) => {
  const reason = `Nickel surcharge from the mill ${Date.now()}`
  await signIn(page, 'bintang@demo.test')
  await page.getByRole('link', { name: 'Submit a price' }).click()
  await page.getByLabel('Item').selectOption('100018')
  await page.getByLabel('Price', { exact: true }).fill('12.95')
  await page.getByLabel('Effective from').fill('2027-05-01')
  await page.getByLabel('Reason for the change (required)').fill(reason)
  await page.getByRole('button', { name: 'Submit price' }).click()
  await expect(page.getByRole('status')).toContainText('received')
  await page.getByRole('link', { name: 'See its status' }).click()
  await expect(page.getByRole('row', { name: new RegExp(reason) })).toContainText('pending')
  await signOut(page)

  await signIn(page, 'manager@demo.test')
  const row = page.getByRole('row', { name: new RegExp(reason) })
  await row.getByRole('button', { name: 'Approve' }).click()
  await expect(page.getByRole('status').first()).toContainText('approved')
  await signOut(page)

  await signIn(page, 'buyer@demo.test')
  await page.getByLabel('Product').selectOption('200004')
  await page.getByLabel('Re-cost at date').fill('2027-05-01')
  await page.getByRole('button', { name: 'Compare' }).click()
  await expect(page.getByText(reason)).toBeVisible()
  await page.getByRole('button', { name: 'Explain the change' }).click()
  await expect(page.getByText('Written by the rule-based fallback')).toBeVisible()
})

test('a supplier cannot open the item manager page', async ({ page }) => {
  await signIn(page, 'dongguan@demo.test')
  await page.goto('/manager')
  await expect(page).toHaveURL(/\/supplier$/)
})

test('an administrator resets a password on the page, and only the new one works', async ({ page }) => {
  await signIn(page, 'admin@e2e.test', 'e2e-admin-password')
  await page.goto('/admin')
  await page.getByLabel('Email').fill('reset@e2e.test')
  await page.getByLabel('Name').fill('Reset Test')
  await page.getByLabel('Role').selectOption('procurement')
  await page.getByLabel('First password (12+ characters)').fill('first password 1')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('status')).toContainText('created')
  await page.getByLabel('Account', { exact: true }).selectOption({ label: 'reset@e2e.test' })
  await page.getByLabel('New password (12+ characters)').fill('second password 2')
  await page.getByRole('button', { name: 'Reset password' }).click()
  await expect(page.getByRole('status')).toContainText('Password reset for reset@e2e.test')
  await signOut(page)
  await page.getByLabel('Email').fill('reset@e2e.test')
  await page.getByLabel('Password').fill('first password 1')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByText('Wrong email or password.')).toBeVisible()
  await signIn(page, 'reset@e2e.test', 'second password 2')
})

test('forms cannot be sent before the page is ready', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false })
  const page = await context.newPage()
  await page.goto('/login')
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeDisabled()
  await context.close()
})
