// « Buy X, get Y » gauge: tile label, product sheet, basket. The simulated API gives the cheapest item for free.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const serveBuild = require('./helpers/static-build.cjs');
const build = process.env.FIDELITY_BUILD || 'dist';
const prices = {11:6.9, 12:6.3, 13:6.9, 14:2.9, 15:1};
const product = (id, name, stock) => ({
  id, name, id_category:3, is_active:1, webshop_active:1, is_piece_based:1, click_and_collect:1,
  category:{id:3,name:'Bread',groups:[]}, webshop:{price_gross:String(prices[id]),allergen_codes:[],ingredients:''},
  inventory_initialized_at:'2026-01-01 00:00:00', portions:[], availability_periods:[], webshop_availability:stock == null ? {status:'not_enforced',inventory_enforced:false}
    : {status:'available',inventory_enforced:true,quantity_available:stock}
});
const products = [product(11,'Apricot'), product(12,'Cherry'), product(13,'Cheese',1), product(14,'Cougnou'), product(15,'Plain')];
const offers = [{id:2,name:'4 + 1',need:4,ids:[11,12,13]}, {id:24,name:'Cougnou 4+1',need:4,ids:[14]}];
const money = n => n.toFixed(2);
function quote(body, state) {
  const groups = body.products.filter(line => line.promotion_group);
  if (groups.some(line => !offers.find(o => o.id === line.promotion_id)?.ids.includes(line.id_product))) return null;
  const lines = body.products.map(line => ({...line, off:0, free:0}));
  const applied = [];
  for (const offer of state.offers ? offers : []) {
    const mine = lines.filter(line => !line.promotion_group && offer.ids.includes(line.id_product));
    const units = mine.flatMap(line => Array(line.quantity).fill(line)).sort((a, b) => prices[a.id_product] - prices[b.id_product]);
    const times = Math.floor(units.length / 5);
    let off = 0;
    for (const line of units.slice(0, times)) { line.off += prices[line.id_product]; line.free += 1; off += prices[line.id_product]; }
    if (times) applied.push({id_promotion:offer.id,source:'AUTOMATIC',display_name:offer.name,promotion_type:'BUY_X_GET_Y',applications_count:times,discount_total:money(off),
      promotion_snapshot:{is_repeatable:true},items:mine.filter(l => l.off).map(l => ({line_key:l.line_key})),protected_line_quantities:Object.fromEntries(mine.map(l => [l.line_key,String(l.quantity)]))});
  }
  const gross = lines.reduce((sum, l) => sum + prices[l.id_product] * l.quantity, 0), off = lines.reduce((sum, l) => sum + l.off, 0);
  return {items:lines.map(l => ({line_key:l.line_key,id_product:l.id_product,quantity:l.quantity,unit_gross_price:money(prices[l.id_product]),item_discount_value:money(l.off),free_quantity:l.free.toFixed(8),
    total_gross_value_before_discount:money(prices[l.id_product]*l.quantity),total_gross_value_after_discount:money(prices[l.id_product]*l.quantity-l.off)})),
    totals:{gross_before_discount:money(gross),discount:money(off),gross_after_discount:money(gross-off),tax_after_discount:'0.00'},applied_promotions:applied,
    promotion_suggestions:state.offers && body.promotion_preview_line_key ? offers.map(o => ({id_promotion:o.id,name:o.name,promotion_type:'BUY_X_GET_Y',is_available:true,discount_total:'6.90',
      trigger:{quantity:4,quantity_unit:'ITEM'},reward:{delivery_mode:'IMMEDIATE',type:'FREE',quantity:1,value:null},
      items:[{id_product:o.ids[0],id_product_portion:null,product_name:'x',role:'trigger_and_reward',quantity:'5',trigger_quantity:'4',reward_quantity:'1'}],
      reward_options:o.ids.map(id => ({id_product:id,id_product_portion:null,quantity:'1',additional_cost_gross:'0.00'}))})) : []};
}
async function run(browser, width, expiry = false) {
  const context = await browser.newContext({viewport:{width,height:900},isMobile:width<600,hasTouch:width<600,serviceWorkers:'block'});
  const page = await context.newPage();
  const errors = [], sent = [], state = {offers:true};
  page.setDefaultTimeout(7500);
  page.on('pageerror', e => errors.push(e.message));
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'webshop.test') return serveBuild(route, build);
    if (url.hostname !== 'api.example.invalid') return route.abort();
    let data = [];
    if (url.pathname.endsWith('/shops')) data = [{id:2,name:'Shop A',default_lang:'fr',languages:'fr,nl,pl',collect_enabled:1}];
    else if (url.pathname.endsWith('/products/available')) data = products;
    else if (url.pathname.endsWith('/config')) data = {fidelityTabEnabled:false};
    else if (url.pathname.endsWith('/privacy-config')) data = {schemaVersion:1,scope:'atelierby',policyVersion:'test',consentMode:'basic',choiceLifetimeMonths:6,status:'ready',policies:{},integrations:{}};
    else if (url.pathname.endsWith('/cart/quote')) {
      const body = route.request().postDataJSON(); sent.push(body);
      while (state.hold && body.products.some(line => String(line.line_key).startsWith('web-gauge-'))) await new Promise(ok => setTimeout(ok, 50));
      if (state.previewGate && body.promotion_preview_line_key) await state.previewGate;
      if (state.cartGate && !body.promotion_preview_line_key) await state.cartGate;
      if ((state.previewUnavailable && body.promotion_preview_line_key) || (state.unavailable && !body.promotion_preview_line_key)) {
        return route.fulfill({ status:503, json:{description:'SERVICE_UNAVAILABLE'} });
      }
      data = quote(body, state);
      if (expiry && data?.applied_promotions.length && body.promotion_preview_line_key) {
        data.server_time = '2026-12-30T12:00:00Z';
        data.next_recalculation_at = '2026-12-30T12:00:02Z';
      }
      if (!data) return route.fulfill({status:422,json:{status:'error',description:'WEBSHOP_PROMOTION_GROUP_INCOMPLETE'}});
    }
    return route.fulfill({json:data});
  });
  const text = async locator => (await locator.innerText()).replace(/[\s\u00a0\u202f]+/g, ' ').trim();
  const has = (selector, value) => page.waitForFunction(([s, v]) => [...document.querySelectorAll(s)].some(n => n.offsetParent && n.innerText.replace(/[\s\u00a0\u202f]+/g, ' ').trim() === v), [selector, value]);
  const card = name => page.locator('.ws-card:not(.ws-category-card)', {hasText:name}).first();
  const tile = name => page.locator('.pdm .ws-gauge__products li', {hasText:name});
  const cart = async () => { if (width < 1024) { await page.locator('.ws-tabbar button', {hasText:'Panier'}).click(); await page.waitForTimeout(400); } };
  const basket = page.locator('.ws-basket:visible').last();
  try {
    await page.goto('https://webshop.test/?shop=2');
    await page.getByRole('button',{name:'Compris',exact:true}).click();
    await page.locator('.ws-cats button',{hasText:'Bread'}).first().click();
    // 1. The tile keeps the name, the price, the allergens and the portions icon: the offer is in the sheet.
    await card('Apricot').waitFor();
    // 2. The sheet: add, remove, complete.
    await card('Apricot').locator('.ws-card__name').click();
    await has('.pdm .ws-gauge__head span', '1/5');
    if (expiry) {
      // The cart is empty. The preview itself must schedule a refresh.
      await page.locator('.pdm-qty__btn').last().click({clickCount:4});
      await has('.pdm .pdm-cta__total', '27,60 €');
      state.previewUnavailable = true;
      await page.locator('.pdm-qty__btn').last().click();
      const retry = page.locator('.pdm-foot [role=alert] button');
      await retry.waitFor();
      assert.equal(await page.locator('.pdm .ws-gauge').count(), 0);
      await has('.pdm .pdm-cta__total', '41,40 €');
      state.previewUnavailable = false;
      await retry.click();
      await has('.pdm .pdm-cta__total', '34,50 €');
      await retry.waitFor({state:'detached'});
      state.offers = false;
      const refreshed = page.waitForResponse(response => {
        const req = response.request();
        return req.url().endsWith('/cart/quote') && req.postDataJSON()?.promotion_preview_line_key?.startsWith('web-promotion-preview-');
      });
      await page.locator('.pdm .ws-gauge').waitFor({state:'detached'});
      await has('.pdm .pdm-cta__total', '41,40 €');
      await page.waitForFunction(() => !document.querySelector('.pdm-promotion'));
      assert.ok((await refreshed).ok());
      assert.deepEqual(errors, []);
      return;
    }
    assert.doesNotMatch(await text(card('Apricot')), /offert/);
    assert.equal(await page.locator('.pdm-promotion').count(), 0, 'the old card is replaced');
    assert.equal(await page.locator('.pdm .ws-gauge__products li').count(), 2, 'the open product is not repeated');
    assert.match(await text(tile('Cherry')), /6,30 €/);
    assert.doesNotMatch(await text(tile('Cheese')), /€/);
    await tile('Cheese').locator('.ws-gauge__tile').click();
    assert.ok(await tile('Cheese').locator('.ws-gauge__tile').isDisabled(), 'never past the stock');
    await tile('Cherry').locator('.ws-gauge__tile').click();
    await tile('Cherry').locator('.ws-gauge__tile').click();
    await has('.pdm .ws-gauge__head span', '4/5');
    await has('.pdm .pdm-cta__total', '26,40 €');
    await tile('Cherry').locator('.ws-gauge__less').click();
    await has('.pdm .ws-gauge__head span', '3/5');
    await tile('Cherry').locator('.ws-gauge__tile').click();
    await page.locator('.pdm-qty__btn').last().click();
    await has('.pdm .ws-gauge__head span', '−6,30 €');
    await has('.pdm .pdm-cta__total', '27,00 €');
    assert.equal(await page.locator('.pdm .ws-gauge__gift.is-on').count(), 1);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no page overflow');
    await page.locator('.pdm .ws-gauge__products').evaluate(n => n.scrollIntoView({block:'center'}));
    // Same count, different composition. No discount until the API prices this selection.
    let release;
    state.previewGate = new Promise(resolve => { release = resolve; });
    try {
      await tile('Cherry').locator('.ws-gauge__less').click();
      await page.locator('.pdm-qty__btn').last().click();
      assert.equal(await text(page.locator('.pdm .pdm-cta__total')), '33,90 €');
      assert.doesNotMatch(await text(page.locator('.pdm .ws-gauge__head')), /−6,30/);
    } finally { release(); }
    await has('.pdm .pdm-cta__total', '27,60 €');
    // back to 3 products, then to the basket
    await page.locator('.pdm-qty__btn').first().click();
    await tile('Cherry').locator('.ws-gauge__less').click();
    await has('.pdm .ws-gauge__head span', '3/5');
    await page.locator('.pdm-cta').click();
    await page.locator('.pdm').waitFor({state:'detached'});
    // 3. The basket completes the offer.
    await cart();
    await has('.ws-basket .ws-gauge__head span', '3/5');
    assert.equal(await basket.locator('.ws-line').count(), 2);
    assert.ok(await basket.locator('.ws-gauge__products li',{hasText:'Cheese'}).locator('.ws-gauge__tile').isDisabled(), 'sold out in the basket');
    const add = name => basket.locator('.ws-gauge__products li',{hasText:name}).locator('.ws-gauge__tile').click();
    state.unavailable = true;
    await add('Cherry');
    await basket.locator('[role=alert]').waitFor();
    assert.ok(await basket.locator('.ws-cta').isDisabled());
    state.unavailable = false;
    await basket.locator('[role=alert] button').click();
    await has('.ws-basket .ws-basket__total-amount', '27,00 €');
    await has('.ws-basket .ws-gauge__head span', '4/5');
    assert.equal(await basket.locator('.ws-line').count(), 3);
    await add('Cherry');
    await basket.locator('.ws-gauge').waitFor({state:'detached'});
    // The free cherry gets its own line; the promotion is not repeated above the total.
    await has('.ws-basket .ws-line--gift .ws-line__price--free', 'Offert');
    assert.equal(await basket.locator('.ws-line:not(.ws-line--gift)').count(), 3, 'the same line grows');
    assert.equal(await basket.locator('.ws-basket__row--promo').count(), 0);
    await has('.ws-basket .ws-basket__total-amount', '27,00 €');
    const last = sent.at(-1);
    assert.ok(last.products.every(line => !line.promotion_group), 'ordinary lines: the API applies the offer');
    // While repricing, a previous gift must not reduce the displayed paid quantity.
    state.cartGate = new Promise(resolve => { release = resolve; });
    try {
      await basket.locator('.ws-line', {hasText:'Apricot'}).locator('.ws-line__stepper button').first().click();
      await has('.ws-basket .ws-gauge__head span', '4/5');
      assert.equal(await basket.locator('.ws-line--gift').count(), 0);
      assert.equal(await text(basket.locator('.ws-line', {hasText:'Cherry'}).locator('.ws-line__stepper span')), '2');
    } finally { release(); }
    await has('.ws-basket .ws-basket__total-amount', '26,40 €');
    await add('Apricot');
    await has('.ws-basket .ws-line--gift .ws-line__price--free', 'Offert');
    // Two single cherries: the free one alone on its line reads « Offert ».
    await basket.locator('.ws-line',{hasText:'Cherry'}).getByRole('button',{name:'−'}).or(basket.locator('.ws-line',{hasText:'Cherry'}).locator('.ws-line__stepper button').first()).first().click();
    await has('.ws-basket .ws-gauge__head span', '4/5');
    await add('Apricot');
    await has('.ws-basket .ws-line__price--free', 'Offert');
    // The offer survives a reload, like the other promotions, with its pickup day.
    const later = await page.evaluate(() => {
      const storage = window.WSSessionStorage, day = new Date();
      const saved = JSON.parse(storage.getItem('ws.promotionBasket'));
      if (saved.date !== window.WSAvailability.isoOf(day)) throw new Error('day not saved: ' + saved.date);
      day.setDate(day.getDate() + 3);
      storage.setItem('ws.promotionBasket', JSON.stringify({...saved, date: window.WSAvailability.isoOf(day)}));
      return window.WSAvailability.isoOf(day);
    });
    const before = sent.length;
    await page.reload();
    await card('Apricot').waitFor();
    if (width < 1024) { await cart(); await has('.ws-basket .ws-line__price--free', 'Offert'); await page.goBack(); await page.waitForTimeout(400); }
    else await has('.ws-basket .ws-line__price--free', 'Offert');
    assert.ok(sent.length > before && sent.slice(before).every(quote => quote.delivery_date === later), 'the day does not slip back to today');
    // 4. One product only: the gift fills the offer in one tap; units in the basket count.
    await card('Cougnou').locator('.ws-card__name').click();
    await has('.pdm .ws-gauge__head span', '1/5');
    assert.equal(await page.locator('.pdm .ws-gauge__products').count(), 0);
    await page.locator('.pdm button.ws-gauge__gift').click();
    assert.equal(await text(page.locator('.pdm-qty__val')), '5');
    await has('.pdm .ws-gauge__head span', '−2,90 €');
    await has('.pdm .pdm-cta__total', '11,60 €');
    // 5. Leaving the sheet forgets the choice.
    await page.locator('.pdm-close').click();
    await page.locator('.pdm').waitFor({state:'detached'});
    await card('Plain').locator('.ws-card__name').click();
    await page.locator('.pdm-cta').waitFor();
    assert.equal(await page.locator('.pdm .ws-gauge').count(), 0);
    // 6. The gauge arrives after the customer chose the usual card: the choice stays.
    state.hold = true;
    await page.reload();
    await card('Cougnou').locator('.ws-card__name').click();
    await page.locator('.pdm-promotion button').first().click();
    const chosen = await text(page.locator('.pdm-cta'));
    const loaded = page.waitForResponse(r => (r.request().postData() || '').includes('web-gauge-'));
    state.hold = false;
    await loaded;
    await page.waitForTimeout(1000);
    assert.equal(await text(page.locator('.pdm-cta')), chosen);
    assert.equal(await page.locator('.pdm .ws-gauge').count(), 0);
    assert.deepEqual(errors, []);
  } catch (error) {
    if (process.env.SHOT) await page.screenshot({path:`${process.env.SHOT}/gauge-${width}.png`});
    throw error;
  } finally { await context.close(); }
}
(async () => {
  const browser = await chromium.launch({headless:true,args:['--no-sandbox']});
  try { await run(browser, 1440, true); await Promise.all([390, 1440].map(width => run(browser, width))); console.log('PASS promotion gauge'); }
  finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
