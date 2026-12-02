import { expect, it } from 'vitest';
import { selectInventory, type CopyView } from '@/domain/inventory';
import { acquisitionBasis, referenceConverter } from '@/domain/performance';
import type { CardCopy, Cost, Money } from '@/domain/schema';
import { createSampleCopies, sampleCatalog, sampleOwner, sampleQuotes } from './sample';
import { compareCopyToMarket, summarizeMarketChange } from './market-change';

const convert = (money: Money) => money.currency === 'USD' ? money.minor : null;
const unknown: Cost = { status: 'unknown', reason: 'Not separately recorded' };
const exact = (minor: number, currency: Money['currency'] = 'USD'): Extract<Cost,{status:'exact'}> => ({status:'exact',value:{minor,currency},evidenceRef:'test'});
const view = (patch: Partial<CardCopy> = {}): CopyView => selectInventory(sampleOwner,
  [{...createSampleCopies()[0]!,...patch}],sampleCatalog,sampleQuotes,'USD').groups[0]!.copies[0]!;

it('compares pending imported prices with known shipping despite unrecorded taxes and fees', () => {
  const item = view({possession:'pending',cardCost:exact(18000),shippingCost:exact(1000),taxCost:unknown,feeCost:unknown});
  const result = compareCopyToMarket(item,'USD',referenceConverter([]),convert);
  expect(result).toMatchObject({market:26000,basis:19000,gain:7000,unavailableReason:null});
  expect(result.roi).toBeCloseTo(7000/19000*100);
  // Collection's recorded-cost comparison must not relax financial P/L evidence.
  expect(acquisitionBasis([item.copy.cardCost,item.copy.shippingCost,unknown,unknown],null,'USD',referenceConverter([])).status).toBe('unavailable');
  expect(item.copy.taxCost).toEqual(unknown);
});

it('retains known ancillary expenses, including estimated and zero costs', () => {
  const result = compareCopyToMarket(view({cardCost:exact(18000),shippingCost:unknown,taxCost:exact(500),feeCost:{status:'estimated',value:{currency:'USD',minor:200},method:'Recorded estimate'}}),'USD',referenceConverter([]),convert);
  expect(result).toMatchObject({basis:18700,gain:7300});
  expect(compareCopyToMarket(view({cardCost:exact(0),shippingCost:unknown,taxCost:unknown,feeCost:unknown}),'USD',referenceConverter([]),convert)).toMatchObject({basis:0,gain:26000,roi:null});
});

it('requires a recorded card cost and never substitutes ancillary expenses for an unknown or unallocated price', () => {
  for (const cardCost of [unknown,{status:'unallocated',lotId:'lot'}] as Cost[]) {
    expect(compareCopyToMarket(view({cardCost,shippingCost:exact(1000)}),'USD',referenceConverter([]),convert)).toMatchObject({basis:null,gain:null,unavailableReason:'cost'});
  }
});

it('keeps dated FX requirements and identifies missing dates or rates without using current FX', () => {
  const item = view({cardCost:exact(16000,'GBP'),shippingCost:exact(800,'GBP'),taxCost:unknown,feeCost:unknown});
  const historical = referenceConverter([{date:'2026-11-12',quote:'GBP',rate:.8}]);
  expect(compareCopyToMarket(item,'USD',historical,convert)).toMatchObject({basis:21000,gain:5000});
  expect(compareCopyToMarket(item,'USD',referenceConverter([]),convert)).toMatchObject({gain:null,unavailableReason:'fx'});
  expect(compareCopyToMarket({...item,copy:{...item.copy,acquiredOn:{status:'unknown',reason:'Not recorded'}}},'USD',historical,convert)).toMatchObject({gain:null,unavailableReason:'date'});
  expect(compareCopyToMarket(view({acquiredOn:{status:'unknown',reason:'Not recorded'}}),'USD',referenceConverter([]),convert).gain).toBe(8000);
});

it('distinguishes missing market prices and current FX from unknown cost', () => {
  const item = view();
  const unpriced = compareCopyToMarket({...item,market:{status:'unavailable',reason:'No matching quote'}},'USD',referenceConverter([]),convert);
  expect(unpriced).toMatchObject({basis:18000,gain:null,unavailableReason:'market'});
  expect(summarizeMarketChange([unpriced])).toMatchObject({gain:null,covered:0,total:1,unavailableReason:'market'});
  expect(compareCopyToMarket(item,'USD',referenceConverter([]),()=>null)).toMatchObject({gain:null,unavailableReason:'fx'});
});
