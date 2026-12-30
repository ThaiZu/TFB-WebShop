/* The basket: pickup in one button, photos, free units on their own line, total and button side by side. */
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const serveBuild = require('./helpers/static-build.cjs');
const build = process.env.FIDELITY_BUILD || 'dist';
const money = n => n.toFixed(2);
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const prices = {1:16.9, 2:6.9, 3:6.9, 4:9.5};
const products = [[1,'Brésilienne'],[2,'Abricot & Rhubarbe'],[3,'Abricot & Cerise'],[4,'Menu midi']].map(([id,name]) => ({id,name,id_category:3,is_active:1,webshop_active:1,is_piece_based:1,
  click_and_collect:1,office_delivery:1,category:{id:3,name:'Tartes',groups:[]},webshop_image:{url:`https://webshop.test/photo-${id}.png`},webshop:{price_gross:'24.00',allergen_codes:[],ingredients:''},
  portions:[],availability_periods:[],webshop_availability:{status:'not_enforced',inventory_enforced:false}}));
const line = (id, name, qty, extra) => ({line:'l'+id,productId:id,name,qty,price:prices[id],options:[],portion:null,shop_id:2,promotion_gauge:true,...extra});
const tarts = () => [line(1,'Brésilienne, 1/2',1,{portion:'demi'}), line(2,'Abricot & Rhubarbe, 1/4',2,{portion:'quart'}), line(3,'Abricot & Cerise, 1/4',1,{portion:'quart'})];

// Same fields as the live quote.
function quote(body, kind) {
  const items = body.products.map(l => ({line_key:l.line_key,id_product:l.id_product,quantity:String(l.quantity),unit_gross_price:money(prices[l.id_product]),free_quantity:'0.00000000',off:0}));
  const gross = items.reduce((sum, i) => sum + prices[i.id_product] * i.quantity, 0), abricot = items.find(i => i.id_product === 2);
  const extra = {};
  const pair = body.products.filter(l => l.promotion_group === 'offer-7');
  if (pair.length === 2) extra.applied_promotions = [{id_promotion:7,source:'AUTOMATIC',display_name:'2 tartes au choix',
    items:pair.map(l => ({line_key:l.line_key}))}];
  if (kind === 'gift' && abricot?.quantity >= 2) { abricot.off = 6.9; abricot.free_quantity = '1.00000000'; }
  if (kind === 'percent') items[0].off = 3.38;
  if (kind === 'personal') { items.forEach(i => { i.off = prices[i.id_product] * i.quantity / 2; }); extra.discount_selection = {personal_discount_value:money(gross / 2),personal_discount_percent:'50'}; }
  const off = items.reduce((sum, i) => sum + i.off, 0);
  return {items:items.map(({off, ...i}) => ({...i,item_discount_value:money(off),total_gross_value_after_discount:money(prices[i.id_product] * i.quantity - off)})),
    totals:{gross_before_discount:money(gross),discount:money(off),gross_after_discount:money(gross - off),tax_after_discount:'0.00'},
    applied_promotions:kind === 'gift' && off ? [{id_promotion:2,source:'AUTOMATIC',display_name:'4 Quarts + 1 Gratuit',promotion_type:'BUY_X_GET_Y',items:[{line_key:abricot.line_key}]}] : [],
    promotion_suggestions:[], ...extra};
}

async function open(browser, width, kind, lines, office, more) {
  const context = await browser.newContext({...more,viewport:{width,height:900},isMobile:width<600,hasTouch:width<600,serviceWorkers:'block'});
  const page = await context.newPage(), errors = [];
  page.setDefaultTimeout(8000); page.on('pageerror', e => errors.push(e.message));
  await context.addInitScript(([lines, office]) => {
    if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
    const keep = (key, value) => sessionStorage.setItem('ws.session.v1:' + key, JSON.stringify({value,createdAt:Date.now(),expiresAt:Date.now()+43200000}));
    const day = new Date(); day.setDate(day.getDate() + 1);
    keep('ws.lang', 'fr'); if (office) { keep('ws_auth_token', 'test'); keep('ws_auth_refresh_token', 'test'); return; }
    keep('ws.promotionBasket', JSON.stringify({shopId:2,date:`${day.getFullYear()}-${String(day.getMonth()+1).padStart(2,'0')}-${String(day.getDate()).padStart(2,'0')}`,basket:lines}));
  }, [lines, office]);
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (/photo-\d\.png$/.test(url.pathname)) return route.fulfill({contentType:'image/png',body:pixel});
    if (url.hostname === 'webshop.test') return serveBuild(route, build);
    if (url.hostname !== 'api.example.invalid') return route.abort();
    let data = [];
    if (url.pathname.endsWith('/shops')) data = [{id:2,name:'Corbais',street:'grand route',street_num:'20',zip:'1325',city:'Corbais',default_lang:'fr',languages:'fr,nl,pl',collect_enabled:1,delivery_enabled:1}];
    else if (url.pathname.endsWith('/products/available')) data = products;
    else if (url.pathname.endsWith('/config')) data = {fidelityTabEnabled:false};
    else if (url.pathname.endsWith('/privacy-config')) data = {schemaVersion:1,scope:'atelierby',policyVersion:'test',consentMode:'basic',choiceLifetimeMonths:6,status:'ready',policies:{},integrations:{}};
    else if (url.pathname.endsWith('/cart/quote')) data = quote(route.request().postDataJSON(), kind);
    else if (office && url.pathname.endsWith('/clients/auth/me')) data = {user:{id:7,email:'client@example.invalid',firstName:'Test',lastName:'Client',phone:'0470000000',postalCode:'1000',needsPostcode:false,activationRequired:false}};
    else if (office && url.pathname.endsWith('/webshop/offices')) data = {offices:[{id:14,name:office,status:'active',offers:[]}]};
    else if (office && url.pathname.endsWith('/delivery-preference')) data = {preference:{officeId:14,siteId:8}};
    else if (office && url.pathname.endsWith('/offices/14/delivery')) data = {office:{id:14,name:office,status:'active'},sites:[{id:8,name:'Accueil',address:'Rue du Test 1',routes:[{id:4,name:'Matin'}]}]};
    else if (office && url.pathname.endsWith('/offices/14/catalog')) data = {products,office:{id:14,name:office}};
    return route.fulfill({json:data});
  });
  await page.goto('https://webshop.test/?shop=2');
  await page.getByRole('button',{name:'Compris',exact:true}).click();
  if (office) {
    await page.getByRole('tab',{name:'Livraison au bureau'}).click();
    await page.locator('.ws[data-mode="delivery"]').waitFor();
    await page.locator('.ws-card:not(.ws-category-card) .ws-add, .ws-category-card').first().waitFor();
    if (!await page.locator('.ws-card .ws-add').count()) await page.locator('.ws-category-card').first().click();
    await page.locator('.ws-card .ws-card__name').first().click(); await page.locator('.pdm-cta').click(); await page.locator('.pdm-cta').waitFor({state:'detached'});
  }
  if (width < 1024) await page.locator('.ws-tabbar__btn--cart').click();
  const basket = page.locator('.ws-basket:visible').last();
  await basket.locator('.ws-basket__total-amount', {hasText:'€'}).waitFor();
  await page.waitForTimeout(400); // the phone basket slides up
  const text = async locator => (await locator.innerText()).replace(/[\s\u00a0\u202f]+/g, ' ').trim();
  const shot = name => process.env.SHOTS ? (width < 600 ? page : basket).screenshot({path:`${process.env.SHOTS}/${name}-${width}.png`}) : null;
  const done = async () => {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing is wider than the screen');
    assert.deepEqual(errors, []); await context.close();
  };
  return {page, basket, text, shot, done};
}

async function giftBasket(browser, width) {
  const {page, basket, text, shot, done} = await open(browser, width, 'gift', tarts());
  const lines = basket.locator('.ws-line'), gift = basket.locator('.ws-line--gift');
  await gift.waitFor(); await shot('gift');
  assert.deepEqual(await basket.locator('.ws-line__name').allInnerTexts(), ['Brésilienne','Abricot & Rhubarbe','Abricot & Rhubarbe','Abricot & Cerise']);
  assert.deepEqual(await basket.locator('.ws-line__portion').allInnerTexts(), ['1/2','1/4','1/4','1/4']);
  assert.deepEqual(await basket.locator('.ws-line__photo img').evaluateAll(all => all.map(i => i.getAttribute('src').match(/photo-(\d)/)?.[1])), ['1','2','2','3']);
  // The free unit has its own line: « Offert » in place of the price, nothing to press.
  assert.match(await text(lines.nth(2)), /^Abricot & Rhubarbe Offert 1\/4$/);
  assert.equal(await lines.nth(2).locator('button').count(), 0);
  assert.equal(await basket.locator('.ws-line__foot > svg').count(), 0, '« Offert » says it, no gift icon');
  assert.match(await text(lines.nth(1)), /^Abricot & Rhubarbe 6,90 € 1\/4 1$/);
  const heights = await lines.evaluateAll(all => all.map(n => n.getBoundingClientRect().height));
  assert.ok(Math.max(...heights) - Math.min(...heights) < 1, 'lines of the same height: ' + heights);
  // The bin replaces « − » when one tap removes the product.
  const first = index => lines.nth(index).locator('button').first();
  assert.equal(await first(0).getAttribute('aria-label'), 'Retirer Brésilienne, 1/2 du panier');
  assert.equal(await first(1).getAttribute('aria-label'), 'Retirer un');
  // Total and button side by side; the lines add up, so no subtotal and no promotion row.
  assert.equal(await text(basket.locator('.ws-basket__total')), '30,70 € Total TTC');
  assert.equal(await text(basket.locator('.ws-cta')), 'Choisir l’heure');
  assert.equal(await basket.locator('.ws-basket__row').count(), 0);
  const [total, cta] = await Promise.all(['.ws-basket__total','.ws-cta'].map(s => basket.locator(s).boundingBox()));
  assert.ok(cta.x > total.x + total.width && Math.abs(cta.y + cta.height / 2 - total.y - total.height / 2) < 2, 'one line');
  assert.equal(await basket.locator('.ws-comment-link svg').count(), await basket.locator('.ws-comment-link').count());
  // Pickup: day and place in one button, which opens the days and the other shops.
  const pickup = basket.locator('.ws-dayrow__block');
  assert.match(await text(pickup), /^(Lundi|Mardi|Mercredi|Jeudi|Vendredi|Samedi|Dimanche) \d+ \S+ Grand Route 20, Corbais$/);
  assert.equal(await pickup.getAttribute('aria-expanded'), 'false');
  const closed = await pickup.boundingBox();
  await pickup.click(); await basket.locator('.ws-co-daystrip').waitFor(); await shot('retrait');
  assert.equal(await pickup.getAttribute('aria-expanded'), 'true');
  assert.ok(Math.abs((await pickup.boundingBox()).height - closed.height) < 1, 'the button keeps its height when open');
  await basket.locator('.ws-daytile:not([aria-pressed=true]):not([disabled])').last().click();
  await basket.locator('.ws-co-daystrip').waitFor({state:'detached'});
  await pickup.click(); await basket.getByRole('button',{name:'Changer de boutique'}).click();
  await page.getByText('Corbais').first().waitFor();
  await done();
}

async function giftQuantities(browser, width) {
  const {basket, page, done} = await open(browser, width, 'gift', tarts());
  const lines = basket.locator('.ws-line'), gift = basket.locator('.ws-line--gift'), abricot = lines.nth(1).locator('button');
  await gift.waitFor();
  await abricot.first().click(); await gift.waitFor({state:'detached'});
  await abricot.last().click(); await gift.waitFor();
  await abricot.last().click();
  await page.waitForFunction(() => [...document.querySelectorAll('.ws-basket .ws-line')].some(n => n.offsetParent && /13,80/.test(n.innerText)));
  assert.equal(await lines.nth(1).locator('.ws-line__stepper span').innerText(), '2', 'three units, one free: two to pay');
  await lines.last().locator('.ws-line__remove').click();
  await page.waitForFunction(() => ![...document.querySelectorAll('.ws-basket')].some(n => n.offsetParent && /Cerise/.test(n.innerText)));
  await done();
}

async function reductions(browser, width) {
  // 20 % off one product: the line says so, the total needs no other row.
  let {basket, text, shot, done} = await open(browser, width, 'percent', tarts());
  assert.match(await text(basket.locator('.ws-line').first()), /13,52 €.*−3,38 €/);
  assert.equal(await basket.locator('.ws-line--gift').count(), 0);
  assert.equal(await basket.locator('.ws-basket__row').count(), 0);
  await shot('remise'); await done();
  // Half price for a customer: never a free unit, and the reduction keeps its row.
  ({basket, text, shot, done} = await open(browser, width, 'personal', tarts()));
  assert.equal(await basket.locator('.ws-line--gift').count(), 0, 'half price is not « one free »');
  assert.deepEqual((await basket.locator('.ws-basket__row').allInnerTexts()).map(s => s.replace(/[\s\u00a0\u202f]+/g, ' ').trim()), ['Sous-total 37,60 €','Remise client (50,00%) −18,80 €']);
  await shot('client'); await done();
}

async function otherLines(browser, width) {
  // A menu has no « − / + »: its quantity and the bin. A chosen offer stays one line.
  const {basket, text, shot, done} = await open(browser, width, 'none', [
    line(4,'Menu midi',2,{options:[{label:'Quiche du jour'},{label:'Eau plate'}],bundleSlots:{a:'1'}}),
    line(1,'Brésilienne',1,{line:'g1',promotion_group:'offer-7',promotion_id:7,promotion_display:{display_name:'2 tartes au choix'}}),
    line(3,'Abricot & Cerise',1,{line:'g2',promotion_group:'offer-7',promotion_id:7,promotion_display:{display_name:'2 tartes au choix'}})]);
  const lines = basket.locator('.ws-line'); await shot('menu');
  assert.equal(await lines.count(), 2);
  assert.match(await text(lines.nth(0)), /^Menu midi 19,00 € Quiche du jour Eau plate ×2$/);
  assert.match(await text(lines.nth(1)), /^2 tartes au choix 23,80 €/);
  for (const index of [0, 1]) assert.equal(await lines.nth(index).locator('.ws-line__remove').count(), 1);
  assert.equal(await lines.nth(0).locator('.ws-line__foot button').count(), 1);
  await lines.nth(0).locator('.ws-line__remove').click();
  await lines.nth(1).waitFor({state:'detached'});
  await done();
}

async function delivery(browser, width) {
  const {basket, text, shot, done} = await open(browser, width, 'none', [], 'Bureau Parc du Cinquantenaire');
  await shot('livraison');
  assert.match(await text(basket.locator('.ws-dayrow__block')), /^(Lundi|Mardi|Mercredi|Jeudi|Vendredi|Samedi|Dimanche) \d+ \S+ Bureau Parc du Cinquantenaire$/);
  assert.equal(await text(basket.locator('.ws-cta')), 'Passer au paiement');
  assert.equal(await basket.locator('.ws-cta').evaluate(n => { const r = document.createRange(); r.selectNodeContents(n); return new Set([...r.getClientRects()].map(b => Math.round(b.y))).size; }), 1, 'the button label stays on one line');
  await basket.locator('.ws-dayrow__block').click(); await basket.locator('.ws-co-daystrip').waitFor();
  assert.equal(await basket.getByRole('button',{name:'Changer de boutique'}).count(), 0, 'the office decides the place');
  await done();
}

// A visitor who is not signed in gets « session ended » at each page load, at times after the prices.
async function sessionEnds(browser, width) {
  const {page, basket, text, done} = await open(browser, width, 'gift', tarts());
  const total = basket.locator('.ws-basket__total-amount'), before = await text(total);
  await page.evaluate(() => window.dispatchEvent(new Event('ws:session-ended')));
  await page.waitForTimeout(800);
  assert.equal(await text(total), before, 'the basket is priced again');
  assert.equal(await basket.locator('.ws-cta').isEnabled(), true, 'the customer can go on');
  await done();
}

// A product added from the catalogue goes under the last line, out of sight in a long basket: the basket scrolls to it.
async function glide(browser, width) {
  if (width < 1024) return; // on a phone the basket is closed while the customer adds products
  const long = () => [1,2,3,1,2,3,1,2,3,1].map((id, i) => line(id, products[id-1].name, 1, {line:'k'+i}));
  const start = async more => {
    const opened = await open(browser, width, 'none', long(), null, more), {page, basket} = opened;
    await page.locator('.ws-card').first().waitFor();
    if (!await page.locator('.ws-card .ws-add').count()) await page.locator('.ws-category-card').first().click();
    const add = async index => {
      const count = await basket.locator('.ws-line').count();
      await page.locator('.ws-card .ws-card__name').nth(index).click();
      const confirm = page.locator('.pdm-cta');
      if (await confirm.count()) { await confirm.click(); await confirm.waitFor({state:'detached'}); }
      await basket.locator('.ws-line').nth(count).waitFor({state:'attached'});
    };
    const top = () => basket.evaluate(n => n.scrollTop);
    // Pixels of the last line under the total, or above the top of the basket.
    const hidden = () => basket.evaluate(n => { const l = [...n.querySelectorAll('.ws-line')].pop().getBoundingClientRect();
      return Math.max(0, l.bottom - n.querySelector('.ws-basket__dock').getBoundingClientRect().top, n.getBoundingClientRect().top - l.top); });
    const still = async () => { let last = -1, now = await top(); while (now !== last) { await page.waitForTimeout(250); last = now; now = await top(); } return now; };
    return {...opened, add, top, hidden, still};
  };
  let {page, basket, add, top, hidden, still, shot, done} = await start();
  assert.equal(await still(), 0, 'a restored basket stays at its top');
  assert.ok(await hidden() > 0, 'the basket of the test is longer than the screen');
  await basket.evaluate(n => { window.steps = [n.scrollTop]; const see = () => { window.steps.push(n.scrollTop); requestAnimationFrame(see); }; see(); });
  await add(0); await page.waitForTimeout(250); await add(1);
  const first = await still(); await shot('defile');
  assert.ok(await hidden() < 1, 'the new product is in view above the total');
  const steps = await page.evaluate(() => window.steps), moves = steps.slice(1).map((n, i) => n - steps[i]);
  assert.ok(Math.min(...moves) >= 0, 'a second product does not send the basket back');
  assert.ok(Math.max(...moves) < 40, 'it scrolls, it does not jump: ' + Math.max(...moves));
  await add(2); assert.ok(await still() > first && await hidden() < 1, 'each new product starts it again');
  // The hand of the customer wins, until the next product.
  await basket.evaluate(n => { n.scrollTop = 0; }); await add(0); await page.waitForTimeout(150);
  await basket.hover({position:{x:20,y:20}}); await page.mouse.wheel(0, -2000); await page.waitForTimeout(100);
  const held = await top(); await page.waitForTimeout(500);
  assert.equal(await top(), held, 'the wheel stops it'); assert.ok(await hidden() > 0);
  // One more of a product already in the basket is not a new product.
  await basket.evaluate(n => { n.scrollTop = 0; }); await basket.locator('.ws-line').first().getByRole('button',{name:'Ajouter un'}).click();
  await page.waitForTimeout(600); assert.equal(await top(), 0, 'a new quantity does not move the basket');
  await add(1); await still(); assert.ok(await hidden() < 1, 'the next product starts it again');
  await done();
  // Without animations the product is in view at once.
  ({page, add, hidden, done} = await start({reducedMotion:'reduce'}));
  await add(0); await page.waitForTimeout(60); assert.ok(await hidden() < 1, 'no animation: in view at once');
  await done();
}

(async () => {
  const browser = await chromium.launch({headless:true,args:['--no-sandbox']});
  try {
    await Promise.all([1440, 390].map(async width => {
      for (const run of [giftBasket, giftQuantities, reductions, otherLines, delivery, sessionEnds, glide]) await run(browser, width).catch(error => { error.message = `${run.name} ${width}px: ${error.message}`; throw error; });
    }));
    console.log('PASS basket: pickup button, photos, free units, bin, reductions, menus, total beside the button, scroll to a new product');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
