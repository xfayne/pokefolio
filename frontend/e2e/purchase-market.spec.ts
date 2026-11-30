import { expect, test } from '@playwright/test';

test('purchase market row updates prices and shipping in one compact line, including RTL', async ({ page }) => {
  const skuRequests: string[] = [];
  await page.route('https://api.frankfurter.dev/**', route => route.fulfill({ json: [{ base: 'USD', quote: 'GBP', rate: 0.8, date: '2026-11-30' }] }));
  await page.route('https://openapi.tcgtracking.com/**', async route => {
    const url = route.request().url();
    if (url.endsWith('/skus')) skuRequests.push(url);
    const json = url.endsWith('/sets') ? { sets: [{ id: 630, name: 'Fossil' }] }
      : url.endsWith('/cards') ? { products: [{ id: 1, name: 'Gengar (5)', number: '05/62' }] }
      : { updated: '2026-11-30T12:00:00Z', products: { 1: {
        a: { lng: 'EN', cnd: 'LP', var: 'Unlimited Holofoil', mkt: 62.5 },
        b: { lng: 'EN', cnd: 'HP', var: 'Unlimited Holofoil', mkt: 25 },
        c: { lng: 'EN', cnd: 'LP', var: '1st Edition Holofoil', mkt: 125 },
      } } };
    await route.fulfill({ json });
  });
  await page.goto('./#/transactions/new');
  await page.getByLabel('Currency', { exact: true }).selectOption('GBP');
  for (let i = 0; i < 2; i++) {
    await page.getByRole('button', { name: 'Add card', exact: true }).click();
    await page.getByRole('searchbox', { name: 'Search cards', exact: true }).fill('gengar #5/62');
    await page.getByRole('dialog').getByRole('button', { name: /Gengar/ }).click();
    await page.getByLabel(`Condition ${i + 1}`, { exact: true }).selectOption('LP');
    await page.getByLabel(`Card cost ${i + 1}`, { exact: true }).fill('40');
  }
  await page.getByLabel('Shipping cost', { exact: true }).fill('10');
  const row = page.locator('.new-purchase-market');
  await expect(row).toHaveText('Estimated market value£100.00(+11.1%)');
  expect(skuRequests).toHaveLength(1);
  await page.getByLabel('Shipping cost', { exact: true }).fill('20');
  await expect(row).toContainText('(0%)');
  await page.getByLabel('Condition 1', { exact: true }).selectOption('HP');
  await expect(row).toContainText(/£70\.00\([-−]30%\)/);
  await page.getByLabel('Condition 1', { exact: true }).selectOption('LP');
  await page.getByRole('checkbox', { name: 'First Edition', exact: true }).first().check();
  await expect(row).toContainText('£150.00(+50%)');
  await page.getByRole('button', { name: 'Total / lot', exact: true }).click();
  await page.getByLabel('Card / lot total', { exact: true }).fill('80');
  await expect(row).toContainText('£150.00(+50%)');
  await page.getByLabel('Condition 2', { exact: true }).selectOption('unknown');
  await expect(row).toContainText('—');
  await expect(row.locator('bdi')).toHaveCount(1);
  await page.getByLabel('Condition 2', { exact: true }).selectOption('LP');
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await row.scrollIntoViewIfNeeded();
    expect(await row.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(await row.locator('dt').evaluate(el => el.getBoundingClientRect().height)).toBeLessThan(20);
  }
  await row.screenshot({ path: test.info().outputPath('purchase-market-en.png') });
  await page.getByRole('button', { name: 'Back to History', exact: true }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'עברית', exact: true }).click();
  await page.getByRole('button', { name: 'סגירה', exact: true }).click();
  await page.getByRole('button', { name: 'עסקה חדשה', exact: true }).click();
  await expect(row.locator('dt')).toHaveText('שווי שוק מוערך');
  expect(await row.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await row.screenshot({ path: test.info().outputPath('purchase-market-he.png') });
});
