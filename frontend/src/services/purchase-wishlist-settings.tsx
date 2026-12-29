import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { doc, getDocFromServer, runTransaction, serverTimestamp } from 'firebase/firestore';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/hooks/use-auth';
import { getFirebaseServices } from './firebase';

type Preferences = {autoFulfillWishlist:boolean;returnCardsOnDeletion:boolean};
function decode(data:Record<string,unknown>|undefined):Preferences {
  if (data && (typeof data.autoFulfillWishlist !== 'boolean' ||
      (data.returnCardsOnDeletion !== undefined && typeof data.returnCardsOnDeletion !== 'boolean')))
    throw Error('Invalid purchase preference');
  return {autoFulfillWishlist:data?.autoFulfillWishlist===true,returnCardsOnDeletion:data?.returnCardsOnDeletion!==false};
}
export function PurchaseWishlistSettings() {
  const { i18n } = useTranslation();
  const he = i18n.language === 'he';
  const owner = useAuth().user?.uid;
  const client = useQueryClient();
  const key = ['purchase-wishlist-preference', owner];
  const [saving,setSaving] = useState(false);
  const [failed,setFailed] = useState(false);
  const query = useQuery({
    queryKey:key, enabled:!!owner,
    queryFn:async()=>{
      const snapshot=await getDocFromServer(doc(getFirebaseServices()!.db,`users/${owner}/preferences/purchases`));
      return decode(snapshot.exists()?snapshot.data():undefined);
    },
    retry:1,
  });
  async function save(field:keyof Preferences,value:boolean) {
    const firebase=getFirebaseServices();
    if(!owner || firebase?.auth.currentUser?.uid!==owner) return;
    setSaving(true); setFailed(false);
    try {
      const ref=doc(firebase.db,`users/${owner}/preferences/purchases`);
      const next=await runTransaction(firebase.db,async tx=>{
        const snap=await tx.get(ref);
        const next={...decode(snap.exists()?snap.data():undefined),[field]:value};
        tx.set(ref,{...next,updatedAt:serverTimestamp()});
        return next;
      });
      client.setQueryData(key,next);
    } catch {setFailed(true);}
    finally {setSaving(false);}
  }
  if(!owner) return null;
  const toggles: {field:keyof Preferences;title:string;description:string}[]=[
    {field:'autoFulfillWishlist',title:he?'מימוש אוטומטי של רשימת המשאלות':'Auto-fulfill Wishlist',description:he?'הסרת קלפים שנרכשו מרשימת המשאלות ומילוי הכיסים השמורים בבינדר.':'Remove purchased cards from your Wishlist and fill their reserved Binder pockets.'},
    {field:'returnCardsOnDeletion',title:he?'החזרת קלפים לרשימת המשאלות בעת מחיקה':'Return cards to Wishlist on deletion',description:he?'החזרת קלפי רכישה שנמחקה לרשימת המשאלות.':'Automatically restore cards from deleted purchases.'},
  ];
  return <section className="space-y-1">
    <p className="text-xs font-medium text-slate-600">{he?'עסקאות':'Transactions'}</p>
    {toggles.map(({field,title,description})=>{
      const checked=query.data?.[field]??(field==='returnCardsOnDeletion');
      return <label key={field} className="flex items-center justify-between gap-3 rounded-xl border surface-panel p-3">
        <span className="min-w-0"><span className="block text-sm font-bold">{title}</span><span className="block text-xs text-slate-600">{description}</span></span>
        <input type="checkbox" role="switch" aria-label={title} className="peer sr-only" checked={checked} disabled={saving||query.isPending||query.isError} onChange={e=>void save(field,e.target.checked)} />
        <span aria-hidden className="relative h-6 w-11 shrink-0 rounded-full bg-slate-400 transition-colors peer-checked:bg-blue-600 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-disabled:opacity-50"><span className={`absolute top-1 size-4 rounded-full bg-white transition-all ${checked?'end-1':'start-1'}`}/></span>
      </label>;
    })}
    {(failed||query.isError)&&<p role="alert" className="text-xs text-red-700">{he?'לא ניתן לטעון או לשמור את ההגדרה.':'Could not load or save this setting.'}</p>}
  </section>;
}
