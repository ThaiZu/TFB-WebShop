// When the basket cannot be priced for the chosen day, the checkout says why instead of only
// greying its button.
const assert = require('node:assert/strict');
const {launch, shop} = require('./helpers/guest-store.cjs');

async function open(browser, width, quoteFault) {
  const store = await shop(browser,{width,noteProducts:[],quoteFault});
  const {page,add,openCart,cart} = store;
  await add();
  await openCart();
  await cart.locator('.ws-cta').click();
  await page.locator('.ws-slot').first().waitFor();
  const checkout = page.locator('.ws-checkout');
  const pick = async day => {
    await checkout.locator('.ws-dayrow__change').click();
    await checkout.locator('.ws-daytile').nth(day).click();
  };
  return {...store,pick,problem:checkout.locator('.ws-checkout__foot [role=alert]'),total:checkout.locator('.ws-checkout__foot-v')};
}

async function offer(browser, width) {
  const {page,next,pick,problem,total,chooseSlot,screenshot,close} = await open(browser,width,
    (body,today) => body.delivery_date!==today && 'WEBSHOP_SELECTED_PROMOTION_UNAVAILABLE');
  await pick(1);
  await problem.getByText('Une offre du panier n’est plus valable. Changez de jour ou retirez-la du panier.',{exact:true}).waitFor();
  assert.equal(await problem.getByRole('button').count(),0,'trying again cannot help');
  assert.equal(await total.innerText(),'—');
  await page.locator('.ws-slot').first().click();
  assert.equal(await next.isDisabled(),true);
  await screenshot('blocked-offer');
  await pick(0);
  await problem.waitFor({state:'detached'});
  assert.match(await total.innerText(),/10,00/);
  await chooseSlot();
  await page.locator('.ws-quick').waitFor();
  await close();
  console.log('PASS offer refused for the day',width);
}

async function offline(browser, width) {
  let cut = true;
  const {page,next,pick,problem,chooseSlot,screenshot,close} = await open(browser,width,
    (body,today) => cut && body.delivery_date!==today && 'offline');
  await pick(1);
  const retry = problem.getByRole('button',{name:'Réessayer',exact:true});
  await retry.waitFor();
  assert.equal(await next.isDisabled(),true);
  await screenshot('blocked-offline');
  cut = false;
  await retry.click();
  await problem.waitFor({state:'detached'});
  await chooseSlot();
  await page.locator('.ws-quick').waitFor();
  await close();
  console.log('PASS price request failed',width);
}

(async()=>{
  const browser = await launch();
  try {
    for (const width of [390,1440]) await Promise.all([offer(browser,width),offline(browser,width)]);
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
