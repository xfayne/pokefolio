import { validatePurchaseDeletion, activePortfolioRecords } from '@/domain/purchase-deletion';
import { planDeletionOrganization } from './purchase-deletion-organization';
import { validateReceiptCommit } from '@/domain/receipt';
import {
  collection,
  doc,
  getDocs,
  runTransaction,
  serverTimestamp,
  type Firestore,
} from 'firebase/firestore';
import {
  prepareCommit,
  portfolioRecordSchema,
  type PortfolioCommit,
  type PortfolioRecord,
} from '@/domain/persistence';
import { validateSaleCommit } from '@/domain/sale';
import { validateImportedPurchaseEdit } from '@/domain/imported-purchase-edit';
import { planPurchase } from '@/domain/purchase';
import { idSchema } from '@/domain/schema';
import { decodeWishlist } from '@/features/wishlist/storage';
import { decodeBinder } from '@/features/binder/storage';
import { binderSchema } from '@/features/binder/model';
import { wishlistSchema } from '@/features/wishlist/model';
import { isNewPurchase } from './purchase-wishlist-fulfillment';

export function portfolioPath(owner: string, entry: PortfolioRecord) {
  idSchema.parse(owner);
  const r = entry.record;
  if (entry.collection === 'lines')
    return `users/${owner}/transactions/${entry.record.transactionId}/lines/${r.id}`;
  if (entry.collection === 'memberships')
    return `users/${owner}/shipments/${entry.record.shipmentId}/memberships/${r.id}`;
  return `users/${owner}/${entry.collection}/${r.id}`;
}
const same = (a: unknown, b: unknown): boolean =>
  JSON.stringify(sort(a)) === JSON.stringify(sort(b));
function sort(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sort);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, sort(v)]),
    );
  return value;
}
export async function commitPortfolio(
  db: Firestore,
  owner: string,
  raw: PortfolioCommit,
) {
  const command = prepareCommit(owner, raw, 450);
  // Firestore rules permit at most 20 distinct audit getAfter lookups per
  // transaction. One grouped revision can safely audit many writes atomically.
  const auditFor = (update: PortfolioCommit['updates'][number]) => command.creates.find(entry => {
    if (entry.collection !== 'revisions') return false;
    const detail = entry.record.recordId === update.before.record.id
      ? {before:entry.record.before,after:entry.record.after}
      : entry.record.additional?.[update.before.record.id];
    return !!detail && same(detail.before,update.before.record) && same(detail.after,update.after.record);
  });
  const auditIds = new Set(command.updates.map(update=>auditFor(update)?.record.id));
  if (auditIds.has(undefined) || auditIds.size > 20)
    throw Error('This edit exceeds the atomic audit limit');
  const receiptCommand = validateReceiptCommit(command);
  const saleCommand = receiptCommand ? false : validateSaleCommit(owner, command);
  const deleting = validatePurchaseDeletion(command);
  if (!deleting && command.updates.some(u=>u.before.collection==='transactions'&&u.before.record.kind==='purchase'&&u.before.record.deletedAt)) throw Error('Deleted purchases cannot be edited');
  if (command.creates.some(e=>e.collection==='transactions'&&e.record.kind==='purchase'&&e.record.deletedAt)) throw Error('Cannot create a deleted purchase');
  const importedEdit = !deleting && validateImportedPurchaseEdit(command);
  // New financial records must describe complete purchases, not orphan copies.
  const writes = [...command.creates, ...command.updates.map(u => u.after)];
  const purchases = writes.filter(
    (e) => e.collection === 'transactions' && e.record.kind === 'purchase',
  );
  for (const entry of purchases) {
    if (
      entry.collection !== 'transactions' ||
      entry.record.kind !== 'purchase' ||
      'origin' in entry.record
    ) {
      if ((importedEdit || deleting) && entry.collection === 'transactions' && 'origin' in entry.record) continue;
      throw Error('Only ordinary purchases can be created here');
    }
    const purchase = entry.record;
    if (deleting) continue;
    if (purchase.deletedAt) throw Error('Deleted purchases cannot be edited or created');
    const lines = writes.flatMap((e) =>
      e.collection === 'lines' && e.record.transactionId === purchase.id
        ? [e.record]
        : [],
    );
    const copies = writes.flatMap((e) =>
      e.collection === 'copies' &&
      !e.record.removedFromImport && !e.record.removedFromPurchase &&
      e.record.acquisition.kind === 'purchase' &&
      e.record.acquisition.transactionId === purchase.id
        ? [e.record]
        : [],
    );
    const previousPurchase = command.updates.find(u => u.before.collection === 'transactions' && u.before.record.id === purchase.id);
    const priorCopies = command.updates.flatMap(u => u.before.collection === 'copies' && !u.before.record.removedFromPurchase && !u.before.record.removedFromImport && u.before.record.acquisition.kind === 'purchase' && u.before.record.acquisition.transactionId === purchase.id ? [u.before.record] : []);
    const fullyReceived = !!previousPurchase && priorCopies.length > 0 && priorCopies.every(c => c.possession === 'received');
    const plan = planPurchase(
      owner,
      {...purchase, revision:1},
      lines.map(l => ({...l,revision:1})),
      copies.map((c) => {
        if (c.acquisition.kind !== 'purchase') throw Error('Invalid purchase acquisition');
        const original = priorCopies.find(p => p.id === c.id);
        if (original ? original.disposition !== 'held' || original.possession === 'unknown' || c.possession !== original.possession : c.possession !== (fullyReceived ? 'received' : 'pending'))
          throw Error('Invalid purchase copy possession');
        return {
          id: c.id,
          lineId: c.acquisition.lineId,
          unitOrdinal: c.acquisition.unitOrdinal,
          condition: c.condition,
          possession: c.possession,
          notes: c.notes,
        };
      }),
      null,
    );
    // Existing physical copies retain their original acquisition date even if the transaction date is corrected.
    const expectedCopies = plan.copies.map(copy => {
      const original = command.updates.find(update => update.before.collection === 'copies' && update.before.record.id === copy.id);
      return original?.before.collection === 'copies' ? { ...copy, acquiredOn: original.before.record.acquiredOn } : copy;
    });
    if (!same(expectedCopies.sort((a,b)=>a.id.localeCompare(b.id)), copies.map(c => ({...c,revision:1,createdAt:purchase.createdAt,updatedAt:purchase.updatedAt})).sort((a,b)=>a.id.localeCompare(b.id))))
      throw Error('Purchase copy costs or references do not reconcile');
  }
  if (
    command.creates.some(
      (e) =>
        e.collection === 'copies' &&
        (e.record.acquisition.kind !== 'purchase' ||
          !purchases.some(
            (p) =>
              p.record.id ===
              (e.record.acquisition.kind === 'purchase'
                ? e.record.acquisition.transactionId
                : ''),
          )),
    )
  )
    throw Error('Orphan purchase copy');
  for (const update of command.updates) {
    if (
      update.before.collection === 'copies' &&
      update.after.collection === 'copies' &&
      (!same(
        update.before.record.acquisition,
        update.after.record.acquisition,
      ) ||
        (!saleCommand && update.before.record.disposition !== update.after.record.disposition))
    )
      throw Error('Copy acquisition and disposition cannot be edited here');
  }
  const fingerprint = JSON.stringify(sort(command));
  if (new TextEncoder().encode(fingerprint).length > 700_000)
    throw Error('Purchase is too large to save atomically');
  const receipt = doc(db, `users/${owner}/receipts/${command.idempotencyKey}`);
  return runTransaction(db, async (tx) => {
    const previous = await tx.get(receipt);
    if (previous.exists()) {
      if (previous.data().fingerprint !== fingerprint)
        throw Error('Conflicting save');
      return;
    }
    const entries = [
      ...command.creates,
      ...command.updates.map((u) => u.after),
    ];
    const snapshots = await Promise.all(
      entries.map((e) => tx.get(doc(db, portfolioPath(owner, e)))),
    );
    // Read the current account preference and current layouts in this same transaction.
    // The receipt check above prevents replay from fulfilling newly added wishes.
    let organizationWrites: (() => void) | undefined;
    if (deleting) {
      const pref = await tx.get(doc(db, `users/${owner}/preferences/purchases`));
      const restore = pref.data()?.returnCardsOnDeletion;
      if (restore !== undefined && typeof restore !== 'boolean') throw Error('Invalid purchase preference');
      const wishlistRef = doc(db, `users/${owner}/wishlists/main`);
      const binderRef = doc(db, `users/${owner}/binders/main`);
      const [wishSnapshot, binderSnapshot] = await Promise.all([tx.get(wishlistRef), tx.get(binderRef)]);
      const wishlist = wishSnapshot.exists() ? decodeWishlist(wishSnapshot.data(),owner) : null;
      const binder = binderSnapshot.exists() ? decodeBinder(binderSnapshot.data(),owner) : null;
      const {nextWishlist,nextBinder} = planDeletionOrganization(owner,command,wishlist,binder,restore !== false);
      if (entries.length + 1 + Number(!!nextWishlist) + Number(!!nextBinder) > 450)
        throw Error('Purchase exceeds verified atomic capacity');
      organizationWrites = () => {
        if (nextWishlist) tx.set(wishlistRef,{schemaVersion:1,ownerUid:owner,revision:nextWishlist.revision,ids:nextWishlist.cardIds.join(';'),updatedAt:serverTimestamp()});
        if (nextBinder) tx.set(binderRef,{...nextBinder,pockets:JSON.stringify(nextBinder.pockets),updatedAt:serverTimestamp()});
      };
    } else if (isNewPurchase(command)) {
      const pref = await tx.get(doc(db, `users/${owner}/preferences/purchases`));
      if (pref.exists() && typeof pref.data().autoFulfillWishlist !== 'boolean')
        throw Error('Invalid purchase preference');
      if (pref.data()?.autoFulfillWishlist === true) {
        const wishlistRef = doc(db, `users/${owner}/wishlists/main`);
        const binderRef = doc(db, `users/${owner}/binders/main`);
        const [wishSnapshot, binderSnapshot] = await Promise.all([tx.get(wishlistRef), tx.get(binderRef)]);
        const wishlist = wishSnapshot.exists() ? decodeWishlist(wishSnapshot.data(), owner) : null;
        const binder = binderSnapshot.exists() ? decodeBinder(binderSnapshot.data(), owner) : null;
        const firstCopies = new Map<string, string>();
        for (const entry of command.creates) {
          if (entry.collection !== 'copies' || entry.record.catalog.kind !== 'identified') continue;
          const {cardId} = entry.record.catalog;
          if (!firstCopies.has(cardId)) firstCopies.set(cardId, entry.record.id);
        }
        const remaining = wishlist?.cardIds.filter(cardId => !firstCopies.has(cardId));
        const pockets = binder?.pockets.map(pocket => {
          const copyId = pocket.kind === 'wish' ? firstCopies.get(pocket.cardId) : undefined;
          return copyId ? {kind:'copy' as const, copyId} : pocket;
        });
        const nextWishlist = wishlist && remaining && remaining.length !== wishlist.cardIds.length
          ? wishlistSchema.parse({...wishlist, cardIds: remaining, revision: wishlist.revision + 1}) : null;
        const nextBinder = binder && pockets && !same(binder.pockets,pockets)
          ? binderSchema.parse({...binder, pockets, revision:binder.revision + 1}) : null;
        if (entries.length + 1 + Number(!!nextWishlist) + Number(!!nextBinder) > 450)
          throw Error('Purchase exceeds verified atomic capacity');
        organizationWrites = () => {
          if (nextWishlist) tx.set(wishlistRef, {schemaVersion:1, ownerUid:owner, revision:nextWishlist.revision, ids:nextWishlist.cardIds.join(';'), updatedAt:serverTimestamp()});
          if (nextBinder) tx.set(binderRef, {...nextBinder, pockets:JSON.stringify(nextBinder.pockets), updatedAt:serverTimestamp()});
        };
      }
    }
    // All reads precede writes, including optimistic concurrency checks.
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i]!,
        snapshot = snapshots[i]!;
      const update = command.updates.find(
        (u) => portfolioPath(owner, u.after) === snapshot.ref.path,
      );
      if (
        update
          ? !snapshot.exists() ||
            !same(snapshot.data().record, update.before.record)
          : snapshot.exists()
      )
        throw Error('Record changed. Reload before saving.');
      const audit = update ? auditFor(update) : null;
      tx.set(snapshot.ref, {
        record: entry.record,
        auditId: audit?.record.id ?? null,
        committedAt: serverTimestamp(),
      });
    }
    organizationWrites?.();
    tx.set(receipt, { fingerprint, committedAt: serverTimestamp() });
  });
}
export async function readPortfolio(
  db: Firestore,
  owner: string,
): Promise<PortfolioRecord[]> {
  idSchema.parse(owner);
  const roots = ['transactions', 'copies', 'lots', 'shipments'] as const;
  const records = (
    await Promise.all(
      roots.map(async (name) =>
        (await getDocs(collection(db, `users/${owner}/${name}`))).docs.map(
          (d) =>
            portfolioRecordSchema.parse({
              collection: name,
              record: d.data().record,
            }),
        ),
      ),
    )
  ).flat();
  const nested = await Promise.all(
    records.flatMap((e) =>
      e.collection === 'transactions' || e.collection === 'shipments'
        ? [
            (async () => {
              const name =
                e.collection === 'transactions' ? 'lines' : 'memberships';
              return (
                await getDocs(
                  collection(db, `${portfolioPath(owner, e)}/${name}`),
                )
              ).docs.map((d) =>
                portfolioRecordSchema.parse({
                  collection: name,
                  record: d.data().record,
                }),
              );
            })(),
          ]
        : [],
    ),
  );
  const all = [...records, ...nested.flat()];
  if (all.some((e) => e.record.ownerUid !== owner))
    throw Error('Foreign portfolio record');
  return activePortfolioRecords(all);
}
