const assert = require('node:assert/strict');
const {launch, shop} = require('./helpers/guest-store.cjs');
async function run(browser,width) {
 const {page,add,openCart,cart,chooseSlot,submitContact,next,requests,ref:A,url,close,screenshot}=await shop(browser,{width,lang:'pl',redirect:true});
 const B=A.replace('ABCDEF','ABCD01');
 const issued=[],tokens=[],posts=[],reread=[],paid=new Set();
 const key=r=>'token-'+r;
 let mode='pending', calls=0;
 const pending=()=>page.evaluate(()=>window.WSOrders.pendingGuestOrders());
 const check=async request=>{
  const [ref,suffix] = new URL(request.url()).pathname.split('/orders/')[1].split('/');
  const h=request.headers();
  tokens.push([ref,suffix,h['x-webshop-order-token'],h.authorization,h.cookie]);
  return ref;
 };
 const loc=s=>page.locator(s);
 const result=loc('.ws-stripe-status .ws-order-result'), retry=loc('.ws-payment-retry button'),resume=loc('.ws-resume-payment button'),modal=loc('.ws-order-confirmation');
 const done=async()=>{await modal.locator('.ws-office-heading button').click();await modal.waitFor({state:'detached'})};
 const none=async()=>assert.equal(await loc('.ws-payment-retry,.ws-order-result--paid,.ws-guest-email,.ws-recover').count(),0);
 const submit=async(ref)=>{
  await add('secret-'+ref); await openCart(); await cart.locator('.ws-cta').click(); await chooseSlot(); await submitContact();
  await next.evaluate(b=>{b.click(); b.click()});
  await result.filter({hasText:'Oczekujemy na potwierdzenie'}).waitFor();await none();
  assert.ok((await modal.innerText()).includes(ref));
  await done();
 };
 const reload=async()=>{await page.reload();await loc('.ws-card').first().waitFor()};
 const privacy=async()=>{
  assert.doesNotMatch(await page.evaluate(()=>JSON.stringify([localStorage,document.cookie,location.href])), /WEB-2-|token-WEB-/);
  assert.doesNotMatch(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage,document.cookie,location.href])), /secret-|temporary-bearer|Camille|470123456|guest@example.test/);
  for (const [ref,suffix,t,auth,cookie] of tokens)assert.deepEqual([t,auth,cookie],[key(ref),undefined,undefined],ref+suffix);
 };
 try{
  await page.route('**/webshop/orders',async route=>{
   const request=route.request(),ref=[A,B][issued.length];
   issued.push([request.postDataJSON().requestKey,request.headers().authorization]);
   return route.fulfill({json:{ok:true,orderRef:ref,total:10,paymentType:'stripe',paymentStatus:'pending',guestAccessToken:key(ref)}});
  });
  await page.route('**/stripe-checkout',async route=>{
   const ref=await check(route.request()); posts.push(ref);
   if(mode==='retry503') return route.fulfill({status:503,json:{description:'WEBSHOP_STRIPE_NOT_CONFIGURED'}});
   return route.fulfill({json:{status:mode==='instant'?'paid':'pending'}});
  });
  await page.route('**/stripe-status',async route=>{
   const ref=await check(route.request()); calls++;
   if(['changed-total','unknown-order','fractional-cent'].includes(mode))return route.fulfill({json:{
     status:'paid',orderRef:ref,amountMinor:mode==='changed-total'?99900:1000,currency:'eur'}});
   if(mode.startsWith('conflict-'))return route.fulfill({json:{status:mode.slice(9),orderRef:ref,
     amountMinor:mode==='conflict-paid'?1000:9999,currency:mode==='conflict-paid'?'usd':'eur'}});
   if(mode.startsWith('invalid'))return route.fulfill({json:{status:'failed',orderRef:mode==='invalid-ref'?B:ref,amountMinor:mode==='invalid-amount'?0:1000,currency:mode==='invalid-currency'?'usd':'eur'}});
   if(mode.startsWith('409'))return route.fulfill({status:409,json:{error:'WEBSHOP_STRIPE_ORDER_MISMATCH'}});
   return route.fulfill({json:{status:paid.has(ref)?'paid':mode,orderRef:ref,amountMinor:1000,currency:'eur'}});
  });
  for (const ref of [A,B])await page.route('**/orders/'+ref,async route=>{
    await check(route.request()); reread.push(ref);
    if(mode==='409-forbidden') return route.fulfill({status:403,json:{}});
    return route.fulfill({json:{orderRef:mode==='409-wrong'?B:ref,total:mode==='changed-total'?999:mode==='fractional-cent'?10.001:10,mode:'collect',status:mode==='unknown-order'?'unknown':['409-cancel','409-wrong'].includes(mode)?'cancelled':'new',slot:{label:'15:00 – 15:30',dateTime:'2026-12-22 15:00:00'},payment:{method:'stripe',status:paid.has(ref)?'paid':'pending'},canEmailConfirmation:paid.has(ref)}});
  });
  await submit(A); await resume.waitFor(); assert.deepEqual(await pending(),[A]);
  await page.evaluate(r=>sessionStorage.setItem('ws.pendingPay',JSON.stringify({orderRef:r})),A);
  await submit(B); await resume.nth(1).waitFor();assert.deepEqual(await pending(),[B,A]);
  const before=calls;
  await reload();await resume.nth(1).waitFor();assert.equal(calls,before);
  assert.deepEqual((await resume.allInnerTexts()).map(s=>s.split(' · ').pop()),[B,A]);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1),true);
  assert.deepEqual(posts,[A,B]);assert.equal(issued.length,2);
  assert.notEqual(issued[0][0],issued[1][0]);
  assert.ok(issued.every(i=>i[1]==='Bearer temporary-bearer'));
  await privacy();await screenshot('pending-two');
  const second=await page.context().newPage();
  await second.goto(url);await second.locator('.ws-card').first().waitFor();
  assert.equal(await second.locator('.ws-resume-payment,.ws-order-confirmation').count(),0);
  assert.deepEqual(await second.evaluate(()=>window.WSOrders.pendingGuestOrders()),[]);
  await second.close();
  paid.add(B);await resume.filter({hasText:B}).click();
  await loc('.ws-order-result--paid').waitFor();await loc('.ws-guest-email').waitFor();
  assert.ok((await modal.innerText()).includes(B));assert.deepEqual(await pending(),[A]);await done();
  await reload();await resume.waitFor();assert.equal(await resume.count(),1);
  assert.deepEqual(posts,[A,B]);await privacy();
  console.log('PASS',width,'A legacy + B, tab isolation, B paid, A retained');
  for(mode of ['409-open','409-forbidden','409-wrong']){
    const before=reread.length;
    await resume.click();
    await loc('.ws-stripe-status [role=alert]').filter({hasText:A}).waitFor();await none();
    assert.equal(reread.length,before+1);assert.equal(reread.at(-1),A);
    assert.deepEqual(await pending(),[A]);assert.deepEqual(posts,[A,B]);
    await done(); await resume.waitFor();
    console.log('PASS',width,mode,'kept pending without retry');
  }
  for(mode of ['invalid-ref','invalid-amount','invalid-currency']){
    const before=reread.length;await resume.click();
    await loc('.ws-stripe-status [role=alert]').filter({hasText:A}).waitFor();await none();
    assert.equal(reread.length,before);assert.deepEqual(await pending(),[A]);assert.deepEqual(posts,[A,B]);
    await done(); await resume.waitFor();
    console.log('PASS',width,mode,'kept pending without retry');
  }
  for(mode of ['conflict-failed','conflict-unpaid','conflict-paid','changed-total','unknown-order','fractional-cent']){
    if(['conflict-paid','changed-total','unknown-order','fractional-cent'].includes(mode))paid.add(A);
    await resume.click();
    await loc('.ws-stripe-status [role=alert]').filter({hasText:A}).waitFor();await none();
    assert.deepEqual(await pending(),[A]);assert.deepEqual(posts,[A,B]);
    await done(); await resume.waitFor();paid.delete(A);
    console.log('PASS',width,mode,'inconsistent order blocks retry and confirmation');
  }
  mode='failed';await resume.press('Enter');await retry.waitFor();
  await result.filter({hasText:'Płatność nie powiodła się'}).waitFor();await screenshot('async-failed');
  assert.equal(await loc('.ws-guest-email').count(),0);
  assert.deepEqual(posts,[A,B]);
  mode='retry503';await retry.click();await loc('.ws-payment-retry [role=status]').waitFor();
  assert.deepEqual(posts,[A,B,A]);assert.deepEqual(await pending(),[A]);
  mode='processing';await retry.click();await result.filter({hasText:'Stripe przetwarza płatność'}).waitFor();
  assert.deepEqual(posts,[A,B,A,A]);await none();assert.equal(issued.length,2);assert.equal(requests('/quick-session').length,2);
  console.log('PASS',width,'failed -> manual retry 503 -> manual retry processing, same order only');
  await done();await resume.waitFor();mode='409-cancel';
  await resume.click();await loc('.ws-order-result strong').filter({hasText:'Anulowane'}).waitFor();
  await none();assert.ok((await modal.innerText()).includes(A));assert.deepEqual(await pending(),[]);
  await screenshot('cancelled409');await done();await reload();
  assert.equal(await resume.count(),0);assert.equal(await page.evaluate(()=>sessionStorage.getItem('ws.pendingPay')),null);
  await privacy();console.log('PASS',width,'409 plus confirmed cancellation clears A');
  await page.evaluate(([orderRef,previous])=>{sessionStorage.setItem('ws.pendingPay',JSON.stringify({orderRef,previous}))},[A,[B,A,'bad']]);
  await reload();await resume.nth(1).waitFor();assert.deepEqual(await pending(),[A,B]);
  await page.evaluate(()=>window.WSAuth.logout());
  await resume.first().waitFor({state:'detached'});
  assert.deepEqual(await pending(),[]);assert.doesNotMatch(await page.evaluate(()=>JSON.stringify(sessionStorage)),/ws\.order\.|ws\.pendingPay|ws\.lastPay|token-WEB-/);
  await reload();assert.equal(await resume.count(),0);
  console.log('PASS',width,'multiple refs, logout removed tokens, lines, pending and banner');
 }catch(e){console.error(mode,calls,posts,issued,await pending(),(await loc('body').innerText()).slice(-900));throw e;}finally{await close()}
}
(async()=>{const browser=await launch();try{for(const width of [390,1440])await run(browser,width)}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
