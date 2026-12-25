/* « + » on a product card: straight to the basket, or the sheet when there is something to choose. « i » always opens the sheet. */
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const serveBuild = require('./helpers/static-build.cjs');
const build = process.env.FIDELITY_BUILD || 'dist';
const quarter = {id:5,portion_type:'ONE_QUARTER',shop_price_gross:'7.00',is_active:1,is_ready_for_sale:1};
const products = [[1,'Pain'],[2,'Croissant'],[3,'Bagel',{has_menu_options:1}],[4,'Tarte',{portions:[quarter]}],[5,'Brioche',{},['ALLERGEN_EGG']],[6,'Dernier',{webshop_availability:{status:'available',inventory_enforced:true,quantity_available:'1'}}]]
  .map(([id,name,more,allergens = []]) => ({id,name,id_category:3,is_active:1,webshop_active:1,is_piece_based:1,click_and_collect:1,office_delivery:1,
    category:{id:3,name:'Pains',groups:[]},webshop:{price_gross:'4.10',allergen_codes:allergens,ingredients:''},portions:[],availability_periods:[],
    inventory_initialized_at:'2026-01-01',webshop_availability:{status:'not_enforced',inventory_enforced:false},...more}));
const offer = {id_promotion:2,name:'4 + 1',promotion_type:'BUY_X_GET_Y',is_available:true,trigger:{quantity:4,quantity_unit:'ITEM'},reward:{delivery_mode:'IMMEDIATE',type:'FREE',quantity:1},
  items:[{id_product:2,id_product_portion:null,quantity:5}],reward_options:[{id_product:2,id_product_portion:null,product_portion_type:'WHOLE'}]};

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  for (const width of [390, 1280]) {
    const context = await browser.newContext({viewport:{width,height:900},isMobile:width<600,hasTouch:width<600,serviceWorkers:'block'});
    const page = await context.newPage(), errors = [], sent = [];
    page.setDefaultTimeout(8000); page.on('pageerror', e => errors.push(e.message));
    await context.addInitScript(() => sessionStorage.setItem('ws.session.v1:ws.lang', JSON.stringify({value:'fr',createdAt:Date.now(),expiresAt:Date.now()+43200000})));
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.hostname === 'webshop.test') return serveBuild(route, build);
      if (url.hostname !== 'api.example.invalid') return route.abort();
      let data = [];
      if (url.pathname.endsWith('/shops')) data = [{id:2,name:'Corbais',street:'grand route',street_num:'20',zip:'1325',city:'Corbais',default_lang:'fr',languages:'fr,nl,pl',collect_enabled:1,delivery_enabled:1}];
      else if (url.pathname.endsWith('/products/available')) data = products;
      else if (url.pathname.endsWith('/config')) data = {fidelityTabEnabled:false};
      else if (url.pathname.endsWith('/privacy-config')) data = {schemaVersion:1,scope:'atelierby',policyVersion:'test',consentMode:'basic',choiceLifetimeMonths:6,status:'ready',policies:{},integrations:{}};
      else if (url.pathname.endsWith('/cart/quote')) {
        const body = route.request().postDataJSON(), gross = body.products.reduce((sum, l) => sum + 4.1 * l.quantity, 0).toFixed(2);
        if (!body.promotion_preview_line_key) sent.push(body.products);
        data = {items:body.products.map(l => ({...l,unit_gross_price:'4.10',item_discount_value:'0.00',total_gross_value_after_discount:(4.1 * l.quantity).toFixed(2)})),
          totals:{gross_before_discount:gross,gross_after_discount:gross,discount:'0.00',tax_after_discount:'0.00'},applied_promotions:[],promotion_suggestions:[offer]};
      }
      return route.fulfill({json:data});
    });
    await page.goto('https://webshop.test/?shop=2&category=all');
    await page.getByRole('button',{name:'Compris',exact:true}).click();
    const card = name => page.locator('.ws-card:not(.ws-category-card)', {hasText:name}), add = name => card(name).locator('.ws-add'), info = name => card(name).locator('.ws-card__info');
    const sheet = page.locator('.pdm'), opened = async name => { await sheet.locator('.pdm-title', {hasText:name}).waitFor(); await page.locator('.pdm-close').click(); await sheet.waitFor({state:'detached'}); };
    await add('Pain').waitFor();
    await info('Croissant').waitFor({state:'detached'}); // the offer is known a moment after the page
    for (const name of ['Pain','Brioche','Dernier']) assert.equal(await info(name).count(), 1, name);
    if (process.env.SHOTS) await page.screenshot({path:`${process.env.SHOTS}/avant-${width}.png`});

    // Drawn small, touched large, nothing over the price.
    const box = await add('Pain').boundingBox(), i = await info('Pain').boundingBox(), price = await card('Pain').locator('.ws-card__price').boundingBox();
    assert.ok(box.width === box.height && box.width >= 30 && box.width <= 40, JSON.stringify(box));
    assert.ok(parseFloat(await add('Pain').evaluate(n => getComputedStyle(n, '::after').height)) >= 40, 'the tap area is larger than the drawing');
    assert.ok(price.x + price.width <= i.x && i.x + i.width <= box.x, 'price, i, +');
    assert.ok(Math.abs(box.y + box.height / 2 - price.y - price.height / 2) < 2, 'on the line of the price');

    // Nothing to choose: three taps, one line of three.
    for (let n = 1; n <= 3; n++) { await add('Pain').click(); await add('Pain').getByText(String(n), {exact:true}).waitFor(); }
    assert.equal(await sheet.count(), 0);
    assert.equal(await add('Pain').getAttribute('aria-label'), 'Ajouter Pain (3)');
    await page.waitForTimeout(1200);
    assert.deepEqual(sent.at(-1).map(l => [l.id_product, Number(l.quantity)]), [[1, 3]]);
    // « i » and the card itself open the sheet.
    await info('Pain').click(); await opened('Pain');
    await card('Pain').locator('.ws-card__name').click(); await opened('Pain');
    // Menu, portions, offer: the sheet first.
    for (const name of ['Bagel','Tarte','Croissant']) { assert.equal(await info(name).count(), 0, name); await add(name).click(); await opened(name); }
    // The last one in stock.
    await add('Dernier').click();
    await page.waitForFunction(() => [...document.querySelectorAll('.ws-card')].find(n => n.innerText.includes('Dernier')).querySelector('.ws-add').disabled);
    // A marked allergen brings the sheet back.
    await page.locator('.ws-nav__allergens-btn').click();
    await page.locator('.al-card',{hasText:'Œufs'}).click(); await page.locator('.al-actions__go').click();
    await page.locator('.al-modal').waitFor({state:'detached'});
    await add('Brioche').click(); await opened('Brioche');
    if (process.env.SHOTS) await page.screenshot({path:`${process.env.SHOTS}/apres-${width}.png`});
    if (width < 1024) await page.locator('.ws-tabbar__btn--cart').click();
    assert.equal(await page.locator('.ws-basket:visible .ws-line').count(), 2);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors, []);
    await context.close();
    console.log('PASS quick add', width);
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
