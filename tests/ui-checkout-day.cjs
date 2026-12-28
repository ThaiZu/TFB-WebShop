// The checkout closes when its basket is emptied (day or shop changed), stays open while
// products are left, and never hides an order whose answer was lost.
const assert = require('node:assert/strict');
const {launch, shop} = require('./helpers/guest-store.cjs');

async function open(browser, options) {
  const store = await shop(browser,{noteProducts:[],...options});
  const {page,requests,cart,openCart} = store;
  const add = async name => {
    await page.locator('.ws-card').filter({hasText:name}).locator('.ws-card__name').click();
    await page.locator('.pdm-cta').click();
    await page.locator('.pdm-cta').waitFor({state:'detached'});
  };
  const order = async () => {
    await openCart();
    await cart.locator('.ws-cta').click();
    await page.locator('.ws-slot').first().waitFor();
  };
  await add('Brioche');
  await add('Pomme');
  await order();
  return {...store,add,order,checkout:page.locator('.ws-checkout'),notice:page.locator('.ws-toast--notice'),
    quoted:() => requests('/cart/quote').map(call=>call.body).filter(body=>!body.promotion_preview_line_key).at(-1).products.map(line=>line.id_product)};
}

async function dayInCheckout(browser, width, todayOnly) {
  const {page,requests,checkout,notice,quoted,add,order,chooseSlot,screenshot,close} = await open(browser,{width,todayOnly});
  await checkout.locator('.ws-dayrow__change').click();
  await checkout.locator('.ws-daytile').nth(1).click();
  await notice.waitFor();
  const emptied = todayOnly.length === 2;
  if (emptied) {
    await checkout.waitFor({state:'detached'});
    assert.match(await notice.innerText(),/Votre panier est vide\./);
    await screenshot('day-empty');
    await notice.locator('.ws-toast__close').click();
    // The shop is usable at once, for the day that was picked.
    await add('Orange');
    await order();
  }
  await screenshot('day-kept');
  await chooseSlot();
  await page.locator('.ws-quick').waitFor();
  assert.deepEqual(quoted(),[emptied ? 16 : 14]);
  assert.equal(requests('/webshop/orders').length,0);
  await close();
  console.log('PASS day changed in the checkout',width,emptied ? 'nothing left' : 'one product left');
}

async function shopInHeader(browser) {
  const {page,checkout,cart,close} = await open(browser,{width:1440,shops:['Shop A','Shop B']});
  await page.locator('.ws-nav__shopchip').click();
  await page.locator('.ws-shopcard').filter({hasText:'Shop B'}).click();
  await page.locator('[aria-labelledby=ws-shop-change-title] .ws-cta').click();
  await checkout.waitFor({state:'detached'});
  assert.match(await cart.innerText(),/Votre panier est vide/);
  await close();
  console.log('PASS shop changed beside the checkout');
}

async function lostOrder(browser) {
  const {page,requests,next,checkout,notice,chooseSlot,submitContact,screenshot,close} = await open(browser,{width:1440,lost:true,todayOnly:[11,14]});
  await chooseSlot();
  await submitContact();
  await next.click();
  const retry = checkout.locator('.ws-btn:enabled');
  await retry.waitFor();
  await page.locator('.ws-nav__date').click();
  await page.locator('.ws-datepop .ws-daytile').nth(1).click();
  await notice.waitFor();
  await screenshot('day-lost-order');
  await retry.click();
  await page.locator('.ws-recover').waitFor();
  const orders = requests('/webshop/orders');
  assert.equal(orders.length,2);
  assert.deepEqual(orders[1].body,orders[0].body);
  await close();
  console.log('PASS an order without an answer keeps its screen');
}

(async()=>{
  const browser = await launch();
  try {
    // Three pages at a time: six at once starve each other on a busy machine.
    for (const group of [
      [()=>dayInCheckout(browser,390,[11]),()=>dayInCheckout(browser,390,[11,14]),()=>shopInHeader(browser)],
      [()=>dayInCheckout(browser,1440,[11]),()=>dayInCheckout(browser,1440,[11,14]),()=>lostOrder(browser)],
    ]) await Promise.all(group.map(start=>start()));
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
