import { useTranslation } from 'react-i18next';
import { priceablePurchaseCards, purchaseMarketEstimate } from '@/domain/purchase-market';
import type { PurchaseDraft } from '@/domain/purchase-draft';
import type { Money } from '@/domain/schema';
import { usePrintingPrices } from '@/features/inventory/use-inventory-prices';
import { useDisplayCurrency } from '@/services/display-currency';

export function PurchaseMarketRow({ draft, total, enabled, money }: {
  draft: PurchaseDraft; total: Money | null; enabled: boolean; money: (value: Money) => string;
}) {
  const { t, i18n } = useTranslation();
  const display = useDisplayCurrency();
  const prices = usePrintingPrices(priceablePurchaseCards(draft.cards).map(card => card.catalog), enabled);
  const estimate = purchaseMarketEstimate(draft.cards, enabled ? prices.quotes : [], total,
    value => value.currency === draft.currency ? value.minor : display?.convertTo(value.minor, value.currency, draft.currency) ?? null);
  const percent = estimate.percent === null ? null : new Intl.NumberFormat(i18n.language, {
    style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero',
  }).format(estimate.percent);
  const description = estimate.minor === null
    ? t('newPurchase.marketCoverage', { priced: estimate.priced, count: estimate.count })
    : t('newPurchase.marketComparison');
  return <div className="new-purchase-market" title={description}>
    <dt>{t('newPurchase.marketValue')}</dt>
    <dd aria-live="polite">
      <bdi>{estimate.minor !== null ? money({ currency: draft.currency, minor: estimate.minor }) : prices.loading ? '…' : '—'}</bdi>
      {percent !== null && <bdi className={estimate.percent! > 0 ? 'text-emerald-700' : estimate.percent! < 0 ? 'text-amber-700' : ''}>({percent})</bdi>}
      {estimate.minor === null && <span className="sr-only">{description}</span>}
    </dd>
  </div>;
}
