// Same offline build and fixture as ui-quick-order.cjs. No external API or Stripe.
const { launch, shop } = require('./helpers/guest-store.cjs');
const assert = require('node:assert/strict');

async function run(browser, width) {
  const { page, ref, url, add, openCart, cart, chooseSlot, submitContact, next, close } =
    await shop(browser, { width });
  const posts = [];
  let allowed = true, status = 503, override = {};
  try {
    await page.route('**/orders/' + ref, async route => route.fulfill({ json: {
      orderRef: ref, total: 10, status: 'new', mode: 'collect',
      slot: { label: '15:00 – 15:30', dateTime: '2026-12-22 15:00:00' },
      payment: { method: 'stripe', status: 'paid' }, canEmailConfirmation: allowed,
      ...override,
    }}));
    await page.route('**/email-confirmation', async route => {
      const request = route.request();
      posts.push([request.url(), request.method(), request.headers(), request.postDataJSON()]);
      await route.fulfill({ status, json: status === 429 ? {ok:false,retryAfter:2} : {ok:status===200} });
    });
    await add();
    await openCart();
    await cart.locator('.ws-cta').click();
    await chooseSlot();
    await submitContact();
    await next.click();
    const box = page.locator('.ws-guest-email');
    await box.waitFor();
    if (width < 600) {
      await page.goto(url + '&stripe=return&orderRef=' + ref);
      await box.waitFor();
    }
    await box.getByText(/uniquement à cet envoi/).waitFor();
    const input = box.locator('input'), button = box.locator('button');
    await button.click({ trial: true });
    assert.ok((await button.boundingBox()).height >= 44);
    await input.fill('bad');
    await button.click();
    await box.getByRole('alert').waitFor();
    assert.equal(posts.length, 0);
    for (const invalid of ['a..b@example.test','a@b..test']) {
      await input.fill(invalid);
      await input.press('Enter');
      await box.getByRole('alert').waitFor();
      assert.equal(posts.length, 0);
    }
    const email = 'visitor@example.test';
    await input.fill(email);
    await button.evaluate(b => {b.click(); b.click();});
    await box.getByRole('alert').waitFor();
    assert.equal(posts.length, 1);
    status = 429;
    await button.click();
    await box.getByText(/dans [12] s/).waitFor();
    assert.ok(await button.isDisabled());
    await button.evaluate(b => b.click());
    assert.equal(posts.length, 2);
    status = 200;
    await button.click();
    await box.getByRole('status').waitFor();
    assert.equal(await input.count(), 0);
    assert.equal(posts.length, 3);
    for (const [endpoint,method,headers,body] of posts) {
      assert.ok(endpoint.endsWith('/webshop/orders/'+ref+'/email-confirmation'));
      assert.equal(method,'POST');
      assert.equal(headers.authorization,undefined);
      assert.equal(headers.cookie,undefined);
      assert.equal(headers['x-webshop-order-token'],'order-token');
      assert.deepEqual(body,{email});
    }
    assert.ok(!(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage,document.cookie,location.href]))).includes(email));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1));
    allowed = false;
    await page.goto(url + '&stripe=return&orderRef=' + ref);
    await page.locator('.ws-order-result--paid').waitFor();
    assert.equal(await box.count(),0);
    allowed = true;
    for (override of [{orderRef:'WEB-2-20261224-FF0001'}, {payment:{method:'stripe',status:'pending'}}, {total:999}]) {
      await page.goto(url + '&stripe=return&orderRef=' + ref);
      const error = page.locator('.ws-stripe-status [role="alert"]');
      await error.waitFor();
      assert.ok((await error.innerText()).includes(ref));
      assert.equal(await box.count(),0);
      assert.equal(await page.locator('.ws-order-summary').count(),0);
    }
    // A conflict alone cannot clear a pending order or unlock a new payment.
    await page.route('**/stripe-status', route => route.fulfill({status:409,json:{error:'WEBSHOP_STRIPE_ORDER_MISMATCH'}}));
    await page.evaluate(ref=>sessionStorage.setItem('ws.pendingPay',JSON.stringify({orderRef:ref})),ref);
    override = { status:'new' };
    await page.goto(url + '&stripe=return&orderRef=' + ref);
    await page.locator('.ws-stripe-status [role="alert"]').waitFor();
    assert.equal(await page.locator('.ws-payment-retry,.ws-guest-email').count(),0);
    assert.ok(await page.evaluate(()=>sessionStorage.getItem('ws.pendingPay')));
    override = { status:'cancelled' };
    await page.goto(url + '&stripe=return&orderRef=' + ref);
    await page.locator('.ws-order-result').getByText('Annulée',{exact:true}).waitFor();
    assert.equal(await page.locator('.ws-payment-retry,.ws-guest-email').count(),0);
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('ws.pendingPay')),null);
    await page.unroute('**/stripe-status');
    for (const [state, label] of [['cancelled','Annulée'],['unpicked','Non retirée'],['picked_up','Terminée']]) {
      override = { status: state };
      await page.goto(url + '&stripe=return&orderRef=' + ref);
      await page.locator('.ws-order-result').getByText(label,{exact:true}).waitFor();
      assert.equal(await box.count(),0);
      assert.equal(await page.locator('.ws-order-result--paid').count(),0);
    }
    console.log('PASS guest confirmation',width);
  } finally { await close(); }
}
(async () => {
  const browser = await launch();
  try { for (const width of [390,1440]) await run(browser,width); }
  finally {await browser.close();}
})().catch(error=>{console.error(error);process.exit(1);});
