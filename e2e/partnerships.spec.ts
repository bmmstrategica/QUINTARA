/**
 * The Quintara Partnership Network across the apps: a business registers and proposes a partnership on the web without
 * membership, follows it in the Partner Portal, and the partnerships team finds it in the console's pipeline.
 */
import { expect, test } from '@playwright/test';

const WEB = 'http://localhost:3000', ADMIN = 'http://localhost:3001';
const company = `Atlantic House ${Date.now().toString(36)}`;

test.describe.serial('the Partnership Network', () => {
  test('the public page is open to everyone, from the main navigation', async ({ page }) => {
    await page.goto(`${WEB}/partnerships`);
    await expect(page.getByRole('heading', { level: 1, name: 'Extraordinary Partnerships. Shared Ambition.' })).toBeVisible();
    await expect(page.locator('.pn-cat')).toHaveCount(8);
    await expect(page.getByRole('link', { name: 'Become a Partner' }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Partner Sign In' }).first()).toBeVisible();
  });

  test('a business registers, proposes and follows it in the Partner Portal; the team sees it in the pipeline', async ({ page, browser }) => {
    await page.goto(`${WEB}/partnerships/apply?category=member_benefits`);
    await page.getByLabel('Full name').fill('Lerato Mokoena');
    await page.getByLabel('Work email').fill(`lerato.${Date.now()}@partner.example`);
    await page.locator('label.check input').check();
    await page.getByRole('button', { name: 'Create my partner account' }).click();
    await page.getByLabel('Company name *').fill(company);
    await page.getByLabel('City', { exact: true }).fill('Cape Town');
    await page.locator('label.check input').check();
    await page.getByRole('button', { name: 'Register and continue' }).click();
    await page.getByLabel('A short title *').fill('Exclusive privileges for members');
    await page.getByLabel(/Why you wish/).fill('Our guests and Quintara members share the same taste.');
    await page.getByLabel(/proposed collaboration/).fill('A member privilege at all our properties.');
    await page.getByLabel(/Value for Quintara members/).fill('Complimentary upgrades and preferential rates for members.');
    await page.getByLabel(/commercial structure/).fill('A 10% booking commission.');
    await page.getByLabel(/Expected outcomes/).fill('100 member nights.');
    await page.getByRole('button', { name: 'Save and continue' }).click();
    await page.getByRole('button', { name: 'Continue to review' }).click();
    await page.locator('label.check input').check();
    await page.getByRole('button', { name: 'Submit the proposal' }).click();
    await expect(page.getByRole('heading', { name: 'Thank you.' })).toBeVisible();

    await page.goto(`${WEB}/partnerships/portal`);
    await expect(page.getByRole('heading', { level: 1, name: company })).toBeVisible();
    await expect(page.getByText('Registered', { exact: true })).toBeVisible();

    const admin = await browser.newPage();
    await admin.goto(ADMIN);
    await admin.locator('input[type=email]').fill('admin@example.com');
    await admin.getByRole('button', { name: 'Sign in' }).click();
    await admin.goto(`${ADMIN}/partnerships/pipeline`);
    await admin.getByRole('button', { name: new RegExp(company) }).click();
    await expect(admin.getByRole('dialog')).toContainText('Indicative alignment', { timeout: 10_000 }).catch(async () => {
      await admin.getByRole('button', { name: 'QÉRA assessment' }).click();
      await expect(admin.getByRole('dialog')).toContainText('Indicative alignment');
    });
    await admin.close();
  });
});
