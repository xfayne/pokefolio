import { prepareCommit, portfolioRecordSchema, type PortfolioCommit, type PortfolioRecord } from './persistence';
import { revisionSchema } from './schema';

type CopyEntry = Extract<PortfolioRecord,{collection:'copies'}>;
function activeCopies(records:readonly PortfolioRecord[],id:string):CopyEntry[] {
  return records.filter((e):e is CopyEntry=>e.collection==='copies' && e.record.acquisition.kind==='purchase' &&
    e.record.acquisition.transactionId===id && !e.record.removedFromPurchase && !e.record.removedFromImport);
}
export function isPurchaseDeletion(command:PortfolioCommit) {
  return command.updates.some(u=>u.after.collection==='transactions' && u.after.record.kind==='purchase' && !!u.after.record.deletedAt);
}
export function canDeletePurchase(records:readonly PortfolioRecord[],id:string) {
  const entry=records.find(e=>e.collection==='transactions'&&e.record.id===id);
  return !!entry && entry.collection==='transactions' && entry.record.kind==='purchase' && !entry.record.deletedAt &&
    entry.record.settlement==='unknown' && activeCopies(records,id).every(e=>e.record.disposition==='held');
}
export function purchaseDeletionCommit(owner:string,id:string,records:readonly PortfolioRecord[],at:string):PortfolioCommit {
  if(!canDeletePurchase(records,id)) throw Error('Purchase cannot be deleted while dependent activity exists');
  const entry=records.find(e=>e.collection==='transactions'&&e.record.id===id)!;
  if(entry.collection!=='transactions'||entry.record.kind!=='purchase'||entry.record.ownerUid!==owner) throw Error('Purchase unavailable');
  const updates:PortfolioCommit['updates']=[{before:entry,after:portfolioRecordSchema.parse({
    collection:'transactions',record:{...entry.record,deletedAt:at,revision:entry.record.revision+1,updatedAt:at}
  })},...activeCopies(records,id).map(before=>({before,after:portfolioRecordSchema.parse({
    collection:'copies',record:{...before.record,removedFromPurchase:true,revision:before.record.revision+1,updatedAt:at}
  })}))];
  const creates:PortfolioRecord[]=[];
  // Group immutable snapshots within the existing Firestore audit budget.
  for(let i=0;i<updates.length;i+=40){
    const group=updates.slice(i,i+40),first=group[0]!;
    creates.push({collection:'revisions',record:revisionSchema.parse({
      schemaVersion:1,id:'audit-'+crypto.randomUUID(),ownerUid:owner,actorUid:owner,revision:1,
      createdAt:at,updatedAt:at,recordId:first.before.record.id,operation:'reverse',reason:'Purchase deleted',
      before:first.before.record,after:first.after.record,
      ...(group.length>1?{additional:Object.fromEntries(group.slice(1).map(u=>[u.before.record.id,{before:u.before.record,after:u.after.record}]))}:{})
    })});
  }
  return prepareCommit(owner,{ownerUid:owner,idempotencyKey:'delete-'+crypto.randomUUID(),creates,updates},450);
}
export function validatePurchaseDeletion(command:PortfolioCommit):boolean {
  if(!isPurchaseDeletion(command)) return false;
  const headers=command.updates.filter(u=>u.after.collection==='transactions');
  const header=headers[0];
  if(headers.length!==1||!header||header.before.collection!=='transactions'||header.after.collection!=='transactions'||
    header.before.record.kind!=='purchase'||header.after.record.kind!=='purchase'||header.before.record.deletedAt||
    header.before.record.settlement!=='unknown'||header.after.record.deletedAt!==header.after.record.updatedAt||
    command.creates.some(e=>e.collection!=='revisions'||e.record.operation!=='reverse'))
    throw Error('Invalid purchase deletion');
  const id=header.before.record.id,at=header.after.record.updatedAt;
  const same=(expected:unknown,actual:PortfolioRecord)=>JSON.stringify(portfolioRecordSchema.parse(expected))===JSON.stringify(actual);
  if(!same({collection:'transactions',record:{...header.before.record,deletedAt:at,revision:header.before.record.revision+1,updatedAt:at}},header.after))
    throw Error('Deletion cannot rewrite purchase evidence');
  for(const u of command.updates){
    if(u===header) continue;
    if(u.before.collection!=='copies'||u.after.collection!=='copies'||u.before.record.disposition!=='held'||
      u.before.record.removedFromPurchase||u.before.record.removedFromImport||u.before.record.acquisition.kind!=='purchase'||
      u.before.record.acquisition.transactionId!==id||
      !same({collection:'copies',record:{...u.before.record,removedFromPurchase:true,revision:u.before.record.revision+1,updatedAt:at}},u.after))
      throw Error('Invalid deleted copy');
  }
  return true;
}

/** Keep tombstoned copies for historical sale/audit lookups, but omit deleted
 * transaction/line/membership records and shipments with no remaining members. */
export function activePortfolioRecords(records:readonly PortfolioRecord[]):PortfolioRecord[] {
  const deleted=new Set(records.flatMap(e=>e.collection==='transactions'&&e.record.kind==='purchase'&&e.record.deletedAt?[e.record.id]:[]));
  if(!deleted.size) return [...records];
  const deletedCopies=new Set(records.flatMap(e=>e.collection==='copies'&&e.record.acquisition.kind==='purchase'&&deleted.has(e.record.acquisition.transactionId)?[e.record.id]:[]));
  // Parallel collection reads may briefly straddle a deletion commit. Fail closed
  // rather than displaying a partially deleted purchase or accepting stale writes.
  if(records.some(e=>e.collection==='copies'&&deletedCopies.has(e.record.id)&&!e.record.removedFromPurchase&&!e.record.removedFromImport)) throw Error('Purchase deletion snapshot is incomplete. Reload the portfolio.');
  const affectedShipments=new Set<string>(), retainedShipments=new Set<string>();
  for(const e of records) if(e.collection==='memberships') {
    if((e.record.transactionId&&deleted.has(e.record.transactionId))||deletedCopies.has(e.record.copyId)) affectedShipments.add(e.record.shipmentId);
    else retainedShipments.add(e.record.shipmentId);
  }
  return records.filter(e=>{
    if(e.collection==='transactions') return !deleted.has(e.record.id);
    if(e.collection==='lines'||e.collection==='lots') return !deleted.has(e.record.transactionId);
    if(e.collection==='memberships') return !(e.record.transactionId&&deleted.has(e.record.transactionId))&&!deletedCopies.has(e.record.copyId);
    if(e.collection==='shipments') return !affectedShipments.has(e.record.id)||retainedShipments.has(e.record.id);
    return true;
  });
}
