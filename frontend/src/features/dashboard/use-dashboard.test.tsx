import {act,renderHook,waitFor} from '@testing-library/react';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {MemoryRouter} from 'react-router';
import {expect,it,vi} from 'vitest';
import {copy} from '@/domain/fixtures.test-support';
import type {PortfolioRecord} from '@/domain/persistence';
import type {CopyQuote} from '@/domain/inventory';
import type {ReactNode} from 'react';
import {useDashboard} from './use-dashboard';

const state=vi.hoisted(()=>({error:null as Error|null,records:[] as PortfolioRecord[],quotes:[] as CopyQuote[]}));
vi.mock('@/hooks/use-portfolio',()=>({usePortfolio:()=>({owner:'owner',records:state.records,loading:false,error:state.error})}));
vi.mock('@/features/catalog/market-prices',()=>({resolveMarketProduct:async()=>null}));
vi.mock('@/features/transactions/demo-data',()=>({useDemoTransactionData:()=>({history:{ownerUid:'sample',transactions:[],copies:[],saleLines:[]}})}));
vi.mock('@/features/transactions/demo-context',()=>({useDemoPortfolio:()=>({saleCommands:[]})}));
vi.mock('@/services/portfolio-audit',()=>({usePortfolioAudit:()=>({isPending:false,isError:false,data:{audits:[],truncated:false}})}));
vi.mock('@/services/display-currency',()=>({useDisplayCurrency:()=>({currency:'USD'})}));
vi.mock('@/services/market-history',()=>({useMarketHistory:()=>({results:[],loading:false,failed:false,retry:async()=>[]}),selectMarketVariant:()=>null}));
vi.mock('@/features/inventory/use-inventory-prices',()=>({useInventoryPrices:()=>({quotes:state.quotes,loading:false,failed:false,retry:async()=>[]})}));
vi.mock('@/services/historical-fx',()=>({useHistoricalFx:()=>({rows:[],loading:false,failed:false,retry:async()=>[]})}));

it('keeps an unreadable portfolio unavailable and retries the private owner records',async()=>{
 const client=new QueryClient(),invalidate=vi.spyOn(client,'invalidateQueries').mockResolvedValue(undefined);
 state.error=new Error('Portfolio read failed');
 const wrapper=({children}:{children:ReactNode})=><QueryClientProvider client={client}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>;
 const {result,rerender,unmount}=renderHook(()=>useDashboard('2026-11'),{wrapper});
 expect(result.current.error).toBe(state.error);
 expect(result.current.result).toBeNull();
 await act(()=>result.current.retry());
 expect(invalidate).toHaveBeenCalledWith({queryKey:['portfolio','owner']});
 state.error=null;
 rerender();
 expect(result.current.result?.value).toMatchObject({minor:0,total:0});
 unmount();client.clear();
});

it('uses exact Collection quotes when history is unavailable, without inventing past prices',async()=>{
 state.records=[{collection:'copies',record:{...copy,possession:'received',disposition:'held',dispositionRecordId:null}}];
 state.quotes=[{catalog:copy.catalog,condition:copy.condition.status==='known'?copy.condition.value:'LP',money:{currency:'USD',minor:4321},observedAt:new Date().toISOString(),source:'Collection source'}];
 const client=new QueryClient();
 const wrapper=({children}:{children:ReactNode})=><QueryClientProvider client={client}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>;
 const {result,rerender,unmount}=renderHook(()=>useDashboard('2026-12'),{wrapper});
 await waitFor(()=>expect(result.current.result?.value.minor).toBe(4321));
 expect(result.current.result?.top).toHaveLength(1);
 expect(result.current.result?.points.every(p=>p.value.minor===null||p.value.total===0)).toBe(true);
 state.quotes=[{...state.quotes[0]!,condition:'HP'}];
 rerender();
 expect(result.current.result?.value.minor).toBeNull();
 unmount();client.clear();state.records=[];state.quotes=[];
});
