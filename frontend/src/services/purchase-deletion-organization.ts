import type { PortfolioCommit } from '@/domain/persistence';
import { binderSchema, type Binder } from '@/features/binder/model';
import { emptyWishlist, wishlistCardId, wishlistSchema, type Wishlist } from '@/features/wishlist/model';

export function planDeletionOrganization(owner:string,command:PortfolioCommit,wishlist:Wishlist|null,binder:Binder|null,restore:boolean) {
  const copies=new Map(command.updates.flatMap(u=>u.before.collection==='copies'?
    [[u.before.record.id,u.before.record.catalog.kind==='identified'&&wishlistCardId.safeParse(u.before.record.catalog.cardId).success?u.before.record.catalog.cardId:null] as const]:[]));
  const current=wishlist??emptyWishlist(owner);
  const ids=restore?[...new Set([...current.cardIds,...[...copies.values()].filter((id):id is string=>id!==null)])]:current.cardIds;
  const nextWishlist=ids.length!==current.cardIds.length?wishlistSchema.parse({...current,cardIds:ids,revision:current.revision+1}):null;
  const placed=new Set(binder?.pockets.flatMap(p=>p.kind==='wish'?[p.cardId]:[])??[]);
  let changed=false;
  const pockets=binder?.pockets.map(p=>{
    if(p.kind!=='copy'||!copies.has(p.copyId)) return p;
    changed=true;
    const cardId=copies.get(p.copyId);
    if(restore&&cardId&&!placed.has(cardId)){placed.add(cardId);return {kind:'wish' as const,cardId};}
    return {kind:'empty' as const,token:crypto.randomUUID()};
  });
  const nextBinder=changed&&binder?binderSchema.parse({...binder,pockets,revision:binder.revision+1}):null;
  return {nextWishlist,nextBinder};
}
