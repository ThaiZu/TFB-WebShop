import {prepareVouchers,readVouchers} from './webshop-vouchers-api.js';
import './webshop-vouchers.css';
import {RewardProducts} from './webshop-reward-products.jsx';
import {voucherProductName,voucherProductPortions,voucherProductSummary} from './webshop-voucher-targets.js';
import {VoucherIcon} from './webshop-loyalty-icons.jsx';

export function AccountVouchers({shopId,catalogue=[],onUse,activeCode,onClear,onViewed,onBrowse}) {
  const {t,lang}=window.useT();
  const [revision,setRevision]=React.useState(0);
  const [state,setState]=React.useState({status:'loading',items:[],nextCursor:null,busy:false});
  const loadRef=React.useRef(null);
  const viewedRef=React.useRef(onViewed);
  viewedRef.current=onViewed;
  const [showAll,setShowAll]=React.useState(true);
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
    window.addEventListener('ws:session-ended',ended);
    loadRef.current=load;load();
    return()=>{alive=false;controller.abort();window.removeEventListener('ws:session-ended',ended);};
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
  const archived=voucher=>expiry(voucher)<=currentTime||['USED','EXPIRED','REVOKED','DISABLED'].includes(voucher.status);
  const visibleVouchers=[...(showAll?state.items:availableVouchers)].sort((a,b)=>
    Number(archived(a))-Number(archived(b)) || expiry(a)-expiry(b));
  const hiddenCount=state.items.length-availableVouchers.length;
  const formatDate=value=>new Intl.DateTimeFormat(lang,{dateStyle:'medium',timeStyle:'short'}).format(new Date(value));
  if(!shopId)return <p>{t('loyalty.chooseShop')}</p>;
  return <section className="ws-vouchers" aria-label={t('vouchers.title')}>
    <div className="ws-vouchers__heading"><h3>{t('vouchers.title')}</h3><button type="button" className="ws-iconbtn ws-vouchers__refresh" disabled={state.busy} title={t('loyalty.refresh')} onClick={()=>setRevision(value=>value+1)}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={state.busy?'is-spinning':''}><path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/></svg><span className="ws-vh">{t('loyalty.refresh')}</span></button></div>
    {state.status==='ready'&&(hiddenCount>0||showAll)&&<div className="ws-vouchers__filter"><span>{!showAll&&t('vouchers.hidden',{count:hiddenCount})}</span><button type="button" className="ws-linkbtn" aria-pressed={showAll} onClick={()=>setShowAll(value=>!value)}>{t(showAll?'vouchers.onlyAvailable':'vouchers.showAll')}</button></div>}
    {activeCode&&<div className="ws-vouchers__selection" role="status"><span>{t('vouchers.selectedInfo')}</span><button type="button" className="ws-linkbtn" onClick={onClear}>{t('vouchers.clear')}</button></div>}
    {state.status==='loading'&&<p role="status">{t('loyalty.loading')}</p>}
    {state.status==='signedOut'&&<p role="status">{t('loyalty.signIn')}</p>}
    {state.error&&<div role="alert"><p>{t('vouchers.error')}</p><button type="button" className="ws-linkbtn" disabled={state.busy} onClick={()=>loadRef.current?.()}>{t('loyalty.retry')}</button></div>}
    {state.status==='ready'&&!visibleVouchers.length&&<p>{t(hiddenCount?'vouchers.noAvailable':'vouchers.empty')}</p>}
    <div className="ws-vouchers__list">{visibleVouchers.map(voucher=>{
      const selected=activeCode===voucher.code;
      const usable=availableVouchers.includes(voucher);
      const status=['READY','UPCOMING'].includes(voucher.status)&&expiry(voucher)<=currentTime?'EXPIRED':voucher.status;
      const withdrawn=status==='DISABLED'&&voucher.unavailableReason==='PRODUCT_WITHDRAWN';
      const statusLabel=withdrawn?'vouchers.productWithdrawn':status==='READY'?'vouchers.otherShop':`vouchers.status.${status}`;
      const browseTargets=[...(voucher.targets?.products||[]).map(target=>({...target,kind:'product'})),
        ...(voucher.targets?.categories||[]).map(target=>({...target,kind:'category'}))]
        .filter((target,index,items)=>items.findIndex(item=>item.kind===target.kind&&item.id===target.id)===index);
      const products=[...(voucher.targets?.products||[])];
      for(const category of voucher.targets?.categories||[]) {
        for(const product of catalogue) {
          if(Number(product.cat_id)!==category.id || !voucherProductPortions({targets:{categories:[category]}},product).length)continue;
          if(!products.some(item=>item.id===product.id&&item.portion===category.portion))
            products.push({id:product.id,name:product.name,image_url:product.img,portion:category.portion});
        }
      }
      const remaining=Math.ceil((expiry(voucher)-currentTime)/86400000);
      return <article className={`ws-vouchers__item${selected?' is-selected':''}${activeCode&&!selected?' is-locked':''}`} key={voucher.id}>
        <details><summary>
          <span className="ws-vouchers__main"><span className="ws-loyalty-ico" aria-hidden="true"><VoucherIcon/></span><strong>{voucher.name}</strong></span>
          <span>{remaining<=0?t('vouchers.status.EXPIRED'):voucher.validTo?t('vouchers.daysLeft',{count:remaining}):t('loyalty.noExpiry')}</span>
          {voucher.validFrom&&<small>{t('vouchers.starts',{date:formatDate(voucher.validFrom)})}</small>}
          {products.length>0&&<ul className="ws-vouchers__products">{products.map(product=>
            <li key={product.id+':'+product.portion}>{voucherProductSummary(product)}</li>)}</ul>}
          <span className="ws-vouchers__toggle"><span>{t('vouchers.expand')}</span><span>{t('vouchers.collapse')}</span></span>
        </summary>
        <div className="ws-vouchers__details">
          <div className="ws-vouchers__meta"><span>{t('vouchers.code')}</span><code>{voucher.code}</code></div>
          {voucher.validFrom&&<small>{t('vouchers.starts',{date:formatDate(voucher.validFrom)})}</small>}
          <small>{voucher.validTo?t('vouchers.expires',{date:formatDate(voucher.validTo)}):t('loyalty.noExpiry')}</small>
          <RewardProducts products={products.map(product=>({...product,name:voucherProductName(product)}))} t={t}/>
          {usable?<button type="button" className="ws-cta" disabled={!!activeCode} onClick={()=>onUse(voucher.code,voucher.name,voucher.targets)}>{t(selected?'vouchers.selected':'vouchers.use')}</button>:<small>{t(statusLabel)}</small>}
        {!withdrawn&&onBrowse&&browseTargets.length>0&&<div className="ws-vouchers__browse">{browseTargets.map(target=><button type="button" className="ws-linkbtn" key={`${target.kind}:${target.id}`} onClick={()=>onBrowse(target,voucher)}>{browseTargets.length===1?t(target.kind==='product'?'vouchers.seeProduct':'vouchers.seeProducts'):target.name}</button>)}</div>}
        </div></details>
      </article>;
    })}</div>
  </section>;
}
