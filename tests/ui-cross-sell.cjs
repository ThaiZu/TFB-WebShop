const assert = require('node:assert/strict');
const {launch, shop} = require('./helpers/guest-store.cjs');

async function run(browser, width) {
  const {page,errors,calls,requests,cart,next,openCart,chooseSlot,submitContact,screenshot,close} =
    await shop(browser,{width,lang:'nl',recommend:true});
  try {
    await page.locator('.ws-card .ws-add').first().click();
    const sheet=page.locator('.pdm-scroll');
    const names=parent=>parent.locator('.ws-xsell__n').allTextContents();
    const pick=(parent,name)=>parent.locator('.ws-xsell__i').filter({hasText:name}).getByRole('button');
    await pick(sheet,'Cola').waitFor();
    assert.deepEqual(await names(sheet),['Cola','Cookie']);
    const lookup=requests('/cross-sell').find(c=>c.body.placement==='product');
    assert.deepEqual(lookup.body,{shopId:2,mode:'collect',date:lookup.body.date,time:null,placement:'product',productIds:[11]});
    assert.match(lookup.body.date,/^\d{4}-\d{2}-\d{2}$/);
    const total=page.locator('.pdm-cta__total');
    await pick(sheet,'Cookie').press('Enter');
    assert.match(await total.innerText(),/13,00/);
    const dietary=sheet.locator('.ws-diet');
    await dietary.locator('summary').click();
    await dietary.locator('.ws-diet__options > label input').last().check();
    await dietary.locator('fieldset input').nth(2).check();
    assert.deepEqual(await names(sheet),['Cola','Menu']);
    assert.match(await total.innerText(),/10,00/);
    await dietary.locator('.ws-linkbtn').click();
    assert.equal(requests('/cross-sell').length,1);
    await pick(sheet,'Cola').click();
    assert.match(await total.innerText(),/12,00/);
    await screenshot('extras');
    await page.locator('.pdm-cta').click();
    await page.locator('.pdm-cta').waitFor({state:'detached'});
    await openCart();
    assert.equal(await cart.locator('.ws-line').count(),2);
    await pick(cart,'Cookie').waitFor();
    assert.deepEqual(await names(cart),['Cookie','Pomme']);
    assert.deepEqual(requests('/cross-sell').find(c=>c.body.placement==='cart').body.productIds,[11,12]);
    await pick(cart,'Cookie').click();
    await pick(cart,'Menu').waitFor();
    await screenshot('basket');
    await pick(cart,'Menu').click();
    await page.locator('.pdm-title').filter({hasText:'Menu'}).waitFor();
    assert.equal(requests('/cross-sell/stat').filter(c=>c.body.event==='add').length,2);
    await page.locator('.pdm-cta').click();
    await page.locator('.pdm-cta').waitFor({state:'detached'});
    await openCart();
    assert.equal(await cart.locator('.ws-line').count(),4);
    await cart.locator('.ws-cta').click();
    await chooseSlot();
    await submitContact();
    await next.click();
    await page.locator('.ws-recover').waitFor();
    const order=requests('/webshop/orders')[0].body;
    assert.deepEqual(order.basket.map(line=>[line.productId,line.cross_sell_rule_id]),[[11,undefined],[12,99],[13,99],[15,99]]);
    const stats=requests('/cross-sell/stat').map(call=>call.body);
    assert.deepEqual(stats.filter(s=>s.event==='add').map(s=>s.productId),[12,13,15]);
    assert.ok(stats.some(s=>s.event==='impression'&&s.productId===12));
    assert.ok(stats.every(s=>s.shopId===2 && s.ruleId===99 && s.date===lookup.body.date));
    assert.doesNotMatch(JSON.stringify(calls.map(c=>c.body)),/dietary|pregnan|allerg|eggs/i);
    console.log('PASS cross-sell',width);
  } catch(e) {
    await screenshot('failure-xsell');
    console.error(errors,await page.getByRole('alert').allTextContents(),calls.map(c=>c.path));
    throw e;
  } finally {await close();}
}
async function configure(browser,width) {
  const {page,requests,cart,next,openCart,chooseSlot,submitContact,screenshot,close} =
    await shop(browser,{width,lang:'fr',recommend:true,noteProducts:[11,15]});
  try {
    await page.locator('.ws-card .ws-add').first().click();
    const sheet=page.locator('.pdm-scroll');
    const pick=name=>sheet.locator('.ws-xsell__i').filter({hasText:name}).getByRole('button');
    const note=sheet.locator('.pdm-note');
    const openNote=()=>sheet.locator('.pdm-fold').filter({has:page.locator('.pdm-note')}).locator('summary').click();
    const diet=sheet.locator('.ws-diet');
    await diet.locator('summary').click();
    await diet.locator('.ws-diet__options > label input').last().check();
    await diet.locator('fieldset input').nth(2).check();
    await openNote();
    await note.fill('Sans sel');
    await pick('Cola').click();
    await pick('Menu').click();
    assert.equal(await note.inputValue(),'Sans sel');
    assert.match(await sheet.locator('.ws-configure-next').innerText(),/Brioche.*Menu/);
    assert.equal(await cart.locator('.ws-line').count(),0);
    await screenshot('configure');
    await page.locator('.pdm-cta').click();
    await page.locator('.pdm-title').filter({hasText:'Menu'}).waitFor();
    assert.equal(await note.inputValue(),'');
    await openNote();
    await note.fill('Bien chaud');
    await page.locator('.pdm-cta').click();
    await page.locator('.pdm-cta').waitFor({state:'detached'});
    await openCart();
    assert.deepEqual(await cart.locator('.ws-line__name').allTextContents(),['Brioche','Cola','Menu']);
    assert.equal(await cart.locator('.ws-line__note').first().inputValue(),'Sans sel');
    await cart.locator('.ws-cta').click();
    await chooseSlot();
    await submitContact();
    await next.click();
    await page.locator('.ws-recover').waitFor();
    const order=requests('/webshop/orders')[0].body;
    assert.deepEqual(order.basket.map(line=>[line.productId,line.note,line.cross_sell_rule_id]),
      [[11,'Sans sel',undefined],[12,null,99],[15,'Bien chaud',99]]);
    const date=requests('/cross-sell')[0].body.date;
    const adds=requests('/cross-sell/stat').filter(s=>s.body.event==='add');
    assert.deepEqual(adds.map(s=>[s.body.productId,s.body.date]),[[12,date],[15,date]]);
    console.log('PASS configurable suggestion preserves base and notes',width);
  } finally {await close();}
}

async function offer(browser,width) {
  // Cola has no allergen of its own; the selected offer adds Brioche, which contains eggs.
  const {page,close}=await shop(browser,{width,lang:'fr',promotion:true});
  try {
    await page.locator('.ws-card').filter({hasText:'Cola'}).locator('.ws-add').click();
    const diet=page.locator('.pdm-scroll .ws-diet');
    await diet.locator('summary').click();
    await diet.locator('.ws-diet__options > label input').last().check();
    await diet.locator('fieldset input').nth(2).check();
    const alert=page.locator('.pdm-scroll .ws-diet-alert');
    assert.equal(await alert.count(),0);
    await page.locator('.pdm-promotion__card').click();
    await alert.getByText(/Œufs/).waitFor();
    console.log('PASS offer allergens reach a product without its own',width);
  } finally {await close();}
}

(async()=>{
  const browser=await launch();
  try {for(const width of [390,1440]) {await configure(browser,width);await run(browser,width);await offer(browser,width);}}
  finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
