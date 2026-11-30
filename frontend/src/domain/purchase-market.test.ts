import { expect, it } from 'vitest';
import { catalog, gbp, known, unknown } from './fixtures.test-support';
import type { CopyQuote } from './inventory';
import { previewPurchaseDraft, type PurchaseDraft } from './purchase-draft';
import { purchaseMarketEstimate } from './purchase-market';

const cards: PurchaseDraft['cards'] = [{ id: 'a', catalog, condition: 'LP', amount: '40' }, { id: 'b', catalog, condition: 'LP', amount: '40' }];
const quote: CopyQuote = { catalog, condition: 'LP', money: gbp(5000), observedAt: '2026-11-30T12:00:00Z', source: 'fixture' };
const convert = (value: CopyQuote['money']) => value.currency === 'GBP' ? value.minor : null;

it('counts physical duplicates and measures market against the total including shipping, in both pricing modes', () => {
  const draft: PurchaseDraft = { id: 'p', date: '2026-11-30', source: 'ebay', seller: '', currency: 'GBP', pricingMode: 'per-copy', shipping: '10', lotTotal: '80', cards, carrier: '', trackingNumber: '' };
  for (const pricingMode of ['per-copy', 'lot-total'] as const) {
    const result = purchaseMarketEstimate(cards, [quote], previewPurchaseDraft({ ...draft, pricingMode }).total, convert);
    expect(result).toMatchObject({ minor: 10000, priced: 2, count: 2 });
    expect(result.percent).toBeCloseTo(1 / 9);
  }
  expect(purchaseMarketEstimate(cards, [quote], gbp(12500), convert).percent).toBe(-0.2);
});

it('withholds full market value and percent for partial or mismatched evidence and missing FX', () => {
  const missing = [
    { ...cards[0]!, condition: 'unknown' as const },
    { ...cards[0]!, condition: 'NM' as const },
    { ...cards[0]!, catalog: { kind: 'unidentified' as const, description: 'Unknown card' } },
    ...('cardId' in catalog ? [
      { ...cards[0]!, catalog: { ...catalog, edition: 'first-edition' as const } },
      { ...cards[0]!, catalog: { ...catalog, edition: 'unknown' as const } },
      { ...cards[0]!, catalog: { ...catalog, language: known('ja') } },
      { ...cards[0]!, catalog: { ...catalog, language: unknown } },
      { ...cards[0]!, catalog: { ...catalog, finish: known('normal') } },
    ] : []),
  ];
  for (const card of missing) expect(purchaseMarketEstimate([cards[0]!, card], [quote], gbp(9000), convert))
    .toMatchObject({ minor: null, percent: null, priced: 1 });
  expect(purchaseMarketEstimate(cards, [quote], gbp(9000), () => null).minor).toBeNull();
  expect(purchaseMarketEstimate(cards, [quote, { ...quote, money: gbp(6000) }], gbp(9000), convert).minor).toBeNull();
});

it('uses current quotes, handles zero and missing totals, and rejects overflowing sums', () => {
  const zero = { ...quote, money: gbp(0), observedAt: '2026-11-30T13:00:00Z' };
  expect(purchaseMarketEstimate(cards, [quote, zero], gbp(9000), convert)).toMatchObject({ minor: 0, percent: -1 });
  expect(purchaseMarketEstimate(cards, [quote], gbp(0), convert).percent).toBeNull();
  expect(purchaseMarketEstimate(cards, [quote], null, convert)).toMatchObject({ minor: 10000, percent: null });
  expect(purchaseMarketEstimate([], [], gbp(0), convert).minor).toBeNull();
  expect(purchaseMarketEstimate(cards, [{ ...quote, money: gbp(Number.MAX_SAFE_INTEGER) }], gbp(1), convert).minor).toBeNull();
});
