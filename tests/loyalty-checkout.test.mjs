import { compositionError } from '../webshop-composition.js';
import { quoteProblem } from '../webshop-quote-problem.js';
import { isMenuUnavailable } from '../webshop-menu-availability.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {transformSync} from 'esbuild';
import {basketShoppingContext,normaliseShoppingContext} from '../webshop-office-context.js';
import {orderNoteRoom,orderNoteWithPregnancy} from '../webshop-pregnancy-option.js';
const bundle=fs.readFileSync(new URL('../webshop-full-bundle.jsx',import.meta.url),'utf8');
const code=transformSync(bundle.slice(bundle.indexOf('function CheckoutWizard('),bundle.indexOf('function CheckoutStep1(')),{loader:'jsx'}).code;
const billing=fs.readFileSync(new URL('../webshop-billing.jsx',import.meta.url),'utf8');
const validBuyer=billing.slice(billing.indexOf('export function validInvoiceBuyer'),billing.indexOf('export function InvoiceBuyerFields'));
const buyerPayload=billing.slice(billing.indexOf('export function invoiceBuyerPayload'),billing.indexOf('export function PurchaseInvoice'));
const adapter=fs.readFileSync(new URL('../webshop-orders-api.jsx',import.meta.url),'utf8');
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function nodes(node) {return node && typeof node==='object' ? [node,...(node.children||[]).flat(Infinity).flatMap(nodes)] : [];}
function setup({method='voucher',rejectFirst=true}={}) {
 const states=[];let index=0,quotes=0;const calls=[],confirmed=[],payments=[];
 let failure=rejectFirst ? new Error('Connection lost') : null;
 const useState=initial=>{const i=index++;if(!(i in states)) states[i]=typeof initial==='function'?initial():initial;return [states[i],v=>{states[i]=typeof v==='function'?v(states[i]):v;}];};
 const React={useState,useRef:value=>useState({current:value})[0],useEffect:()=>{},createElement:(type,props,...children)=>({type,props:props||{},children})};
 const quote={voucher:{code:'FULL',valid:true,matches_cart:true},totals:{gross_after_discount:method==='voucher'?'0.00':'1.00'}};
 const props={open:true,shop:{id:1,name:'Shop A'},mode:'collect',basket:[{line:'a',productId:1,qty:1}],quoteState:{status:'ready',quote},
  user:{id:10,email:'customer@example.invalid'},voucherApplied:{ok:true,voucher:{code:'FULL'}},onPlaced:result=>confirmed.push(result),onLogin:()=>{},onClose:()=>{}};
 const window={WSI18n:{getLang:()=> 'pl'},WSQuote:{quote:async()=>{quotes++;return quote;}},WSOrders:{
  place:async payload=>{calls.push(JSON.parse(JSON.stringify(payload)));if(failure){const error=failure;failure=null;throw error;}return {orderRef:'WEB-TEST',total:method==='voucher'?0:1,paymentType:method,paymentStatus:method==='voucher'?'paid':'pending'};},
  pay:async ref=>{payments.push(ref);return {status:'paid'};}}};
 const clears=[];
 const context={useDietary:()=>({clear:()=>clears.push(true)}),isMenuUnavailable, compositionError,quoteProblem,React,useState,useEffect:()=>{},window,basketShoppingContext,normaliseShoppingContext,orderNoteRoom,orderNoteWithPregnancy,
  wsUseT:()=>({t:key=>key}),wsText:key=>key,wsMessage:v=>v,wsCurrency:String,wsNumber:String,
  wsQuoteTotals:q=>q?{bon:0,sousTotal:Number(q.totals.gross_after_discount),total:Number(q.totals.gross_after_discount)}:null,
  wsQuoteLineKey:line=>'web-'+line.line,wsCheckoutQuoteComparable:q=>q,wsSelectedAutomaticPromotionId:()=>null,wsTap:fn=>({onClick:fn}),usePaymentMethods:()=>[{id:'stripe',method:'stripe',family:'stripe',label:'Card'}],
  OrderNote:'OrderNote',CheckoutStep1:'CheckoutStep1',CheckoutStep2:'CheckoutStep2',CheckoutStep3:'CheckoutStep3',InvoiceBuyerFields:'InvoiceBuyerFields',Pict:'Pict',DayRow:'DayRow',wsCap:v=>v,wsLongDay:String,orderLines:()=>[],saveOrderLines:()=>{},wsBasketDisplayRows:()=>[]};
 vm.createContext(context);vm.runInContext(validBuyer.replace('export ', '')+buyerPayload.replace('export ', '')+code,context);
 const render=()=>{index=0;return context.CheckoutWizard(props);};
 const find=predicate=>nodes(render()).find(predicate);
 const next=()=>find(n=>n.props.className==='ws-cta ws-cta--block').props.onClick();
 // Click & Collect: time, then account, then payment.
 async function submit(buyer){find(n=>n.type==='CheckoutStep2').props.setSlot({id:'slot1',label:'10:00–11:00'});next();assert.ok(find(n=>n.type==='CheckoutStep1'));next();find(n=>n.type==='CheckoutStep3').props.setPayment(method);if(buyer) find(n=>n.type==='InvoiceBuyerFields').props.setBuyer(buyer);next();await flush();}
 return {clears,props,calls,confirmed,payments,submit,find,render,quotes:()=>quotes,setFailure:e=>{failure=e;}};
}
test('lost creation response replays exact voucher request without requoting',async()=>{
 const h=setup();await h.submit();assert.equal(h.calls.length,1);assert.equal(h.quotes(),1);assert.equal('loyalty_reward' in h.calls[0],false);
 assert.equal(h.clears.length,0);
 h.props.basket[0].qty=5;h.props.shop={id:2,name:'Shop B'};h.props.quoteState={status:'error',quote:null};
 const retry=h.find(n=>n.children.includes('loyaltyUse.retryOrder'));assert.ok(retry);await retry.props.onClick();
 assert.equal(h.clears.length,1);
 assert.equal(h.quotes(),1);assert.deepEqual(h.calls[1],h.calls[0]);assert.equal(h.calls[1].basket[0].qty,1);
 assert.equal(h.confirmed.length,1);assert.equal(h.confirmed[0].total,0);assert.deepEqual(h.payments,[]);
});
test('pending order cannot be replayed by another account or turned into an editable basket',async()=>{
 const h=setup();await h.submit();h.props.user={id:11};
 assert.equal(h.find(n=>n.children.includes('loyaltyUse.retryOrder')),undefined);
 assert.ok(h.find(n=>n.children.includes('loyaltyUse.sameAccount')));
 assert.equal(h.find(n=>n.type==='CheckoutStep3'),undefined);assert.equal(h.calls.length,1);
});
test('known initial rejection restores checkout, but rejection after an unknown outcome preserves retry',async()=>{
 const h=setup();h.setFailure(Object.assign(new Error('Expired'),{orderRejected:true}));await h.submit();
 assert.ok(h.find(n=>n.type==='CheckoutStep3'));assert.equal(h.confirmed.length,0);assert.equal(h.clears.length,0);
 const pending=setup();await pending.submit();pending.setFailure(Object.assign(new Error('Unauthorized'),{orderRejected:true}));
 await pending.find(n=>n.children.includes('loyaltyUse.retryOrder')).props.onClick();
 assert.ok(pending.find(n=>n.children.includes('loyaltyUse.retryOrder')));assert.equal(pending.quotes(),1);
});
test('paid remainder resumes Stripe only after recovering the saved order',async()=>{
 const h=setup({method:'stripe'});await h.submit();assert.deepEqual(h.payments,[]);
 await h.find(n=>n.children.includes('loyaltyUse.retryOrder')).props.onClick();
 assert.deepEqual(h.payments,['WEB-TEST']);assert.equal(h.confirmed.length,1);assert.equal(h.quotes(),1);
});
test('order transport distinguishes confirmed rejection from unknown HTTP/body outcome',async()=>{
 for(const [status,body,rejected] of [[422,{error:'Invalid reward'},true],[500,{error:'Failure'},false],[408,{},false],[200,{},undefined],[200,null,undefined]]) {
  const window={WSAuth:{authHeaders:()=>({})}};
  vm.runInNewContext(adapter,{window,fetch:async()=>({ok:status===200,status,json:async()=>body})});
  window.WSOrders.endpoint='https://api.example.invalid/orders';
  await assert.rejects(window.WSOrders.place({requestKey:'stable'}),error=>{assert.equal(error.orderRejected,rejected);return true;});
 }
});


test('checkout action handles click directly and reports stale pricing instead of silently returning',()=>{
 const h=setup({rejectFirst:false});
 // No pickup time yet: the button is there and carries the class that names what is missing.
 const action=node=>node.props.className==='ws-cta ws-cta--block ws-cta--ask';
 const button=h.find(action);
 assert.equal(button.props.type,'button');assert.equal(typeof button.props.onClick,'function');
 assert.equal(button.props.ref,undefined,'Finalization must not depend on the touch-event suppression helper');
 h.props.quoteState={status:'loading',quote:h.props.quoteState.quote};
 h.find(action).props.onClick();
 assert.ok(h.find(node=>node.props.role==='alert'&&JSON.stringify(node.children).includes('"error.quote"')));
 assert.equal(h.calls.length,0);
});

test('invoice buyer stays separate from the checkout payer and survives a retry',async()=>{
 const h=setup();
 await h.submit({type:'company',companyId:'51'});
 assert.deepEqual(h.calls[0].invoice_request,{type:'company',companyId:51,po:''});
 assert.equal(h.calls[0].customer.id,10);
 assert.equal(h.calls[0].onAccount,false);
 await h.find(n=>n.children.includes('loyaltyUse.retryOrder')).props.onClick();
 assert.deepEqual(h.calls[0],h.calls[1]);
});

test('scheduled menu order rejection returns to date selection without payment', async () => {
  const h = setup({ method: 'stripe', rejectFirst: false });
  h.props.basket[0].menu_selection = { menu_id: 1 };
  h.setFailure(Object.assign(new Error('Unavailable'), { code: 'product_menu_unavailable', orderRejected: true }));
  await h.submit();
  assert.equal(h.calls.length, 1);
  assert.ok(h.find(n => n.type === 'CheckoutStep2'));
  assert.ok(h.find(n => n.children.includes('menu.dateUnavailable')));
  assert.deepEqual(h.payments, []);
});

test('scheduled menu rejection on idempotent retry releases the pending checkout for date recovery', async () => {
  const h = setup({ method: 'stripe' });
  h.props.basket[0].menu_selection = { menu_id: 1 };
  await h.submit();
  h.setFailure(Object.assign(new Error('Unavailable'), { code: 'product_menu_unavailable', orderRejected: true }));
  await h.find(n => n.children.includes('loyaltyUse.retryOrder')).props.onClick();
  assert.deepEqual(h.calls[1], h.calls[0]);
  assert.ok(h.find(n => n.type === 'CheckoutStep2'));
  assert.deepEqual(h.payments, []);
});

test('steps: time before account for pickup, site before time for office delivery', () => {
  const labels = h => h.find(n => n.props.className === 'ws-stepper').children.flat(Infinity).map(n => n.children.join(''));
  const pickup = setup();
  assert.deepEqual(labels(pickup), ['1. co.step2', '2. co.stepAccount', '3. co.step3']);
  assert.ok(pickup.find(n => n.type === 'CheckoutStep2'));
  const delivery = setup();
  delivery.props.mode = 'delivery';
  assert.deepEqual(labels(delivery), ['1. co.step1', '2. co.step2', '3. co.step3']);
  assert.ok(delivery.find(n => n.type === 'CheckoutStep1'));
  assert.ok(!delivery.find(n => n.type === 'CheckoutStep2'));
});

test('tray rejection prevents payment and keeps the selected quantities available for correction', async () => {
  const h = setup({ method:'stripe', rejectFirst:false });
  const selection = {version:1,items:[{item_id:4,quantity:20}]};
  h.props.basket[0].composition_selection = selection;
  h.setFailure(Object.assign(new Error('Unavailable'), {code:'COMPOSITION_UNAVAILABLE', orderRejected:true}));
  await h.submit();
  assert.deepEqual(h.calls[0].basket[0].composition_selection,selection);
  assert.ok(h.find(n => n.children.includes('COMPOSITION_UNAVAILABLE')));
  assert.deepEqual(h.props.basket[0].composition_selection,selection);
  assert.deepEqual(h.payments,[]);
});
