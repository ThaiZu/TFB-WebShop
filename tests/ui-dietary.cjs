// Exercise the built storefront as a guest. All traffic, including suggestions, is intercepted.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const serveBuild = require('./helpers/static-build.cjs');
const build = process.env.FIDELITY_BUILD || 'dist';
const product = (id, name, codes) => ({
  id, name, id_category:3, is_active:1, webshop_active:1, is_piece_based:1, click_and_collect:1,
  category:{id:3,name:'Bread',groups:[]}, webshop:{price_gross:'10.00',allergen_codes:codes,ingredients:''},
  portions:[], availability_periods:[], webshop_availability:{status:'not_enforced',inventory_enforced:false}
});
const products = [product(11,'Brioche',['eggs','sulphur_dioxide_sulphites']), product(12,'Unknown',null),
  product(13,'Plain',[]), product(14,'Unmapped',['future_code'])];
const forbidden = /pregnan|dietary|allerg|eggs|sulphites|siarczyny|jaja|ciąży/i;
async function run(browser, width) {
  const context = await browser.newContext({viewport:{width,height:900},isMobile:width<600,hasTouch:width<600,serviceWorkers:'block'});
  const page = await context.newPage();
  const errors = [], sent = [];
  page.setDefaultTimeout(7500);
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    const now = Date.now();
    sessionStorage.setItem('ws.session.v1:ws.lang',JSON.stringify({value:'pl',createdAt:now,expiresAt:now+43200000}));
  });
  await context.route('**/*',async route=>{
    const req = route.request(), url = new URL(req.url());
    if (url.hostname==='webshop.test') return serveBuild(route,build);
    sent.push([req.url(),req.postData()]);
    if (url.hostname!=='api.example.invalid') return route.abort();
    let data = [];
    if (url.pathname.endsWith('/shops')) data=[{id:2,name:'Shop A',default_lang:'pl',languages:'pl,fr,nl',collect_enabled:1}];
    else if (url.pathname.endsWith('/products/available')) data=products;
    else if (url.pathname.endsWith('/cart/quote')) {
      const p=req.postDataJSON();
      data={items:p.products.map(line=>({...line,unit_gross_price:'10.00',total_gross_value_before_discount:'10.00',
        total_gross_value_after_discount:'10.00',item_discount_value:'0.00'})),shopping_context:p.shopping_context,
        billing:{mode:'person'},totals:{gross_before_discount:'10.00',gross_after_discount:'10.00',discount:'0.00'},promotion_suggestions:[]};
    }
    else if (url.pathname==='/suggestions') data=products.map(p=>({ruleId:1,productId:p.id,price:10,name:p.name,allergen_codes:p.webshop.allergen_codes}));
    else if (url.pathname.endsWith('/config')) data={fidelityTabEnabled:false};
    else if (url.pathname.endsWith('/privacy-config')) data={schemaVersion:1,scope:'atelierby',policyVersion:'test',consentMode:'basic',choiceLifetimeMonths:6,status:'ready',policies:{},integrations:{}};
    else if (url.pathname.endsWith('/locale')) data={lang:'pl',country:'PL'};
    await route.fulfill({json:data});
  });
  try {
    await page.goto('https://webshop.test/?shop=2&category=category%3A3');
    await page.locator('.ws-card').first().waitFor();
    await page.waitForFunction(()=>window.WSConsent?.configuration()!=null);
    if(await page.locator('.ws-cookie-panel').count())await page.locator('.ws-cookie-actions button').last().click();
    const options = page.locator('.pdm-scroll .ws-diet');
    const cta = page.locator('.pdm-cta');
    const openCard = async name => { await card(name).locator('.ws-card__name').click(); await cta.waitFor();
      assert.equal(await page.locator('.pdm-fold[open]').count(),0,'Optional choices start closed');
      await options.locator('summary').click(); };
    const mark = async (...names) => {
      await page.locator('.ws-nav__allergens-btn').click();
      for (const name of names) await page.locator('.al-card',{hasText:name}).click();
      await page.locator('.al-actions__go').click();
      await page.locator('.al-modal').waitFor({state:'detached'});
    };
    const closeCard = async () => { await page.locator('.pdm-close').click(); await cta.waitFor({state:'detached'}); };
    const card = name => page.locator('.ws-card').filter({hasText:name});
    await card('Brioche').waitFor();
    await page.evaluate(()=>{
      window.WSCatalog.crossSellEndpoint='https://api.example.invalid/suggestions';
      window.WSCatalog.crossSellStatsEndpoint='https://api.example.invalid/stats';
    });
    assert.equal(await page.locator('.ws-diet').count(),0,'Choices appear only in the product card');
    assert.match(await card('Brioche').locator('.ws-card__allergens').getAttribute('aria-label'),/Jaja, Siarczyny/);
    await openCard('Brioche');
    assert.match(await options.innerText(),/nie przekazujemy go sklepowi/);
    assert.equal(await options.locator(':checked').count(),0);
    assert.equal(await options.locator('input').count(),1,'only the pregnancy checkbox');
    await options.locator('input').check();
    await options.locator('.pdm-pregnancy small').waitFor();
    assert.equal(await page.locator('.ws-card').count(),4);
    assert.ok(await options.evaluate(n=>n.scrollWidth<=n.clientWidth+1));
    await closeCard();
    await mark('Jaja','Siarczyny');
    await card('Brioche').locator('.ws-card__name').click();
    assert.equal(await page.locator('.ws-allergen-copy .ws-allergen-mark.is-selected').count(),2);
    assert.equal(await page.locator('.ws-allergen-copy .ws-diet-alert').getByText(/Jaja|Siarczyny/).count(),0,'no text when the icon is shown');
    await closeCard();
    assert.equal(await card('Brioche').locator('.ws-allergen-mark.is-selected').count(),2);
    assert.equal(await card('Brioche').locator('.ws-diet-alert').count(),0,'no text when the icon is shown');
    assert.equal(await card('Plain').locator('.ws-allergen-mark.is-selected').count(),0);
    for(const name of ['Unknown','Unmapped','Plain'])assert.match((await card(name).innerText()).replace(/\s+/g,' '),new RegExp('^\\+ ?'+name+' [\\d,]+ (zł|€)$'),'no allergen icon, no text');
    assert.equal(await card('Plain').locator('.ws-diet-alert').count(),0);
    await card('Brioche').locator('.ws-card__name').click();
    assert.equal(await page.locator('.pdm-scroll .ws-diet :checked').count(),1);
    await page.locator('.pdm-scroll .ws-allergen-mark.is-selected').first().waitFor();
    await page.locator('.pdm-cta').click();
    await page.locator('.pdm-cta').waitFor({state:'detached'});
    if (width<1024) await page.locator('.ws-tabbar__btn--cart').click();
    const cart=page.locator('.ws-basket:visible');
    assert.match(await cart.locator('.ws-line .ws-diet-alert__icons').getAttribute('aria-label'),/Jaja/);
    assert.doesNotMatch(await cart.locator('.ws-line').innerText(),/Jaja/,'icon only, no text');
    await cart.locator('.ws-xsell__n').first().waitFor();
    assert.deepEqual(await cart.locator('.ws-xsell__n').allTextContents(),['Unknown','Plain'],'no suggestion is hidden');
    assert.equal(await cart.locator('.ws-diet-alert').count(),1,'no sentence about missing data');
    const stored=await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage,document.cookie,location.href,window.dataLayer]));
    assert.doesNotMatch(stored,forbidden);
    assert.doesNotMatch(JSON.stringify(sent),forbidden);
    assert.equal(await cart.locator('.ws-diet').count(),0);
    if (width<1024) { await page.locator('.ws-basket:visible .ws-drawer__close, .ws-drawer__close:visible').first().click(); }
    await page.locator('.ws-nav__allergens-btn').click();
    await page.locator('.al-actions button').first().click();
    await page.locator('.al-modal').waitFor({state:'detached'});
    assert.equal(await page.locator('.ws-diet-alert').count(),0);
    await openCard('Plain');
    assert.ok(await options.locator('input').isChecked(),'the allergen window leaves the pregnancy choice alone');
    const pregnancy=options.locator('input').first();
    for (const event of ['ws:session-ended','pagehide']) {
      await pregnancy.check();
      await page.evaluate(type=>window.dispatchEvent(new Event(type)),event);
      await page.waitForFunction(()=>!document.querySelector('.ws-diet :checked'));
      // Ending the session also closes the card.
      if (event==='ws:session-ended') { await cta.waitFor({state:'detached'}); await openCard('Plain'); }
      assert.equal(await page.locator('.ws-diet :checked').count(),0);
    }
    await pregnancy.check();
    await page.reload();
    await card('Plain').waitFor();
    await openCard('Plain');
    assert.equal(await page.locator('.ws-diet :checked').count(),0);
    assert.deepEqual(errors,[]);
    console.log('PASS guest dietary options',width);
  } catch(e) {
    console.error(errors);
    await page.screenshot({path:'/tmp/ws-diet-failure.png'});
    throw e;
  } finally { await context.close(); }
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox']});
  try { for(const width of [390,1440])await run(browser,width); }
  finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
