import {expect,it} from 'vitest';
import {purchaseCommit} from './purchase-commit';
import {createPurchaseDraft} from '@/features/transactions/purchase-draft-seed';
import {purchaseDeletionCommit,validatePurchaseDeletion,activePortfolioRecords} from './purchase-deletion';
import {selectHistory} from './transaction-history';
import {newSaleDraft,saleCommit,reverseSaleCommit,selectSaleDetails} from './sale';
import type {PortfolioCommit,PortfolioRecord} from './persistence';
const at='2026-11-21T00:00:00Z';
const later='2026-11-22T00:00:00Z';
function apply(records:readonly PortfolioRecord[],command:PortfolioCommit):PortfolioRecord[]{
 return [...records.map(e=>command.updates.find(u=>u.before.collection===e.collection&&u.before.record.id===e.record.id)?.after??e),...command.creates.filter(e=>e.collection!=='revisions')];
}
it('blocks active sales and retains reversed-sale evidence after deletion',()=>{
 const draft=createPurchaseDraft(true);
 const initial=purchaseCommit('owner',draft,at).creates.map(e=>e.collection==='copies'?{...e,record:{...e.record,possession:'received' as const}}:e);
 const copies=initial.flatMap(e=>e.collection==='copies'?[e.record]:[]);
 const sale=saleCommit('owner',{...newSaleDraft(),id:'sale-test',date:'2026-11-22',currency:'USD',cards:[{copyId:copies[0]!.id,amount:'10'}]},copies,later);
 const sold=apply(initial,sale);
 expect(()=>purchaseDeletionCommit('owner',draft.id,sold,'2026-11-23T00:00:00Z')).toThrow();
 const reversed=apply(sold,reverseSaleCommit('owner','sale-test',sold,'2026-11-23T00:00:00Z'));
 const deleted=apply(reversed,purchaseDeletionCommit('owner',draft.id,reversed,'2026-11-24T00:00:00Z'));
 const active=activePortfolioRecords(deleted);
 const history={ownerUid:'owner',catalog:[],inTransit:[],copies:[],archivedCopies:active.flatMap(e=>e.collection==='copies'?[e.record]:[]),transactions:active.flatMap(e=>e.collection==='transactions'?[e.record]:[]),saleLines:active.flatMap(e=>e.collection==='lines'&&'copyId' in e.record?[e.record]:[])};
 expect(selectHistory(history)).toMatchObject([{id:'sale-test',status:'reversed',minor:0}]);
 expect(selectSaleDetails(history,'sale-test')?.copies[0]?.copy.id).toBe(copies[0]!.id);
});
it('groups immutable audits for large deletions and rejects incomplete snapshots',()=>{
 const seed=createPurchaseDraft(true);
 const draft={...seed,cards:Array.from({length:41},(_,i)=>({...seed.cards[0]!,id:'copy-'+i,amount:'1'}))};
 const initial=purchaseCommit('owner',draft,at).creates;
 const command=purchaseDeletionCommit('owner',draft.id,initial,later);
 expect(command.updates).toHaveLength(42);expect(command.creates).toHaveLength(2);
 expect(validatePurchaseDeletion(command)).toBe(true);
 const torn=initial.map(e=>e.collection==='transactions'?command.updates[0]!.after:e);
 expect(()=>activePortfolioRecords(torn)).toThrow('incomplete');
});
