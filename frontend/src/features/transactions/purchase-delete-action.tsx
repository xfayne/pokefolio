import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { LuTrash2 } from 'react-icons/lu';
import { usePortfolio } from '@/hooks/use-portfolio';
import { canDeletePurchase, purchaseDeletionCommit } from '@/domain/purchase-deletion';
import type { PortfolioCommit } from '@/domain/persistence';
import { Button } from '@/components/ui/button';

export function PurchaseDeleteAction({id,disabled=false}:{id:string;disabled?:boolean}) {
  const account=usePortfolio();
  const {t}=useTranslation();
  const navigate=useNavigate();
  const [open,setOpen]=useState(false);
  const [busy,setBusy]=useState(false);
  const [failed,setFailed]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null);
  const prepared=useRef<PortfolioCommit|null>(null);
  const lock=useRef(false);
  const eligible=!!account.owner&&canDeletePurchase(account.records,id);
  useEffect(()=>{
    if(!open) return;
    const element=dialog.current!;
    const opener=document.activeElement as HTMLElement|null;
    element.showModal();
    return ()=>{element.close();opener?.focus({preventScroll:true});};
  },[open]);
  async function remove(){
    if(lock.current||!prepared.current) return;
    lock.current=true;setBusy(true);setFailed(false);
    try {
      await account.save(prepared.current);
      setOpen(false);
      await navigate('/transactions/history',{replace:true});
    } catch {setFailed(true);}
    finally {lock.current=false;setBusy(false);}
  }
  return <><button type="button" aria-label={t('purchaseDetails.delete')} title={t(eligible?'purchaseDetails.delete':'purchaseDetails.deleteBlocked')} disabled={disabled||!eligible} className="flex size-11 items-center justify-center rounded-xl text-white focus-visible:outline-white disabled:opacity-40" onClick={()=>{
    try {prepared.current=purchaseDeletionCommit(account.owner!,id,account.records,new Date().toISOString());setFailed(false);}
    catch {prepared.current=null;setFailed(true);}
    setOpen(true);
  }}><LuTrash2 aria-hidden className="size-6"/></button>
  {open&&<dialog ref={dialog} aria-modal="true" aria-labelledby="purchase-delete-title" className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border surface-panel p-4 shadow-xl backdrop:bg-black/50" onCancel={e=>{e.preventDefault();if(!lock.current)setOpen(false);}}>
    <div className="space-y-4"><h2 id="purchase-delete-title" className="text-lg font-bold">{t('purchaseDetails.deleteTitle')}</h2>
      <p className="text-sm text-slate-600">{t('purchaseDetails.deleteDetail')}</p>
      {failed&&<p role="alert" className="text-sm text-red-700">{t('purchaseDetails.deleteFailed')}</p>}
      <div className="flex justify-end gap-2"><Button type="button" variant="outline" disabled={busy} onClick={()=>setOpen(false)}>{t('purchaseDetails.deleteCancel')}</Button>
        <Button type="button" disabled={busy||!prepared.current} className="bg-red-600 text-white" onClick={()=>void remove()}>{t(busy?'newPurchase.saving':'purchaseDetails.delete')}</Button></div>
    </div>
  </dialog>}</>;
}
