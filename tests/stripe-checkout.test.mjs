import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../webshop-orders-api.jsx', import.meta.url),'utf8');
function setup(result,token='guest-token',signedIn=false,denied=false) {
 const calls=[];
 const window={location:{pathname:'/',origin:'https://shop.test'},WSI18n:{getLang:()=> 'pl'},WSAuth:{authHeaders:()=>signedIn?{Authorization:'Bearer user-token'}:{}}};
 const fetch=async(url,options)=>{calls.push({url,options});return {ok:!denied,status:denied?403:200,json:async()=>result};};
 window.WSAuth.authenticatedFetch=fetch;
 window.WSAuth.authenticatedJson=async(url,options)=>{
   const response=await fetch(url,{...options,headers:window.WSAuth.authHeaders()});
   return {response,data:await response.json()};
 };
 vm.runInNewContext(source,{window,URL,console,sessionStorage:{getItem:()=>token},fetch});
 window.WSOrders.endpoint='https://api.test/webshop/orders';
 return {api:window.WSOrders,calls};
}
test('checkout uses saved order reference, owner credentials and safe return URL',async()=>{
 const {api,calls}=setup({url:'https://checkout.stripe.com/c/pay/test',status:'open'});
 const result=await api.pay('WEB-2-20260914-ABCDEF');
 assert.equal(result.checkoutUrl,'https://checkout.stripe.com/c/pay/test');
 assert.equal(calls[0].url,'https://api.test/webshop/orders/WEB-2-20260914-ABCDEF/stripe-checkout');
 assert.equal(calls[0].options.headers['X-Webshop-Order-Token'],'guest-token');
 assert.equal(calls[0].options.headers.Authorization,undefined);
 assert.equal(calls[0].options.credentials,'omit');
 assert.deepEqual(JSON.parse(calls[0].options.body),{return_url:'https://shop.test/',locale:'pl',ui_mode:'embedded'});
});
test('on-page checkout (form, or embedded from an older API) returns only validated Stripe initialization data, without redirect',async()=>{
 for(const uiMode of ['form','embedded']){
  const session={status:'open',uiMode,clientSecret:'cs_test_fixture_secret_fixture',stripeAccount:'acct_fixture',publishableKey:'pk_test_fixture'};
  const {api}=setup(session);assert.equal((await api.pay('WEB-2-20260914-ABCDEF')).checkoutUrl,undefined);
  for(const change of [{publishableKey:'sk_test_secret'},{stripeAccount:'invalid'},{clientSecret:'pi_other_secret_fixture'}]){
   const {api}=setup({...session,...change});await assert.rejects(api.pay('WEB-2-20260914-ABCDEF'));
  }
 }
});
test('checkout never redirects to untrusted, non-HTTPS or credential-bearing URLs',async()=>{
 for(const url of ['https://evil.test','http://checkout.stripe.com','https://checkout.stripe.com.evil.test','https://evil@checkout.stripe.com/','https://checkout.stripe.com:8443']){
  const {api}=setup({url,status:'open'}); await assert.rejects(api.pay('WEB-2-20260914-ABCDEF'));
 }
});
test('already paid response needs no redirect',async()=>{
 const {api}=setup({status:'paid'}); assert.equal((await api.pay('WEB-2-20260914-ABCDEF')).status,'paid');
});

test('pending webhook response returns local status view and never retries account/order creation',async()=>{
 const {api,calls}=setup({status:'pending'}); const result=await api.pay('WEB-2-20260914-ABCDEF');
 assert.equal(result.pendingUrl,'https://shop.test/?stripe=return&orderRef=WEB-2-20260914-ABCDEF'); assert.equal(calls.length,1); assert.equal(result.checkoutUrl,undefined);
});

test('status reconciliation sends owner credentials and never starts checkout',async()=>{
 const {api,calls}=setup({status:'paid',orderRef:'WEB-2-20260914-ABCDEF',amountMinor:1000,currency:'eur'});
 assert.equal((await api.paymentStatus('WEB-2-20260914-ABCDEF')).status,'paid');
 assert.equal(calls.length,1);
 assert.equal(calls[0].url,'https://api.test/webshop/orders/WEB-2-20260914-ABCDEF/stripe-status');
 assert.equal(calls[0].options.method,'POST');
 assert.equal(calls[0].options.headers['X-Webshop-Order-Token'],'guest-token');
 assert.equal(calls[0].options.headers.Authorization,undefined);
 assert.equal(calls[0].options.credentials,'omit');
});
test('invalid status response never becomes unpaid',async()=>{
 for(const result of [{},null,{status:'failed'},[]]) {
  const {api}=setup(result);await assert.rejects(api.paymentStatus('WEB-2-20260914-ABCDEF'));
 }
});

test('registered orders retain authenticated Stripe requests',async()=>{
 const {api,calls}=setup({status:'paid'},null,true);
 await api.pay('WEB-2-20260914-ABCDEF');
 await api.paymentStatus('WEB-2-20260914-ABCDEF');
 for(const {options} of calls){
  assert.equal(options.headers.Authorization,'Bearer user-token');
  assert.equal(options.credentials,'include');
  assert.equal(options.headers['X-Webshop-Order-Token'],undefined);
 }
});

test('account authorization takes precedence over a previous guest capability, even on denial',async()=>{
 const ref='WEB-2-20260914-ABCDEF';
 for(const denied of [false,true]){
  const {api,calls}=setup({ok:true,status:'paid',items:[]},'old-guest-token',true,denied);
  assert.equal(api.isGuestOrder(ref),false);
  assert.equal(!!await api.get(ref),!denied);
  assert.equal((await api.cancel(ref)).ok,!denied);
  for(const send of [()=>api.pay(ref),()=>api.paymentStatus(ref)]){
   if(denied)await assert.rejects(send);
   else await send();
  }
  assert.equal(calls.length,4,'no fallback to the guest credential');
  for(const {options} of calls){
    assert.equal(options.headers.Authorization,'Bearer user-token');
    assert.equal(options.headers['X-Webshop-Order-Token'],undefined);
  }
 }
 const {api,calls}=setup({ok:true});
 assert.equal((await api.cancel(ref)).ok,false);
 assert.equal(calls.length,0);
});

test('guest payment recovery retains multiple orders, accepts legacy data and clears only the resolved order',async()=>{
 const a='WEB-2-20261222-000001', b='WEB-2-20261222-ABCDEF';
 const storage=new Map([['ws.pendingPay',JSON.stringify({orderRef:a})],['ws.order.token.'+a,'A']]);
 const sessionStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
 let signed=false;
 const window={WSAuth:{authHeaders:()=>signed?{Authorization:'Bearer signed'}:{}}};
 const fetch=async()=>({ok:true,json:async()=>({orderRef:b,paymentType:'stripe',guestAccessToken:'B'})});
 vm.runInNewContext(source,{window,URL,console,sessionStorage,fetch});
 const api=window.WSOrders;
 api.endpoint='https://api.test/webshop/orders';
 const submit=()=>api.place({shopId:2,requestKey:'req',mode:'collect',payment:{method:'stripe'}},
   {shopId:2,requestKey:'req',expiresAt:Date.now()+5000,token:'temp'});
 await submit();await submit();
 assert.deepEqual([...api.pendingGuestOrders()],[b,a]);
 signed=true;assert.equal(api.pendingGuestOrders().length,0);signed=false;
 api.finishPayment(b);
 assert.deepEqual([...api.pendingGuestOrders()],[a]);
 assert.equal(JSON.parse(storage.get('ws.pendingPay')).orderRef,a);
 api.finishPayment(a);assert.equal(storage.has('ws.pendingPay'),false);
});
test('failed payment can be retried after server verification',async()=>{
 const {api}=setup({status:'failed',orderRef:'WEB-2-20261222-ABCDEF',amountMinor:1000,currency:'eur'});
 assert.equal((await api.paymentStatus('WEB-2-20261222-ABCDEF')).status,'failed');
});
