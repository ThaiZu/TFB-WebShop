// « One whole cake in any portions, then a quarter for free »: the offer as the live shops set it up.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const serveBuild = require('./helpers/static-build.cjs');
const build = process.env.FIDELITY_BUILD || 'dist';
const cakes = [{id:11,name:'Apricot',price:22.5,half:12.9,quarter:6.9}, {id:12,name:'Cherry',price:20,half:11.9,quarter:6.3}, {id:13,name:'Flan',price:29.9}];
const portion = (id, portion_type, price) => ({id,portion_type,is_active:1,is_ready_for_sale:1,shop_price_gross:price.toFixed(2)});
const products = cakes.map(cake => ({id:cake.id,name:cake.name,id_category:3,is_active:1,webshop_active:1,is_piece_based:1,click_and_collect:1,
  category:{id:3,name:'Cakes',groups:[]},webshop:{price_gross:cake.price.toFixed(2),allergen_codes:[],ingredients:''},availability_periods:[],
  portions:cake.half ? [portion(cake.id*10+2,'ONE_HALF',cake.half),portion(cake.id*10+4,'ONE_QUARTER',cake.quarter)] : [],webshop_availability:{status:'not_enforced',inventory_enforced:false}}));
const money = n => n.toFixed(2);
const cakeOf = line => cakes.find(cake => cake.id === line.id_product);
const part = line => line.id_product_portion == null ? 4 : line.id_product_portion % 10 === 2 ? 2 : 1;
const priceOf = line => ({4:cakeOf(line).price,2:cakeOf(line).half,1:cakeOf(line).quarter})[part(line)];

function quote(body) {
  const lines = body.products.map(line => ({...line,off:0}));
  const quarters = lines.filter(line => part(line) === 1).flatMap(line => Array(line.quantity).fill(line)).sort((a,b) => priceOf(a) - priceOf(b));
  const times = Math.min(quarters.length, Math.floor(lines.reduce((sum,line) => sum + part(line) * line.quantity, 0) / 5));
  for (const line of quarters.slice(0,times)) line.off += priceOf(line);
  const off = lines.reduce((sum,line) => sum + line.off, 0), gross = lines.reduce((sum,line) => sum + priceOf(line) * line.quantity, 0);
  const asked = lines.find(line => line.line_key === body.promotion_preview_line_key);
  return {items:lines.map(line => ({line_key:line.line_key,id_product:line.id_product,quantity:line.quantity,unit_gross_price:money(priceOf(line)),item_discount_value:money(line.off),
    total_gross_value_before_discount:money(priceOf(line)*line.quantity),total_gross_value_after_discount:money(priceOf(line)*line.quantity-line.off)})),
    totals:{gross_before_discount:money(gross),discount:money(off),gross_after_discount:money(gross-off),tax_after_discount:'0.00'},
    applied_promotions:times ? [{id_promotion:2,source:'AUTOMATIC',display_name:'4 Quarters + 1',promotion_type:'BUY_X_GET_Y',applications_count:times,discount_total:money(off),promotion_snapshot:{is_repeatable:true},
      protected_line_quantities:Object.fromEntries(lines.map(line => [line.line_key,String(line.quantity)]))}] : [],
    promotion_suggestions:asked ? [{id_promotion:2,name:'4 Quarters + 1',promotion_type:'BUY_X_GET_Y',is_available:true,discount_total:'6.90',
      trigger:{quantity:1,quantity_unit:'PIECE_FRACTION',any_portion:true},reward:{delivery_mode:'IMMEDIATE',type:'FREE',quantity:1,value:null},
      items:[{id_product:asked.id_product,id_product_portion:asked.id_product_portion ?? null,product_name:'x',role:'trigger',quantity:'1'},{id_product:asked.id_product,id_product_portion:asked.id_product*10+4,product_portion_type:'ONE_QUARTER',product_name:'x',role:'reward',quantity:'1'}],
      reward_options:cakes.filter(cake => cake.quarter).map(cake => ({id_product:cake.id,id_product_portion:cake.id*10+4,product_portion_type:'ONE_QUARTER',quantity:'1',additional_cost_gross:'0.00'}))}] : []};
}

async function run(browser, width) {
  const context = await browser.newContext({viewport:{width,height:900},isMobile:width<600,hasTouch:width<600,serviceWorkers:'block'});
  const page = await context.newPage();
  const errors = [], sent = [];
  let checked;
  const held = new Promise(resolve => { checked = resolve; }); // the long check of the offers
  page.setDefaultTimeout(7500);
  page.on('pageerror', error => errors.push(error.message));
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'webshop.test') return serveBuild(route, build);
    if (url.hostname !== 'api.example.invalid') return route.abort();
    let data = [];
    if (url.pathname.endsWith('/shops')) data = [{id:2,name:'Shop A',default_lang:'fr',languages:'fr,nl,pl',collect_enabled:1}];
    else if (url.pathname.endsWith('/products/available')) data = products;
    else if (url.pathname.endsWith('/config')) data = {fidelityTabEnabled:false};
    else if (url.pathname.endsWith('/privacy-config')) data = {schemaVersion:1,scope:'atelierby',policyVersion:'test',consentMode:'basic',choiceLifetimeMonths:6,status:'ready',policies:{},integrations:{}};
    else if (url.pathname.endsWith('/cart/quote')) { const body = route.request().postDataJSON(); sent.push(body); data = quote(body);
      if (body.products.some(line => line.line_key.startsWith('web-gauge-') && line.quantity === 5)) await held; }
    return route.fulfill({json:data});
  });
  const has = (selector, value) => page.waitForFunction(([s, v]) => [...document.querySelectorAll(s)].some(n => n.offsetParent && n.innerText.replace(/[\s\u00a0\u202f]+/g, ' ').trim() === v), [selector, value]);
  const pick = index => page.locator('.pdm-seg__btn--portion').nth(index).click();
  const tile = (root, name) => root.locator('.ws-gauge__products li',{hasText:name}).locator('.ws-gauge__tile');
  const sheet = page.locator('.pdm'), basket = page.locator('.ws-basket:visible').last();
  try {
    await page.goto('https://webshop.test/?shop=2');
    await page.getByRole('button',{name:'Compris',exact:true}).click();
    await page.locator('.ws-cats button',{hasText:'Cakes'}).first().click();
    await page.locator('.ws-card:not(.ws-category-card)',{hasText:'Apricot'}).first().locator('.ws-card__name').click();
    // Every portion counts for what it is, and the long card is gone.
    for (const [index, progress] of [[2,'1/5'],[1,'2/5'],[0,'4/5']]) { await pick(index); await has('.pdm .ws-gauge__head span', progress); }
    await has('.pdm .ws-gauge__head strong', '4 + 1 offert');
    checked(); // all of this without waiting for the check
    assert.equal(await page.locator('.pdm-promotion').count(), 0, 'the old card is replaced');
    assert.equal(await sheet.locator('.ws-gauge__products li').count(), 2, 'a quarter of the open cake can be the gift');
    // A whole cake, then a quarter: the quarter is free.
    await tile(sheet,'Cherry').click();
    await has('.pdm .ws-gauge__head span', '−6,30 €');
    await has('.pdm .pdm-cta__total', '22,50 €');
    if (process.env.GUEST_SCREEN_DIR) await page.screenshot({path:`${process.env.GUEST_SCREEN_DIR}/gauge-portions-${width}.png`,animations:'disabled'});
    await page.locator('.pdm-cta').click();
    await sheet.waitFor({state:'detached'});
    if (width < 1024) await page.locator('.ws-tabbar button',{hasText:'Panier'}).click();
    await has('.ws-basket .ws-line__price--free', 'Offert');
    await has('.ws-basket .ws-basket__total-amount', '22,50 €');
    assert.equal(await basket.locator('.ws-gauge').count(), 0, 'nothing left to complete');
    // The whole cake alone: the basket offers the missing quarter again.
    await basket.locator('.ws-line',{hasText:'Cherry'}).getByRole('button',{name:/^Retirer/}).first().click();
    await has('.ws-basket .ws-gauge__head span', '4/5');
    await tile(basket,'Apricot').click();
    await has('.ws-basket .ws-line__price--free', 'Offert');
    assert.ok(sent.at(-1).products.every(line => !line.promotion_group), 'ordinary lines: the API applies the offer');
    // A cake sold only whole counts too, and has the gauge in its sheet.
    if (width < 1024) await page.goBack();
    await page.locator('.ws-card:not(.ws-category-card)',{hasText:'Flan'}).first().locator('.ws-card__name').click();
    await page.locator('.pdm-cta').waitFor();
    await has('.pdm .ws-gauge__head span', '4/5'); // the previous set's saving must not appear on the next cake
    assert.equal(await page.locator('.pdm-promotion').count(), 0);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
}
(async () => {
  const browser = await chromium.launch({headless:true,args:['--no-sandbox']});
  try { await Promise.all([390, 1440].map(width => run(browser, width))); console.log('PASS promotion gauge in portions'); }
  finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
