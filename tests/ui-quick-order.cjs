const assert = require('node:assert/strict');
const {launch, shop} = require('./helpers/guest-store.cjs');

async function run(browser, options) {
  const {width,enabled,lost,redirect,expiry} = options;
  const {page,errors,calls,requests,ref,url,cart,next,openCart,add,chooseSlot,submitContact,screenshot,close} = await shop(browser, options);
  try {
    await add('Sans tomates');
    await add('Sans beurre');
    await openCart();
    assert.match(requests('/webshop/config')[0].url,/\?shopId=2$/);
    const notes=cart.locator('.ws-line__note');
    await cart.locator('.ws-comment-link').last().click();
    assert.equal(await notes.count(),2);
    assert.equal(await notes.first().getAttribute('maxlength'),'255');
    assert.equal(await notes.first().inputValue(),'Sans tomates');
    await notes.first().fill('Sans sel');
    await cart.locator('textarea').fill('Couper en deux');
    await cart.locator('.ws-cta').click();
    await chooseSlot();
    if (!enabled) {
      await page.locator('.ws-co-authwall').waitFor();
      assert.equal(await page.locator('.ws-quick').count(),0);
      await page.locator('.ws-co-authwall .ws-cta').click();
      await page.locator('input[type=password]').first().waitFor();
      assert.equal(requests('/quick-session').length,0);
      console.log('PASS signed-out login gate',enabled);
      return;
    }
    await page.locator('.ws-quick').waitFor();
    assert.equal(await next.isDisabled(),true);
    assert.equal(await page.locator('.ws-checkout input[type=email]').count(),0);
    if (width < 600) {
      await page.locator('.ws-quick .ws-toggle__opt').last().click();
      await page.locator('.ws-modal input[type=password]').waitFor();
      assert.equal(requests('/quick-session').length,0);
      await page.locator('.ws-modal__close').click();
    }
    await screenshot('contact');
    if (expiry) {
      await page.locator('.ws-quick [autocomplete=given-name]').fill('Camille');
      await page.locator('.ws-quick [autocomplete=family-name]').fill('Dupont');
      await page.locator('#quick-phone').fill('+32470123456');
      await next.click();
      await page.locator('input[name=payment]:checked').waitFor({state:'attached'});
      await page.locator('.ws-quick').waitFor();
      assert.equal(await page.locator('#quick-phone').inputValue(),'470123456');
    }
    await submitContact();
    const sessions=requests('/quick-session');
    assert.equal(sessions.length,expiry?2:1);
    const session=sessions.at(-1);
    assert.equal(session.headers.authorization,undefined);
    assert.deepEqual(session.body,{name:'Camille',surname:'Dupont',phone:'+32470123456',locale:options.lang,
      id_main_shop:2,requestKey:session.body.requestKey});
    assert.match(session.body.requestKey,/^[a-f0-9-]{36}$/);
    assert.equal(await page.locator('.ws-co-voucher,.ws-b2b,.ws-points-hero').count(),0);
    assert.equal(await page.locator('input[name=payment]').count(),1);
    assert.equal(await page.locator('input[name=payment]').inputValue(),'stripe');
    assert.deepEqual(await page.locator('.ws-summary-note').allTextContents(),['Sans sel','Sans beurre']);
    const note=page.locator('.ws-checkout textarea');
    assert.equal(await note.inputValue(),'Couper en deux');
    assert.equal(await note.getAttribute('maxlength'),'250');
    await note.fill('Emballer séparément');
    await screenshot('payment');
    await next.evaluate(button=>{button.click();button.click();});
    if (lost) {
      await page.locator('.ws-checkout .ws-btn:enabled').click();
    }
    await page.locator('.ws-recover').waitFor();
    const orders=requests('/webshop/orders');
    assert.equal(orders.length,lost?2:1);
    if(lost) assert.deepEqual(orders[1].body,orders[0].body);
    const order=orders[0].body;
    assert.equal(order.requestKey,session.body.requestKey);
    assert.equal(order.mode,'collect');
    assert.deepEqual(order.payment,{method:'stripe'});
    for(const key of ['invoice_request','customer','voucher','loyalty_reward','delivery'])assert.equal(key in order,false);
    assert.deepEqual(order.basket.map(item=>item.note),['Sans sel','Sans beurre']);
    assert.equal(order.note,'Emballer séparément');
    if (redirect) {
      await page.goto(url+'&stripe=return&orderRef='+ref);
      await page.locator('.ws-recover').waitFor();
      assert.equal(requests('/webshop/orders').length,1);
    }
    for (const call of calls) {
      assert.equal(call.headers.authorization,call.path.endsWith('/webshop/orders')?'Bearer temporary-bearer':undefined,call.path);
      if(call.path.includes('/webshop/orders/')) assert.equal(call.headers['x-webshop-order-token'],'order-token');
    }
    assert.equal(requests('/personal/wallet').length,0);
    assert.doesNotMatch(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage,document.cookie,location.href])),/temporary-bearer|470123456|Camille/);
    await page.locator('.ws-order-summary__reference').waitFor();
    const confirmation=await page.locator('.ws-order-confirmation').innerText();
    assert.ok(confirmation.includes(ref));
    assert.match(confirmation,/15:00/);
    assert.match(confirmation,/20,00/);
    assert.doesNotMatch(confirmation,/9\D?383/);
    await screenshot('confirmation');
    await page.locator('.ws-recover button').click();
    const phone=page.locator('.ws-pw-flow input[type=tel]');
    assert.equal(await phone.inputValue(),redirect?'':'470123456');
    if (redirect) await phone.fill('470123456');
    await screenshot('recover');
    await page.locator('.ws-pw-flow button[type=submit]').click();
    await page.locator('input[autocomplete=one-time-code]').waitFor();
    await screenshot('verify');
    await page.locator('input[autocomplete=one-time-code]').fill('123456');
    const passwords=page.locator('input[autocomplete=new-password]');
    await passwords.first().fill('abcd');
    await passwords.last().fill('abcd');
    await page.locator('.ws-pw-flow button[type=submit]').click();
    await page.locator('.ws-points-hero__balance').waitFor();
    assert.equal(requests('/sms/request')[0].body.phone,'+32470123456');
    assert.equal(requests('/sms/confirm').length,1);
    assert.equal(requests('/clients/auth/login')[0].body.login,'+32470123456');
    assert.equal(requests('/personal/wallet')[0].headers.authorization,'Bearer account-token');
    assert.match(await page.locator('.ws-points-hero__balance').innerText(),/9\D?383/);
    await screenshot('points');
    assert.equal(await page.evaluate(ref=>sessionStorage.getItem('ws.order.token.'+ref),ref),'order-token');
    await page.locator('.ws-acc2__tab').nth(1).click();
    await page.locator('.ws-purchase-fold summary').click();
    await page.locator('.ws-purchase-actions button').first().click();
    await page.locator('.ws-purchase-values').waitFor();
    assert.match(await page.locator('.ws-purchase-details').innerText(),/Brioche/);
    assert.match(await page.locator('.ws-purchase-details .ws-saved-note').innerText(),/Emballer séparément/);
    const headers=requests('/'+ref).at(-1).headers;
    assert.equal(headers.authorization,'Bearer account-token');
    assert.equal(headers['x-webshop-order-token'],undefined);
    console.log('PASS quick order',options);
  } catch(e) {
    await screenshot('failure');
    console.error(errors,await page.getByRole('alert').allTextContents(),calls.map(c=>c.path));
    throw e;
  } finally {await close();}
}

async function resume(browser,width) {
  const {page,requests,ref,cart,next,openCart,add,chooseSlot,submitContact,screenshot,close} =
    await shop(browser,{width,lang:'pl',recoverPayment:true});
  try {
    await add('Bez soli');
    await openCart();
    await cart.locator('.ws-cta').click();
    await chooseSlot();
    await submitContact();
    await next.click();
    const retry=page.locator('.ws-payment-retry button');
    const resume=page.locator('.ws-resume-payment button');
    await retry.waitFor();
    await page.locator('.ws-order-confirmation .ws-office-heading button').click();
    await resume.waitFor();
    await page.reload();
    await resume.waitFor();
    await screenshot('resume');
    assert.equal(await page.locator('.ws-line').count(),0);
    assert.equal(requests('/stripe-status').length,1,'no background retry on reload');
    await resume.press('Enter');
    await retry.waitFor();
    assert.equal(requests('/stripe-checkout').length,1,'resuming must only reconcile');
    assert.equal(requests('/stripe-status').length,2);
    await retry.click();
    await page.locator('.ws-recover').waitFor();
    assert.equal(requests('/stripe-checkout').length,2);
    assert.equal(requests('/webshop/orders').length,1);
    assert.equal(requests('/quick-session').length,1);
    for(const request of requests('/stripe-checkout').concat(requests('/stripe-status'), requests('/'+ref))) {
      assert.equal(request.headers['x-webshop-order-token'],'order-token');
      assert.equal(request.headers.authorization,undefined);
    }
    await page.locator('.ws-order-confirmation .ws-office-heading button').click();
    assert.equal(await resume.count(),0);
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('ws.pendingPay')),null);
    console.log('PASS guest payment recovery',width);
  } finally {await close();}
}

async function rejectedRetry(browser,code) {
  const {page,add,openCart,cart,chooseSlot,submitContact,next,close} = await shop(browser,{width:390,lang:'pl'});
  try {
    const attempts=[];
    await page.route('**/webshop/orders',route=>{
      attempts.push(route.request().postDataJSON());
      if (attempts.length===1) return route.abort();
      return route.fulfill({status:409,json:{description:code}});
    });
    await add('Bez soli');
    await openCart();
    await cart.locator('.ws-cta').click();
    await chooseSlot();
    await submitContact();
    await next.click();
    await page.locator('.ws-checkout .ws-btn:enabled').click();
    const slot = code==='WEBSHOP_SLOT_UNAVAILABLE';
    await page.locator(slot?'.ws-checkout .ws-slot':'.ws-co-authwall').waitFor();
    assert.equal(attempts.length,2);
    assert.deepEqual(attempts[1],attempts[0]);
    await page.locator('.ws-checkout__back').click();
    await page.locator('.ws-checkout').waitFor({state:'detached'});
    console.log('PASS rejected retry',code);
  } finally {await close();}
}

async function privateNotes(browser) {
  const {page,cart,add,next,chooseSlot,submitContact,requests,close} = await shop(browser,{width:1440,lang:'pl',promotion:true});
  try {
    await add('private-A');
    await page.locator('.ws-card .ws-card__name').first().click();
    await page.locator('.pdm-promotion__card').click();
    await page.locator('.pdm-fold').filter({has:page.locator('.pdm-note')}).locator('summary').click();
    await page.locator('.pdm-note').fill('private-B');
    await page.locator('.pdm-cta').click();
    const notes=cart.locator('.ws-line__note');
    await notes.nth(1).waitFor();
    assert.equal(await cart.locator('.ws-comment-link').count(),2,'empty comments stay behind a link');
    await cart.locator('.ws-comment-link').last().click();
    await cart.locator('.ws-comment-link').first().click();
    await notes.nth(2).waitFor();
    const values=()=>notes.evaluateAll(inputs=>inputs.map(input=>input.value));
    assert.deepEqual(await values(),['private-A','','private-B']);
    await notes.nth(1).fill('private-Cola');
    await cart.locator('textarea').fill('private-C');
    const storage=()=>page.evaluate(()=>window.WSSessionStorage.getItem('ws.promotionBasket'));
    assert.equal(JSON.parse(await storage()).basket.length,3);
    assert.doesNotMatch(await storage(),/private-/);
    await cart.locator('.ws-cta').click();
    await chooseSlot();
    await submitContact();
    const summary=await page.locator('.ws-summary-note').allTextContents();
    assert.match(summary[1],/Cola.*private-Cola/);
    assert.match(summary[2],/Brioche.*private-B/);
    const requestsSeen=[];
    await page.route('**/webshop/orders',route=>{
      const order=route.request().postDataJSON();
      requestsSeen.push(order.basket.map(item=>[item.productId,item.note]));
      return route.fulfill({status:409,json:{description:'WEBSHOP_SLOT_UNAVAILABLE'}});
    });
    await next.click();
    await page.locator('.ws-checkout .ws-slot').waitFor();
    assert.deepEqual(requestsSeen,[[[11,'private-A'],[12,'private-Cola'],[11,'private-B']]]);
    await page.locator('.ws-checkout__back').click();
    await page.evaluate(()=>window.WSAuth.logout());
    await page.waitForFunction(()=>[...document.querySelectorAll('.ws-line__note')].every(input=>!input.value));
    assert.equal(await cart.locator('textarea').evaluateAll(all=>all.map(input=>input.value).join('')),'');
    assert.doesNotMatch(await storage(),/private-/);
    await page.evaluate(()=>{
      const saved=JSON.parse(window.WSSessionStorage.getItem('ws.promotionBasket'));
      saved.basket[0].note='legacy-note';
      window.WSSessionStorage.setItem('ws.promotionBasket',JSON.stringify(saved));
    });
    await page.reload();
    await cart.locator('.ws-comment-link').nth(3).waitFor();
    assert.deepEqual(await values(),[]);
    assert.doesNotMatch(await storage(),/legacy-note/);
    assert.ok(requests('/cart/quote').every(call=>!JSON.stringify(call.body).includes('private-')));
    console.log('PASS promotion notes and logout');
  } finally {await close();}
}

(async()=>{
  const browser=await launch();
  try {
    await rejectedRetry(browser,'WEBSHOP_SLOT_UNAVAILABLE');
    await rejectedRetry(browser,'WEBSHOP_QUICK_DISABLED');
    await privateNotes(browser);
    for(const width of [390,1440]) await resume(browser,width);
    await run(browser,{width:390,lang:'fr',enabled:true,lost:true});
    await run(browser,{width:1440,lang:'pl',enabled:true,redirect:true,expiry:true});
    await run(browser,{width:360,lang:'nl',enabled:false});
    await run(browser,{width:1440,lang:'fr',enabled:null});
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
