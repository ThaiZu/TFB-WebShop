import {prepareVouchers,readVouchers} from './webshop-vouchers-api.js';
import './webshop-vouchers.css';
import {RewardProducts} from './webshop-reward-products.jsx';
import {voucherDisplayTarget,voucherProductName,voucherProductPortions,voucherProductSummary} from './webshop-voucher-targets.js';
import {VoucherIcon} from './webshop-loyalty-icons.jsx';

export function AccountVouchers({shopId,catalogue=[],onUse,activeCode,onClear,onViewed,onBrowse,voucherBasketAction}) {
  const {t,lang}=window.useT();
  const [revision,setRevision]=React.useState(0);
  const [state,setState]=React.useState({status:'loading',items:[],nextCursor:null,busy:false});
  const loadRef=React.useRef(null);
  const viewedRef=React.useRef(onViewed);
  viewedRef.current=onViewed;
  const [tab,setTab]=React.useState('available');
  const [now,setNow]=React.useState(Date.now());
  React.useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer);},[]);
  React.useEffect(()=>{
    if(!shopId)return;
    let alive=true,busy=false;
    const controller=new AbortController();
    setState({status:'loading',items:[],nextCursor:null,busy:false});
    async function load() {
      if(!alive||busy)return;
      busy=true;setState(previous=>({...previous,busy:true,error:false}));
      try {
        let prepared;
        do { prepared=await prepareVouchers(controller.signal); } while(alive&&prepared.hasMore);
        const items=[];
        let cursor=null,clockOffset=0;
        do {
          if(!alive)return;
          const page=await readVouchers(shopId,cursor,controller.signal);
          if(cursor && page.nextCursor && Number(page.nextCursor)>=Number(cursor))throw new Error('VOUCHER_INVALID_RESPONSE');
          items.push(...page.items);
          cursor=page.nextCursor;
          clockOffset=Date.parse(page.asOf)-Date.now();
        } while(cursor);
        if(!alive)return;
        setNow(Date.now());
        setState({status:'ready',items,busy:false,error:false,clockOffset});
        viewedRef.current?.();
      } catch(error) {
        if(!alive||error.name==='AbortError')return;
        if(error.status===401||error.code==='SESSION_CHANGED')setState({status:'signedOut',items:[],nextCursor:null,busy:false});
        else setState(previous=>({...previous,status:'error',busy:false,error:true}));
      } finally {busy=false;}
    }
    const ended=()=>{alive=false;controller.abort();setState({status:'signedOut',items:[],nextCursor:null,busy:false});};
    const refresh=()=>setRevision(value=>value+1);
    window.addEventListener('ws:vouchers-changed',refresh);
    window.addEventListener('ws:session-ended',ended);
    loadRef.current=load;load();
    return()=>{alive=false;controller.abort();window.removeEventListener('ws:session-ended',ended);window.removeEventListener('ws:vouchers-changed',refresh);};
  },[shopId,revision]);
  React.useEffect(()=>{
    const starts=state.items.filter(voucher=>voucher.status==='UPCOMING'&&voucher.validFrom).map(voucher=>Date.parse(voucher.validFrom));
    if(!starts.length)return;
    const delay=Math.min(...starts)-Date.now()-(state.clockOffset||0);
    const timer=setTimeout(()=>setRevision(value=>value+1),Math.max(1000,Math.min(delay,2147483647)));
    return()=>clearTimeout(timer);
  },[state.items,state.clockOffset]);
  const currentTime=now+(state.clockOffset||0);
  const availableVouchers=state.items.filter(voucher=>voucher.status==='READY'&&voucher.canUse
    &&(!voucher.validFrom||Date.parse(voucher.validFrom)<=currentTime)
    &&(!voucher.validTo||Date.parse(voucher.validTo)>currentTime));
  const expiry=voucher=>voucher.validTo?Date.parse(voucher.validTo):Infinity;
  const available=new Set(availableVouchers);
  const used=state.items.filter(v=>v.status==='USED');
  const other=state.items.filter(v=>!available.has(v)&&v.status!=='USED');
  const upcoming=v=>v.status==='UPCOMING'&&expiry(v)>currentTime;
  const groups={available:availableVouchers,used,other};
  const visibleVouchers=groups[tab].slice().sort((a,b)=>{
    if(tab==='used')return (b.redeemedOn||'').localeCompare(a.redeemedOn||'') || b.id-a.id;
    if(upcoming(a)&&upcoming(b))return Date.parse(a.validFrom)-Date.parse(b.validFrom);
    return Number(upcoming(b))-Number(upcoming(a)) || expiry(a)-expiry(b);
  });
  const emptyKey=tab==='available'?(state.items.length?'noAvailable':'empty'):tab==='used'?'noUsed':'noOther';
  const formatDate=value=>new Intl.DateTimeFormat(lang,{dateStyle:'medium',timeStyle:'short'}).format(new Date(value));
  if(!shopId)return <p>{t('loyalty.chooseShop')}</p>;
  return <section className="ws-vouchers" aria-label={t('vouchers.title')}>
    <div className="ws-vouchers__heading"><h3>{t('vouchers.title')}</h3><button type="button" className="ws-iconbtn ws-vouchers__refresh" disabled={state.busy} title={t('loyalty.refresh')} onClick={()=>setRevision(value=>value+1)}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={state.busy?'is-spinning':''}><path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/></svg><span className="ws-vh">{t('loyalty.refresh')}</span></button></div>
    {state.status==='ready'&&<div className="ws-vouchers__filter">
      <div className="ws-vouchers__tabs" role="group" aria-label={t('vouchers.title')}>
        {Object.entries(groups).map(([key,items])=><button type="button" key={key} aria-pressed={tab===key}
          onClick={()=>setTab(key)}>{t('vouchers.tab.'+key)} <span>{items.length}</span></button>)}
      </div>
    </div>}
    {tab==='available'&&activeCode&&<div className="ws-vouchers__selection" role="status"><span>{t('vouchers.selectedInfo')}</span><button type="button" className="ws-linkbtn" onClick={onClear}>{t('vouchers.clear')}</button></div>}
    {state.status==='loading'&&<p role="status">{t('loyalty.loading')}</p>}
    {state.status==='signedOut'&&<p role="status">{t('loyalty.signIn')}</p>}
    {state.error&&<div role="alert"><p>{t('vouchers.error')}</p><button type="button" className="ws-linkbtn" disabled={state.busy} onClick={()=>loadRef.current?.()}>{t('loyalty.retry')}</button></div>}
    {state.status==='ready'&&!visibleVouchers.length&&<p>{t('vouchers.'+emptyKey)}</p>}
    <div className="ws-vouchers__list">{visibleVouchers.map(voucher=>{
      const selected=available.has(voucher)&&activeCode===voucher.code;
      const usable=available.has(voucher);
      const status=['READY','UPCOMING'].includes(voucher.status)&&expiry(voucher)<=currentTime?'EXPIRED':voucher.status;
      const withdrawn=status==='DISABLED'&&voucher.unavailableReason==='PRODUCT_WITHDRAWN';
      const statusLabel=withdrawn?'vouchers.productWithdrawn':status==='READY'?'vouchers.otherShop':`vouchers.status.${status}`;
      const products=(voucher.targets?.products||[]).map(target=>
        voucherDisplayTarget(target,catalogue.find(product=>Number(product.id)===Number(target.id))));
      for(const category of voucher.targets?.categories||[]) {
        for(const product of catalogue) {
          if(Number(product.cat_id)!==category.id || !voucherProductPortions({targets:{categories:[category]}},product).length)continue;
          if(!products.some(item=>item.id===product.id&&item.portion===category.portion))
            products.push(voucherDisplayTarget({id:product.id,name:product.name,image_url:product.img,portion:category.portion},product));
        }
      }
      const action=selected && usable ? voucherBasketAction?.(voucher) : null;
      const remaining=Math.ceil((expiry(voucher)-currentTime)/86400000);
      return <article className={`ws-vouchers__item${selected?' is-selected':''}${usable&&activeCode&&!selected?' is-locked':''}`} key={voucher.id}>
        <details><summary>
          <span className="ws-vouchers__main"><span className="ws-loyalty-ico" aria-hidden="true"><VoucherIcon/></span><strong>{voucher.name}</strong></span>
          {usable?<span>{voucher.validTo?t('vouchers.daysLeft',{count:remaining}):t('loyalty.noExpiry')}</span>:
            <span className={'ws-vouchers__badge is-'+status}>
              {status==='USED'&&<span aria-hidden="true">✓</span>}
              {upcoming(voucher)&&<svg aria-hidden="true" width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7"><circle cx="10" cy="10" r="8"/><path d="M10 5v5l3 2"/></svg>}
              {t(statusLabel)}
            </span>}
          {voucher.source&&<small className="ws-vouchers__source">{t('vouchers.source.'+voucher.source)}</small>}
          {status==='USED' ? voucher.redeemedOn&&<small>{t('vouchers.redeemedOn',{date:new Intl.DateTimeFormat(lang,{dateStyle:'long',timeZone:'UTC'}).format(new Date(voucher.redeemedOn))})}</small>
            : (usable||upcoming(voucher))&&voucher.validFrom&&<small>{t('vouchers.starts',{date:formatDate(voucher.validFrom)})}</small>}
          {products.length>0&&<ul className="ws-vouchers__products">{products.map(product=>
            <li key={product.id+':'+product.portion}>{voucherProductSummary(product)}</li>)}</ul>}
          <span className="ws-vouchers__toggle"><span>{t('vouchers.expand')}</span><span>{t('vouchers.collapse')}</span></span>
        </summary>
        <div className="ws-vouchers__details">
          <div className="ws-vouchers__meta"><span>{t('vouchers.code')}</span><code>{voucher.code}</code></div>
          {voucher.validFrom&&<small>{t('vouchers.starts',{date:formatDate(voucher.validFrom)})}</small>}
          <small>{voucher.validTo?t('vouchers.expires',{date:formatDate(voucher.validTo)}):t('loyalty.noExpiry')}</small>
          <RewardProducts products={products.map(product=>({...product,name:voucherProductName(product)}))} t={t}
            onProduct={usable && onBrowse ? product => onBrowse({kind:'product',id:product.id},voucher) : undefined}/>
          {action?.error ? <small role="status">{t(action.error)}</small>
            : action ? <button type="button" className="ws-cta" disabled={action.complete} onClick={action.add}>
                {t(action.complete?'vouchers.inBasket':'vouchers.addProducts')}
              </button>
            : usable?<button type="button" className="ws-cta" disabled={!!activeCode} onClick={()=>onUse(voucher.code,voucher.name,voucher.targets)}>{t(selected?'vouchers.selected':'vouchers.use')}</button>:null}
        </div></details>
      </article>;
    })}</div>
  </section>;
}
