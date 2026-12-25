// « 14 allergens » window: the chosen icons stand out on the products, and every product stays listed.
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
  let price = '10.00';
  page.setDefaultTimeout(7500);
  page.on('pageerror', e => errors.push(e.message));
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'webshop.test') return serveBuild(route, build);
    sent.push([url.href, route.request().postData()]);
    if (url.hostname !== 'api.example.invalid') return route.abort();
    let data = [];
    if (url.pathname.endsWith('/shops')) data = [{id:2,name:'Shop A',default_lang:'fr',languages:'fr,nl,pl',collect_enabled:1}];
    else if (url.pathname.endsWith('/products/available')) data = products.map(p => ({...p, webshop:{...p.webshop, price_gross:price}}));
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
    const all = ['Brioche','Unknown','Plain','Unmapped','Sesame bread'];
    const marks = page.locator('.ws-card .ws-allergen-mark.is-selected');
    await page.locator('.ws-cats button',{hasText:'Bread'}).first().click();
    await page.waitForFunction(() => document.querySelectorAll('.ws-card:not(.ws-category-card)').length === 5);
    const listed = (await names()).sort();
    assert.deepEqual(listed, [...all].sort());
    await button.click();
    assert.equal(await page.locator('.al-card').count(), 14);
    assert.ok(await show.isDisabled() && await clear.isDisabled());
    await tile('Sésame').click();
    await tile('Lait').click();
    assert.equal((await show.innerText()).trim(), 'Valider');
    assert.ok(await page.locator('.al-modal__panel').evaluate(n => n.scrollWidth <= n.clientWidth + 1));
    const before = sent.length;
    await show.click();
    await page.locator('.al-modal').waitFor({state:'detached'});
    assert.deepEqual((await names()).sort(), listed, 'no product is hidden');
    assert.equal(await marks.count(), 2);
    assert.match(await page.locator('.ws-card', {hasText:'Brioche'}).locator('.ws-card__allergens').getAttribute('aria-label'), /^Contient Lait\. Allergènes/);
    assert.equal(await page.locator('.ws-diet-alert').count(), 0, 'icons only, no text');
    assert.equal(await button.locator('svg').count(), 1, 'one drawing, then how many');
    assert.equal(await button.locator('.ws-nav__count').innerText(), '2');
    assert.match(await button.getAttribute('aria-label'), /Sésame, Lait/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no page overflow');
    // An allergen that no product contains changes nothing in the list either.
    await button.click();
    await tile('Lupin').click();
    await show.click();
    assert.deepEqual((await names()).sort(), listed);
    assert.equal(await marks.count(), 2);
    // A catalogue reloaded while the window is open keeps the choices not confirmed yet.
    await button.click();
    await tile('Poisson').click();
    price = '11.00';
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForFunction(() => document.querySelector('.ws-card__price')?.textContent.includes('11,00'));
    assert.equal(await tile('Poisson').getAttribute('aria-pressed'), 'true');
    await page.locator('.al-modal__close').click();
    // Choices abandoned with the cross are forgotten.
    await button.click();
    assert.equal(await page.locator('.al-card[aria-pressed=true]').count(), 3);
    await tile('Lait').click();
    await page.locator('.al-modal__close').click();
    assert.equal(await marks.count(), 2);
    // The choice stays from one category to the next and during a search.
    await page.evaluate(() => { history.pushState({}, '', '?shop=2'); dispatchEvent(new PopStateEvent('popstate')); });
    await page.locator('.ws-category-card').first().waitFor();
    await page.locator('.ws-cats button',{hasText:'Bread'}).first().click();
    await marks.nth(1).waitFor();
    if (width < 1024) await page.locator('.ws-product-search-toggle').click();
    const search = page.locator('input[type=search]:visible').first();
    await search.fill('Sesame');
    await page.waitForFunction(() => document.querySelectorAll('.ws-card').length === 1);
    assert.equal(await marks.count(), 1);
    await button.click();
    await tile('Gluten').click();
    await tile('Œufs').click();
    await show.click();
    assert.deepEqual(await names(), ['Sesame bread'], 'the search stays as it was');
    await search.fill('');
    await marks.nth(1).waitFor();
    // The product sheet has no allergen list to tick. The basket shows the highlight, « Effacer » switches it off.
    const openBrioche = () => page.locator('.ws-card', {hasText:'Brioche'}).locator('.ws-card__name').click();
    const sheet = page.locator('.pdm-scroll .ws-diet');
    await openBrioche();
    assert.equal(await sheet.locator('input').count(), 1, 'only the pregnancy checkbox');
    await page.locator('.pdm-cta').click();
    await page.locator('.pdm-cta').waitFor({state:'detached'});
    if (width < 1024) await page.locator('.ws-tabbar__btn--cart').click();
    const line = page.locator('.ws-basket:visible .ws-line');
    assert.match(await line.locator('.ws-diet-alert__icons').getAttribute('aria-label'), /Contient Œufs, Lait/);
    assert.doesNotMatch(await line.innerText(), /Lait|Œufs/, 'icon only, no text');
    // Both boxes in one read: the phone basket is still sliding up.
    assert.ok(await line.evaluate(node => {
      const [icons, stepper] = ['.ws-diet-alert', '.ws-line__stepper'].map(name => node.querySelector(name).getBoundingClientRect());
      return icons.right <= stepper.x && Math.abs(icons.y + icons.height / 2 - stepper.y - stepper.height / 2) < 2;
    }), 'icons beside the quantity');
    assert.equal(await line.locator('.ws-allergen-mark svg').first().evaluate(node => node.getBoundingClientRect().height), 14, 'smaller in the basket than the 18 px of the tiles');
    if (width < 1024) await page.locator('.ws-drawer__close:visible').first().click();
    await button.click();
    assert.equal(await tile('Œufs').getAttribute('aria-pressed'), 'true');
    await clear.click();
    await page.locator('.al-modal').waitFor({state:'detached'});
    assert.equal(await marks.count(), 0);
    assert.equal(await page.locator('.ws-nav__allergens-btn.is-on').count(), 0);
    // The end of the session forgets the choice.
    await button.click(); await tile('Sésame').click(); await show.click();
    await page.locator('.ws-nav__allergens-btn.is-on').waitFor();
    await page.evaluate(() => window.dispatchEvent(new Event('ws:session-ended')));
    await page.waitForFunction(() => !document.querySelector('.ws-nav__allergens-btn.is-on'));
    // A choice not confirmed when the session ends is forgotten with the window.
    await button.click(); await tile('Sésame').click();
    await page.evaluate(() => window.dispatchEvent(new Event('ws:session-ended')));
    await page.locator('.al-modal').waitFor({state:'detached'});
    await button.click();
    assert.equal(await page.locator('.al-card[aria-pressed=true]').count(), 0);
    await page.locator('.al-modal__close').click();
    const stored = await page.evaluate(() => JSON.stringify([localStorage,sessionStorage,document.cookie,location.href,window.dataLayer]));
    assert.doesNotMatch(stored, /sesame|sésame|allerg/i, 'never stored');
    assert.doesNotMatch(JSON.stringify(sent.slice(before)), /sesame|sésame|allerg/i, 'never sent');
    assert.deepEqual(errors, []);
    console.log('PASS allergen marks', width);
  } catch (e) { console.error(errors); await page.screenshot({path:`/tmp/ws-allergen-marks-${width}.png`}); throw e; }
  finally { await context.close(); }
}
(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox']});
  try { await Promise.all([390,1440].map(width => run(browser,width))); }
  finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
