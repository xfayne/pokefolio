import { matchingQuote, type CopyQuote } from './inventory';
import type { PurchaseDraft } from './purchase-draft';
import type { Money } from './schema';

export function priceablePurchaseCards(cards: PurchaseDraft['cards']) {
  return cards.filter(card => card.condition !== 'unknown' && card.catalog.kind === 'identified'
    && card.catalog.edition !== 'unknown' && card.catalog.finish.status === 'known'
    && card.catalog.language.status === 'known' && ['en', 'english'].includes(card.catalog.language.value.toLowerCase()));
}

/** Compare every physical copy to today's exact printing/condition quote. Never value partial coverage as the full purchase. */
export function purchaseMarketEstimate(cards: PurchaseDraft['cards'], quotes: readonly CopyQuote[], total: Money | null,
  convert: (money: Money) => number | null) {
  const values = priceablePurchaseCards(cards).flatMap(card => {
    const quote = card.condition === 'unknown' ? null : matchingQuote(quotes, card.catalog, card.condition);
    const minor = quote ? convert(quote.money) : null;
    return minor !== null && Number.isSafeInteger(minor) && minor >= 0 ? [minor] : [];
  });
  const sum = values.reduce((sum, minor) => sum + BigInt(minor), 0n);
  const minor = cards.length > 0 && values.length === cards.length && sum <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(sum) : null;
  // Positive means market value exceeds the entire purchase cost, including shipping.
  const percent = minor !== null && total && total.minor > 0 ? (minor - total.minor) / total.minor : null;
  return { minor, percent, priced: values.length, count: cards.length };
}
