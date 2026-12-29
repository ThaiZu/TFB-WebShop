/* One bread for two people on a cheese platter, real storefront UI, controlled API. Does not create orders or payments. */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const origin = new URL(process.env.WEBSHOP_BROWSER_TEST_URL || 'https://webshop.tfbuddy.local');
const choice = (id, label) => ({ id, product_id: id + 100, label, delta: 0, lead_time: 0, img: null });
const step = (id, label, required, choices) => ({ id, label, required, kind: required ? 'single' : 'multi', min_select: required ? 1 : 0, max_select: 1, choices });
const breads = [choice(37, '4 Céréales'), choice(38, 'Ciabatta')], baguette = choice(36, 'Baguette');
const menu = slots => ({ id: 8, base_portion_id: null, menu_id: 7, version: 6, menu_name: 'Plateau Fromage', name: 'Pain', base_total: 14.5, price_modifier: 0, slots });
const SHARED = menu([step(11, 'Votre pain', false, [baguette, ...breads])]);
const TODAY = menu([step(11, 'Une Baguette ?', true, [baguette]), step(12, 'Un Pain ?', true, breads)]);

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE, args: ['--no-sandbox', '--host-resolver-rules=MAP webshop.tfbuddy.local 127.0.0.1'] });
  try { await Promise.all([1440, 390].map(async width => {
    const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width, height: 800 }, hasTouch: width < 500 });
    await context.addInitScript(() => { const createdAt = Date.now(); sessionStorage.setItem('ws.session.v1:ws.lang', JSON.stringify({ value: 'fr', createdAt, expiresAt: createdAt + 43200000 })); });
    const errors = [], quotes = []; let served = SHARED;
    await context.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url());
      if (![origin.hostname, 'tfb.tfbuddy.local'].includes(url.hostname)) return route.abort();
      if (!url.pathname.includes('/api/v1/')) return process.env.BUILD_DIR ? require('./helpers/static-build.cjs')(route, process.env.BUILD_DIR) : route.continue();
      let body = [];
      if (url.pathname.endsWith('/shops')) body = [{ id: 2, name: 'Test shop', default_lang: 'fr', languages: 'fr,nl', collect_enabled: 1, delivery_enabled: 1 }];
      else if (url.pathname.endsWith('/products/available')) body = [{ id: 2200004, name: 'Plateau', id_category: 3, is_active: 1, webshop_active: 1, click_and_collect: 1, office_delivery: 1, is_divisible: 0, is_piece_based: 1, has_menu_options: true, category: { id: 3, name: 'Food', groups: [] }, webshop: { price_gross: '14.50', allergen_codes: [] }, portions: [], availability_periods: [], webshop_availability: { status: 'not_enforced', inventory_enforced: false, quantity_available: null } }];
      else if (url.pathname.endsWith('/products/2200004/menus')) body = [served];
      else if (url.pathname.endsWith('/cart/quote')) {
        const p = req.postDataJSON(); quotes.push(p);
        // Same rule as the API: one choice per step on a line.
        if (p.products.some(l => l.menu_selection?.steps.some(step => step.choice_ids.length > 1))) return route.fulfill({ status: 422, json: { description: 'MENU_SELECTION_INVALID' } });
        const price = l => (14.5 * l.quantity).toFixed(2);
        const total = p.products.reduce((sum, l) => sum + Number(price(l)), 0).toFixed(2);
        body = { items: p.products.map(l => ({ ...l, unit_gross_price: '14.50', total_gross_value_after_discount: price(l) })), totals: { gross_before_discount: total, gross_after_discount: total, discount: '0.00' }, applied_promotions: [], promotion_suggestions: [] };
      }
      else if (/\/(config|brand)$/.test(url.pathname)) body = {};
      else if (url.pathname.endsWith('/availability/slots')) body = [{ id: 1, label: '12:00 – 14:00', start: '12:00', end: '14:00', available: true }];
      return route.fulfill({ json: body });
    });
    const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
    await page.goto(new URL('?shop=2', origin).href);
    await page.getByRole('button', { name: /accepter|compris/i }).first().click();
    await page.getByText('Food', { exact: true }).first().click();
    const open = async () => { await page.locator('.ws-card .ws-card__name').first().click(); await page.locator('.pdm-bcard__top').filter({ hasText: 'Pain' }).click(); };
    const box = name => page.getByRole('group', { name, exact: true }), bread = box('Votre pain');
    const cta = page.locator('.pdm-cta'), number = page.locator('.pdm-qty-stack .pdm-qty__val'), foot = page.locator('.pdm-qty-stack .pdm-qty__btn');
    const tap = async (name, sign, times = 1) => { while (times--) await bread.getByRole('group', { name, exact: true }).locator('.pdm-qty__btn').nth(sign > 0 ? 1 : 0).click(); };
    const counts = where => where.locator('.pdm-qty__val').allInnerTexts();

    // One person: one whole bread, and it is compulsory.
    await open();
    assert.equal(await cta.isDisabled(), true);
    await bread.getByRole('button', { name: 'Baguette', exact: true }).click();
    assert.equal(await cta.isEnabled(), true);
    // The breads follow the people: 2 share one, 3 get two, 7 get four.
    for (const [people, loaves] of [[2, 1], [3, 2], [4, 2], [5, 3], [6, 3], [7, 4]]) {
      await foot.last().click();
      assert.equal(await number.innerText(), String(people));
      assert.deepEqual(await counts(bread), [String(loaves), '0', '0']);
    }
    assert.equal(await bread.locator('.pdm-qty__btn:enabled').count(), 1, 'no fifth bread');
    // Another bread instead of one: the people stay seven.
    await tap('Baguette', -1);
    assert.match(await bread.innerText(), /3\/4/); assert.equal(await cta.isDisabled(), true);
    await tap('Ciabatta', 1);
    assert.equal(await number.innerText(), '7'); assert.deepEqual(await counts(bread), ['3', '0', '1']);
    assert.match(await cta.innerText(), /101,50/);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/bread-${width}.png` });
    await cta.click();
    await page.waitForFunction(() => !document.querySelector('.pdm'));
    for (let i = 0; i < 40 && quotes.at(-1)?.products.length !== 3; i++) await page.waitForTimeout(100);
    assert.deepEqual(quotes.at(-1).products.map(l => [l.quantity, l.menu_selection.steps.map(s => s.choice_ids)]), [[3, [[36]]], [1, [[38]]], [3, [[]]]]);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/basket-${width}.png` });

    // Until the menu is changed in TF Buddy, its two compulsory steps work as before.
    served = TODAY;
    await page.reload(); await page.getByText('Food', { exact: true }).first().click();
    await open(); await foot.last().click(); await foot.last().click();
    assert.match(await box('Une Baguette ?').innerText(), /0\/3/); assert.match(await box('Un Pain ?').innerText(), /0\/3/);
    assert.deepEqual(errors, []);
    await context.close(); console.log('PASS one bread for two people at width ' + width);
  })); } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
