import type { CopyView } from '@/domain/inventory';
import { costBasis, safeInteger } from '@/domain/money';
import { referenceConverter } from '@/domain/performance';
import type { Currency, Money } from '@/domain/schema';

export type CopyComparison = { market:number|null; basis:number|null; gain:number|null; roi:number|null; unavailableReason:'cost'|'market'|'fx'|'date'|null };
export type MarketChange = CopyComparison & { covered:number; total:number };

export function compareCopyToMarket(view:CopyView,currency:Currency,historical:ReturnType<typeof referenceConverter>,convert:(money:Money)=>number|null):CopyComparison {
  const copy=view.copy;
  const english=copy.catalog.kind==='identified' && copy.catalog.language.status==='known' && ['en','english'].includes(copy.catalog.language.value.toLowerCase());
  const eligible=copy.possession==='received'||copy.possession==='pending';
  const market=eligible&&english&&view.market.status!=='unavailable'?convert(view.market):null;
  // This Collection comparison uses recorded acquisition costs. Imported copies
  // can have a known card price without separately evidenced taxes/fees. Keep
  // those unknown fields intact; full financial P/L still uses acquisitionBasis.
  const costs=[copy.cardCost,copy.shippingCost,copy.taxCost,copy.feeCost];
  const knownCosts=costs.filter(cost=>cost.status==='exact'||cost.status==='estimated');
  const cardCost=copy.cardCost;
  const hasCardCost=cardCost.status==='exact'||cardCost.status==='estimated';
  const native=hasCardCost
    ?costBasis(knownCosts,cardCost.value.currency):{status:'unavailable' as const,reason:'Card cost unknown'};
  const date=copy.acquiredOn.status==='known'?copy.acquiredOn.value:null;
  const basis=native.status==='unavailable'?native:historical(native,currency,date);
  const amount=basis.status==='unavailable'?null:basis.minor;
  const gain=market!==null&&amount!==null?safeInteger(BigInt(market)-BigInt(amount)):null;
  let unavailableReason:CopyComparison['unavailableReason']=null;
  if(gain===null) {
    if(!hasCardCost)unavailableReason='cost';
    else if(amount===null)unavailableReason=native.status!=='unavailable'&&!date?'date':'fx';
    else unavailableReason=eligible&&english&&view.market.status!=='unavailable'?'fx':'market';
  }
  return {market,basis:amount,gain,roi:gain!==null&&amount!==null&&amount>0?gain/amount*100:null,unavailableReason};
}

/** Aggregate only matched cost/market pairs. Coverage prevents partial groups from appearing complete. */
export function summarizeMarketChange(comparisons:readonly CopyComparison[]):MarketChange {
  const known=comparisons.filter(row=>row.gain!==null&&row.basis!==null&&row.market!==null);
  const sum=(key:'market'|'basis'|'gain')=>known.length?safeInteger(known.reduce((total,row)=>total+BigInt(row[key]!),0n)):null;
  const market=sum('market'),basis=sum('basis'),gain=sum('gain');
  return {market,basis,gain,roi:gain!==null&&basis!==null&&basis>0?gain/basis*100:null,covered:known.length,total:comparisons.length,unavailableReason:gain===null?comparisons[0]?.unavailableReason??'market':null};
}

export function compareMarketChanges(a:MarketChange|undefined,b:MarketChange|undefined,ascending:boolean):number {
  const x=a?.gain??null,y=b?.gain??null;
  if(x===null)return y===null?0:1;
  if(y===null)return -1;
  return ascending?x-y:y-x;
}
