// Allergen filter: choose in the « 14 allergens » window, see the products that contain them.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const serveBuild = require('./helpers/static-build.cjs');
const build = process.env.FIDELITY_BUILD || 'dist';
const product = (id, name, codes) => ({
  id, name, id_category:3, is_active:1, webshop_active:1, is_piece_based:1, click_and_collect:1,
  category:{id:3,name:'Bread',groups:[]}, webshop:{price_gross:'10.00',allergen_codes:codes,ingredients:''},
  portions:[], availability_periods:[], webshop_availability:{status:'not_enforced',inventory_enforced:false}
});
const products = [product(11,'Brioche',['eggs','milk']), product(12,'Unknown',null), product(13,'Plain',[]),
  product(14,'Unmapped',['future_code']), product(15,'Sesame bread',['sesame'])];
async function run(browser, width) {
  const context = await browser.newContext({viewport:{width,height:900},isMobile:width<600,hasTouch:width<600,serviceWorkers:'block'});
  const page = await context.newPage();
  const errors = [], sent = [];
  page.setDefaultTimeout(7500);
  page.on('pageerror', e => errors.push(e.message));
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'webshop.test') return serveBuild(route, build);
    sent.push([url.href, route.request().postData()]);
    if (url.hostname !== 'api.example.invalid') return route.abort();
    let data = [];
    if (url.pathname.endsWith('/shops')) data = [{id:2,name:'Shop A',default_lang:'fr',languages:'fr,nl,pl',collect_enabled:1}];
    else if (url.pathname.endsWith('/products/available')) data = products;
    else if (url.pathname.endsWith('/config')) data = {fidelityTabEnabled:false};
    else if (url.pathname.endsWith('/privacy-config')) data = {schemaVersion:1,scope:'atelierby',policyVersion:'test',consentMode:'basic',choiceLifetimeMonths:6,status:'ready',policies:{},integrations:{}};
    return route.fulfill({json:data});
  });
  const names = () => page.locator('.ws-card:not(.ws-category-card) .ws-card__name').allTextContents();
  const button = page.locator('.ws-nav__allergens-btn');
  const tile = name => page.locator('.al-card', {hasText:name});
  const show = page.locator('.al-actions__go'), clear = page.locator('.al-actions button').first();
  try {
    await page.goto('https://webshop.test/?shop=2');
    const cookie = page.getByRole('button',{name:'Compris',exact:true});
    await cookie.click();
    await page.locator('.ws-category-card').first().waitFor();
    await button.click();
    assert.equal(await page.locator('.al-card').count(), 14);
    assert.ok(await show.isDisabled() && await clear.isDisabled());
    await tile('Lupin').click();
    assert.ok(await show.isDisabled(), 'no product contains it');
    await tile('Lupin').click();
    await tile('Sésame').click();
    assert.equal((await show.innerText()).trim(), 'Voir le produit');
    await tile('Lait').click();
    assert.equal((await show.innerText()).trim(), 'Voir les 2 produits');
    assert.ok(await page.locator('.al-modal__panel').evaluate(n => n.scrollWidth <= n.clientWidth + 1));
    const before = sent.length;
    await show.click();
    await page.locator('.al-modal').waitFor({state:'detached'});
    assert.deepEqual(await names(), ['Brioche','Sesame bread'], 'at least one chosen allergen');
    assert.equal(await page.locator('.ws-allergen-mark.is-selected').count(), 2);
    assert.equal(await button.locator('svg').count(), 2);
    assert.match(await button.getAttribute('aria-label'), /Sésame, Lait/);
    assert.match(await page.locator('.ws-allergen-note').innerText(), /: 2$/, 'missing and unmapped data are counted');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no page overflow');
    // Choices abandoned with the cross do not change the filter.
    await button.click();
    assert.equal(await page.locator('.al-card[aria-pressed=true]').count(), 2);
    await tile('Lait').click();
    await page.locator('.al-modal__close').click();
    assert.equal((await names()).length, 2);
    await button.click();
    assert.equal(await page.locator('.al-card[aria-pressed=true]').count(), 2);
    await clear.click();
    await page.locator('.al-modal').waitFor({state:'detached'});
    await page.locator('.ws-category-card').first().waitFor();
    assert.equal(await page.locator('.ws-nav__allergens-btn.is-on').count(), 0);
    // A category, a search, the end of the session: each one ends the filter.
    const filter = async () => { await button.click(); await tile('Sésame').click(); await show.click(); await page.locator('.ws-nav__allergens-btn.is-on').waitFor(); };
    await filter();
    await page.locator('.ws-cats button',{hasText:'Bread'}).first().click();
    await page.waitForFunction(() => document.querySelectorAll('.ws-card:not(.ws-category-card)').length === 5);
    assert.equal(await page.locator('.ws-nav__allergens-btn.is-on').count(), 0);
    await filter();
    if (width < 1024) await page.locator('.ws-product-search-toggle').click();
    await page.locator('input[type=search]:visible').first().fill('Plain');
    await page.waitForFunction(() => document.querySelectorAll('.ws-card').length === 1);
    assert.deepEqual(await names(), ['Plain']);
    await filter();
    assert.deepEqual(await names(), ['Sesame bread']);
    await page.evaluate(() => window.dispatchEvent(new Event('ws:session-ended')));
    await page.waitForFunction(() => !document.querySelector('.ws-nav__allergens-btn.is-on'));
    const stored = await page.evaluate(() => JSON.stringify([localStorage,sessionStorage,document.cookie,location.href,window.dataLayer]));
    assert.doesNotMatch(stored, /sesame|sésame|allerg/i, 'never stored');
    assert.doesNotMatch(JSON.stringify(sent.slice(before)), /sesame|sésame|allerg/i, 'never sent');
    assert.deepEqual(errors, []);
    console.log('PASS allergen filter', width);
  } catch (e) { console.error(errors); await page.screenshot({path:`/tmp/ws-allergen-filter-${width}.png`}); throw e; }
  finally { await context.close(); }
}
(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox']});
  try { await Promise.all([390,1440].map(width => run(browser,width))); }
  finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
