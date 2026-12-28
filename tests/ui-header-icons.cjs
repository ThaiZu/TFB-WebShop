/* Header icons: every one the same rounded square, at the same distance, whatever the state. */
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const serveBuild = require('./helpers/static-build.cjs');
const build = process.env.FIDELITY_BUILD || 'dist';
const product = {id:1,name:'Brioche',id_category:3,is_active:1,webshop_active:1,is_piece_based:1,click_and_collect:1,office_delivery:1,category:{id:3,name:'Bread',groups:[]},
  webshop:{price_gross:'5.00',allergen_codes:['gluten'],ingredients:''},portions:[],availability_periods:[],webshop_availability:{status:'not_enforced',inventory_enforced:false}};
const BEIGE = 'rgb(244, 239, 232)', BORDEAUX = 'rgb(141, 29, 44)', APRICOT = 'rgb(242, 201, 160)', WHITE = 'rgb(255, 255, 255)', DARK = 'rgb(34, 34, 34)';

async function open(browser, {width, lang = 'fr', signedIn, office, voucher, allergens = [], qty = 0}) {
  const context = await browser.newContext({viewport:{width,height:900},isMobile:width<600,hasTouch:width<600,serviceWorkers:'block'});
  const page = await context.newPage(), errors = [];
  page.setDefaultTimeout(8000); page.on('pageerror', e => errors.push(e.message));
  await context.addInitScript(([lang, signedIn, qty]) => {
    const keep = (key, value) => sessionStorage.setItem('ws.session.v1:' + key, JSON.stringify({value,createdAt:Date.now(),expiresAt:Date.now()+43200000}));
    const day = new Date(); day.setDate(day.getDate() + 1);
    keep('ws.lang', lang);
    if (signedIn) { keep('ws_auth_token', 'test'); keep('ws_auth_refresh_token', 'test'); }
    if (qty) keep('ws.promotionBasket', JSON.stringify({shopId:2,date:`${day.getFullYear()}-${String(day.getMonth()+1).padStart(2,'0')}-${String(day.getDate()).padStart(2,'0')}`,
      basket:[{line:'a',productId:1,name:'Brioche',qty,price:5,options:[],portion:null,shop_id:2,promotion_gauge:true}]}));
  }, [lang, signedIn, qty]);
  await context.route('**/*', route => {
    const url = new URL(route.request().url()), ends = path => url.pathname.endsWith(path);
    if (url.hostname === 'webshop.test') return serveBuild(route, build);
    if (url.hostname !== 'api.example.invalid') return route.abort();
    let data = [];
    if (ends('/shops')) data = [{id:2,name:'Corbais',default_lang:'fr',languages:'fr,nl,pl',collect_enabled:1,delivery_enabled:1}];
    else if (ends('/products/available')) data = [product];
    else if (ends('/config')) data = {fidelityTabEnabled:true};
    else if (ends('/privacy-config')) data = {schemaVersion:1,scope:'atelierby',policyVersion:'test',consentMode:'basic',choiceLifetimeMonths:6,status:'ready',policies:{},integrations:{}};
    else if (ends('/cart/quote')) { const total = (qty * 5).toFixed(2); data = {items:[{line_key:'a',id_product:1,quantity:String(qty),unit_gross_price:'5.00',item_discount_value:'0.00',total_gross_value_after_discount:total}],totals:{gross_before_discount:total,discount:'0.00',gross_after_discount:total},applied_promotions:[]}; }
    else if (ends('/clients/auth/refresh')) { if (!signedIn) return route.fulfill({status:401,json:{}}); data = {access_token:'test',session_transport:'cookie'}; }
    else if (signedIn && ends('/clients/auth/me')) data = {user:{id:7,email:'client@example.invalid',firstName:'Sophie',lastName:'Client',phone:'0470000000',postalCode:'1000',needsPostcode:false,activationRequired:false}};
    else if (office && ends('/webshop/offices')) data = {offices:[{id:14,name:'Bureau Exemple',status:'active',offers:[]}]};
    else if (office && ends('/offices/14/delivery')) data = {office:{id:14,name:'Bureau Exemple',status:'active'},sites:[{id:8,name:'Accueil',address:'Rue du Test 1',routes:[{id:4,name:'Matin'}]}]};
    else if (office && ends('/offices/14/catalog')) data = {products:[product],office:{id:14,name:'Bureau Exemple'}};
    else if (office && ends('/delivery-preference')) data = {preference:{officeId:14,siteId:8}};
    else if (ends('/webshop/vouchers/activation')) data = voucher ? {revision:1,code:'TEST',reserved:false,name:'Bon'} : {revision:0,code:null,reserved:false};
    return route.fulfill({json:data});
  });
  await page.goto('https://webshop.test/?shop=2');
  await page.locator('.ws-cookie button, button').filter({hasText:/^(Compris|Rozumiem)$/}).first().click();
  await page.locator('.ws-category-card, .ws-card').first().waitFor();
  if (signedIn) await page.locator('.ws-nav__avatar').waitFor({state:'attached'});
  if (office && width > 767) await page.locator('.ws-nav--A .ws-office-manage.is-linked').waitFor();
  if (allergens.length) {
    await page.locator('.ws-nav__allergens-btn').click();
    for (const name of allergens) await page.locator('.al-card', {hasText:name}).first().click();
    await page.locator('.al-actions__go').click(); await page.locator('.al-modal').waitFor({state:'detached'});
  }
  await settled(page);
  return {page, errors, done: async () => { assert.deepEqual(errors, []); await context.close(); }};
}

// The colours fade: read them once the pointer is away and the fade is over.
async function settled(page) {
  await page.mouse.move(5, 800);
  await page.evaluate(async () => {
    for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
    await Promise.all([...document.querySelectorAll('.ws-nav__icon')].flatMap(n => n.getAnimations()).map(a => a.finished.catch(() => {})));
  });
}
const measure = page => page.locator('.ws-nav__right').evaluate(right => {
  const kinds = {'ws-office-manage':'office','ws-product-search-toggle':'search','ws-nav__allergens-btn':'allergens','ws-nav__loyalty':'loyalty','ws-nav__cart':'cart'};
  const square = n => n.getBoundingClientRect();
  return [...document.querySelectorAll('.ws-nav__icon')].filter(n => n.getClientRects().length).map(n => {
    const box = square(n), style = getComputedStyle(n), svg = n.querySelector('svg'), count = n.querySelector('.ws-nav__count');
    const kind = Object.entries(kinds).find(([name]) => n.classList.contains(name))?.[1] || 'account';
    return {kind, inRight:right.contains(n), x:box.x, y:box.y, width:box.width, height:box.height, radius:style.borderRadius, background:style.backgroundColor, color:style.color,
      icons:n.querySelectorAll('svg').length, icon:svg && [parseFloat(getComputedStyle(svg).width), parseFloat(getComputedStyle(svg).height)], text:n.querySelector('.ws-nav__avatar')?.textContent, count:count?.textContent,
      round:[n, ...n.querySelectorAll('span')].filter(e => { const r = getComputedStyle(e), b = square(e); return b.width && (r.backgroundColor !== 'rgba(0, 0, 0, 0)' || r.borderTopWidth !== '0px') && (/%/.test(r.borderRadius) || parseFloat(r.borderRadius) >= b.height / 2); }).map(e => e.className)};
  }).sort((a, b) => a.x - b.x);
});
const near = (a, b) => Math.abs(a - b) < 0.6;

function same(all, size, where) {
  for (const n of all) {
    const name = `${where} · ${n.kind} ${JSON.stringify(n)}`;
    assert.ok(n.inRight, 'in the icon row: ' + name);
    assert.ok(near(n.width, size) && near(n.height, size), `${size} px square: ` + name);
    assert.equal(n.radius, '8px', name); assert.ok(near(n.y, all[0].y), 'on one line: ' + name);
    assert.deepEqual(n.round, [], 'nothing round: ' + name);
    if (n.text === undefined) { assert.equal(n.icons, 1, 'one drawing: ' + name); assert.deepEqual(n.icon, [20, 20], name); }
  }
  const gaps = all.slice(1).map((n, i) => n.x - all[i].x - all[i].width);
  assert.ok(gaps.every(gap => near(gap, 8)), `${where}: 8 px between two icons, got ${gaps}`);
}
const looks = all => Object.fromEntries(all.map(n => [n.kind, n.background]));
const fits = page => page.locator('.ws-nav--A').evaluate(n => ({inner:n.clientWidth, content:n.scrollWidth}));

const cases = [];
for (const width of [1440, 1100]) cases.push([`signed in ${width}`, async browser => {
  const {page, done} = await open(browser, {width, signedIn:true, office:true, allergens:['Gluten'], qty:6}), all = await measure(page);
  assert.deepEqual(all.map(n => n.kind), ['office','allergens','loyalty','account','cart']);
  same(all, 40, `signed in ${width}`);
  assert.deepEqual(looks(all), {office:APRICOT, allergens:BORDEAUX, loyalty:BEIGE, account:BORDEAUX, cart:BORDEAUX});
  assert.deepEqual(all.map(n => n.color).slice(1), [WHITE, DARK, WHITE, WHITE]);
  assert.equal(all[3].text, 'S'); assert.equal(all[4].count, '6'); assert.equal(all[1].count, undefined, 'one allergen needs no number');
  // The language comes first, then the icons without a break.
  const lang = await page.locator('.ws-nav__right .ws-langchip__btn').boundingBox();
  assert.ok(lang.x + lang.width <= all[0].x, 'language before the icons');
  const {inner, content} = await fits(page); assert.ok(content <= inner, `the header fits: ${content} in ${inner}`);
  // The office icon still opens the offices.
  await page.locator('.ws-office-manage').click(); await page.locator('.ws-office-modal').waitFor();
  await done();
}]);
cases.push(['three allergens', async browser => {
  const {page, done} = await open(browser, {width:1440, signedIn:true, office:true, allergens:['Gluten','Œufs','Lait'], qty:6}), all = await measure(page);
  same(all, 40, 'three allergens'); assert.equal(all.find(n => n.kind === 'allergens').count, '3');
  assert.match(await page.locator('.ws-nav__allergens-btn').getAttribute('aria-label'), /Gluten.*Œufs.*Lait|Gluten.*Lait.*Œufs/, 'the names stay available');
  await done();
}]);
cases.push(['no office, a voucher in use', async browser => {
  const {page, done} = await open(browser, {width:1440, signedIn:true, voucher:true});
  await page.locator('.ws-nav__loyalty .ws-loyalty-shortcut__badge').waitFor();
  const all = await measure(page);
  assert.deepEqual(all.map(n => n.kind), ['office','allergens','loyalty','account','cart']);
  // The voucher mark on the card has its own small drawing.
  same(all.map(n => n.kind === 'loyalty' ? {...n, icons:n.icons - 1} : n), 40, 'voucher');
  assert.deepEqual(looks(all), {office:BEIGE, allergens:BEIGE, loyalty:BEIGE, account:BORDEAUX, cart:BEIGE});
  assert.equal(all[4].count, undefined);
  const mark = await page.locator('.ws-nav__loyalty .ws-loyalty-shortcut__badge').evaluate(n => { const a = n.getBoundingClientRect(), b = n.querySelector('svg').getBoundingClientRect(); return {box:[a.width, a.height], drawing:[b.width, b.height], inside:b.left >= a.left && b.right <= a.right && b.top >= a.top && b.bottom <= a.bottom}; });
  assert.ok(mark.inside, 'the voucher drawing stays inside its mark: ' + JSON.stringify(mark)); await done();
}]);
cases.push(['visitor', async browser => {
  const {page, done} = await open(browser, {width:1440}), all = await measure(page);
  assert.deepEqual(all.map(n => n.kind), ['allergens','account','cart']);
  same(all, 40, 'visitor'); assert.ok(all.every(n => n.background === BEIGE && n.color === DARK)); await done();
}]);
cases.push(['office delivery on a small laptop', async browser => {
  const {page, done} = await open(browser, {width:1281, signedIn:true, office:true});
  await page.locator('.ws-mode--delivery').click(); await page.locator('.ws[data-mode="delivery"]').waitFor();
  await page.locator('.ws-office-menus button').first().waitFor(); await settled(page);
  same(await measure(page), 40, 'office delivery');
  const {inner, content} = await fits(page); assert.ok(content <= inner, `the header fits: ${content} in ${inner}`);
  await done();
}]);
cases.push(['tablet', async browser => {
  const {page, done} = await open(browser, {width:800, signedIn:true, office:true, allergens:['Gluten'], qty:6}), all = await measure(page);
  same(all, 40, 'tablet'); await done();
}]);
cases.push(['phone', async browser => {
  const {page, done} = await open(browser, {width:390, signedIn:true, office:true, allergens:['Gluten','Œufs','Lait'], qty:6}), all = await measure(page);
  assert.deepEqual(all.map(n => n.kind), ['allergens','search']); same(all, 35.2, 'phone');
  assert.deepEqual(looks(all), {allergens:BORDEAUX, search:BEIGE}); assert.equal(all[0].count, '3');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing is wider than the phone'); await done();
}]);

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined}), only = process.env.ONLY;
  let failed = 0;
  try {
    const todo = cases.filter(([name]) => !only || name.includes(only));
    const lane = async () => { while (todo.length) { const [name, run] = todo.shift(); try { await run(browser); console.log('ok   ' + name); } catch (error) { failed++; console.log(`FAIL ${name}: ${error.message.slice(0, 700)}`); } } };
    await Promise.all([lane(), lane(), lane()]);
  } finally { await browser.close(); }
  if (failed) process.exitCode = 1;
})();
