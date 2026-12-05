import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('https://api.frankfurter.dev/**', route => route.fulfill({ json: [
    { base: 'USD', quote: 'EUR', rate: 0.9, date: '2026-12-04' },
  ] }));
  await page.route('https://openapi.tcgtracking.com/**', route => route.abort());
});

test('Settings preserves catalog and card state through arrow and browser back', async ({ page }) => {
  await page.goto('./#/collection/binder?inventory=sample');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  const results = page.locator('.catalog-scroll-region');
  await expect(results.locator('.catalog-result')).toHaveCount(60);
  const row = results.locator('.catalog-result').nth(13);
  await row.scrollIntoViewIfNeeded();
  const scroll = await results.evaluate(el => el.scrollTop);
  await row.click();
  const card = page.getByRole('dialog', { name: 'Card details', exact: true });
  await expect(card).toBeVisible();
  const name = await card.locator('.card-identity h2').innerText();
  await card.getByRole('checkbox', { name: 'First Edition', exact: true }).check();
  await card.evaluate(el => { (el.querySelector('.sheet-content') as HTMLElement).scrollTop = 100; el.setAttribute('data-preserved', 'yes'); });
  const cardScroll = await card.locator('.sheet-content').evaluate(el => el.scrollTop);
  await card.getByRole('button', { name: 'Settings', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true });
  await settings.getByLabel('Display currency').selectOption('EUR');
  await settings.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(card).toHaveAttribute('data-preserved', 'yes');
  await expect(card.locator('.card-identity h2')).toHaveText(name);
  await expect(card.getByRole('checkbox', { name: 'First Edition', exact: true })).toBeChecked();
  expect(await card.locator('.sheet-content').evaluate(el => el.scrollTop)).toBe(cardScroll);
  await card.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(settings.getByLabel('Display currency')).toHaveValue('EUR');
  await page.goBack();
  await expect(settings).toHaveCount(0);
  await expect(card).toHaveAttribute('data-preserved', 'yes');
  await card.getByRole('button', { name: 'Back to card', exact: true }).click();
  expect(await results.evaluate(el => el.scrollTop)).toBe(scroll);
  await page.getByRole('dialog', { name: 'Search cards', exact: true }).getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page).toHaveURL(/collection\/binder\?inventory=sample$/);
});

test('Settings changes sample card display currency while details remain mounted', async ({ page }) => {
  await page.goto('./#/collection/cards?inventory=sample');
  await page.getByRole('button', { name: /^Card details: Snorlax/ }).click();
  const card = page.getByRole('dialog', { name: 'Card details', exact: true });
  await expect(card).toContainText('$');
  await card.getByRole('button', { name: 'Settings', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true });
  await settings.getByLabel('Display currency').selectOption('EUR');
  await settings.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(card).toBeVisible();
  await expect(card).toContainText('€');
});

test('Settings preserves a purchase picker and draft, with save accessible at 320px', async ({ page }) => {
  await page.goto('./#/transactions/new?transactions=sample');
  await page.getByLabel('Seller', { exact: true }).fill('Navigation draft');
  await page.getByRole('button', { name: 'Add card', exact: true }).click();
  const picker = page.getByRole('dialog', { name: 'Search cards', exact: true });
  await picker.getByRole('searchbox').fill('ancient mew');
  await picker.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('dialog', { name: 'Settings', exact: true }).getByRole('button', { name: 'Back', exact: true }).click();
  await expect(picker.getByRole('searchbox')).toHaveValue('ancient mew');
  await picker.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByLabel('Seller', { exact: true })).toHaveValue('Navigation draft');
  await page.setViewportSize({ width: 320, height: 700 });
  const header = page.locator('.app-shell > header');
  await expect(header.getByRole('button', { name: 'Save purchase', exact: true })).toBeInViewport();
  await expect(header.getByRole('button', { name: 'Settings', exact: true })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('transaction back returns to Overview rather than History', async ({ page }) => {
  await page.goto('./#/transactions/overview?transactions=sample');
  await page.locator('a[href*="/transactions/purchases/"]').first().click();
  await expect(page).toHaveURL(/transactions\/purchases\//);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('dialog', { name: 'Settings', exact: true }).getByRole('button', { name: 'Back', exact: true }).click();
  await page.locator('.app-shell > header').getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page).toHaveURL(/transactions\/overview\?transactions=sample$/);
});
