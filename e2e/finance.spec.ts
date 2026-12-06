/**
 * The Finance Centre in the browser: the dashboard reads the ledger, a report previews and downloads as PDF, Excel
 * and CSV, and a journal entered by hand waits for approval.
 */
import { expect, test } from '@playwright/test';

const ADMIN = 'http://localhost:3001';

test('finance: dashboard, a report with its downloads, and a journal sent for approval', async ({ page }) => {
  await page.goto(ADMIN);
  await page.locator('input[type=email]').fill('admin@example.com');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Good (morning|afternoon|evening)/ })).toBeVisible();

  await page.getByRole('link', { name: 'Finance centre' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Finance Centre' })).toBeVisible();
  await expect(page.getByText('Revenue and costs by month')).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Memberships' })).toBeVisible();

  await page.getByRole('navigation', { name: 'Finance Centre' }).getByRole('link', { name: 'Reports' }).click();
  await page.getByRole('button', { name: 'Balance sheet' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Balance sheet' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Total assets' }).first()).toBeVisible();
  await expect(page.getByText(/The statement balances/)).toBeVisible();
  for (const [name, type] of [['PDF', 'application/pdf'], ['Excel', 'spreadsheetml'], ['CSV', 'text/csv']] as const) {
    const href = await page.getByRole('link', { name, exact: true }).first().getAttribute('href');
    const r = await page.request.get(href!);
    expect(r.status(), name).toBe(200);
    expect(r.headers()['content-type']).toContain(type);
  }

  await page.getByRole('navigation', { name: 'Finance Centre' }).getByRole('link', { name: 'Ledger' }).click();
  await page.getByRole('button', { name: 'New journal' }).click();
  const drawer = page.getByRole('dialog');
  await drawer.getByLabel('Description').fill('Office rent, test');
  await drawer.getByLabel('Line 1 account').selectOption('6400');
  await drawer.getByLabel('Line 1 debit').fill('2500');
  await drawer.getByLabel('Line 2 account').selectOption('1000');
  await drawer.getByLabel('Line 2 credit').fill('2500');
  await expect(drawer.getByText('Balanced')).toBeVisible();
  await drawer.getByRole('button', { name: 'Send for approval' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const row = page.getByRole('row', { name: /Office rent, test/ });
  await expect(row).toContainText('Awaiting approval');
  await row.click();
  // The person who entered it cannot approve it.
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Approve and post' })).toBeDisabled();
});
