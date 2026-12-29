/* Several menus with different drinks, real storefront UI, controlled API. Does not create orders or payments. */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const origin = new URL(process.env.WEBSHOP_BROWSER_TEST_URL || 'https://webshop.tfbuddy.local');
const choice = (id, label) => ({ id, product_id: id + 100, label, delta: 1.9, lead_time: 0, img: null });
const MENU = { id: 6, base_portion_id: null, menu_id: 5, version: 5, menu_name: 'Menu Lunch', name: '& Boisson', base_total: 13.9, price_modifier: 2, slots: [
  { id: 8, label: 'Une boisson ?', required: false, kind: 'multi', min_select: 0, max_select: 1, choices: [choice(24, 'Cola'), choice(25, 'Zero'), choice(27, 'Fanta')] },
  { id: 9, label: '& Dessert ?', required: false, kind: 'multi', min_select: 0, max_select: 1, choices: [choice(29, 'Brownie'), choice(31, 'Tarte')] }] };

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE, args: ['--no-sandbox', '--host-resolver-rules=MAP webshop.tfbuddy.local 127.0.0.1'] });
  try { await Promise.all([1440, 390].map(async width => {
    const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width, height: 800 }, hasTouch: width < 500 });
    await context.addInitScript(() => { const createdAt = Date.now(); sessionStorage.setItem('ws.session.v1:ws.lang', JSON.stringify({ value: 'fr', createdAt, expiresAt: createdAt + 43200000 })); });
    const errors = [], quotes = [];
    await context.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url());
      if (![origin.hostname, 'tfb.tfbuddy.local'].includes(url.hostname)) return route.abort();
      if (!url.pathname.includes('/api/v1/')) return process.env.BUILD_DIR ? require('./helpers/static-build.cjs')(route, process.env.BUILD_DIR) : route.continue();
      let body = [];
      if (url.pathname.endsWith('/shops')) body = [{ id: 2, name: 'Test shop', default_lang: 'fr', languages: 'fr,nl', collect_enabled: 1, delivery_enabled: 1 }];
      else if (url.pathname.endsWith('/products/available')) body = [{ id: 10, name: 'Poke', id_category: 3, is_active: 1, webshop_active: 1, click_and_collect: 1, office_delivery: 1, is_divisible: 0, is_piece_based: 1, has_menu_options: true, category: { id: 3, name: 'Food', groups: [] }, webshop: { price_gross: '11.90', allergen_codes: [] }, portions: [], availability_periods: [], webshop_availability: { status: 'not_enforced', inventory_enforced: false, quantity_available: null } }];
      else if (url.pathname.endsWith('/products/10/menus')) body = [MENU];
      else if (url.pathname.endsWith('/cart/quote')) {
        const p = req.postDataJSON(); quotes.push(p);
        // Same rule as the API: one choice per step on a line.
        if (p.products.some(l => l.menu_selection?.steps.some(step => step.choice_ids.length > 1))) return route.fulfill({ status: 422, json: { description: 'MENU_SELECTION_INVALID' } });
        const price = l => ((13.9 + 1.9 * (l.menu_selection?.steps || []).reduce((n, step) => n + step.choice_ids.length, 0)) * l.quantity).toFixed(2);
        const total = p.products.reduce((sum, l) => sum + Number(price(l)), 0).toFixed(2);
        body = { items: p.products.map(l => ({ ...l, unit_gross_price: '15.80', total_gross_value_after_discount: price(l) })), totals: { gross_before_discount: total, gross_after_discount: total, discount: '0.00' }, applied_promotions: [], promotion_suggestions: [] };
      }
      else if (/\/(config|brand)$/.test(url.pathname)) body = {};
      else if (url.pathname.endsWith('/availability/slots')) body = [{ id: 1, label: '12:00 – 14:00', start: '12:00', end: '14:00', available: true }];
      return route.fulfill({ json: body });
    });
    const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
    await page.goto(new URL('?shop=2', origin).href);
    await page.getByRole('button', { name: /accepter|compris/i }).first().click();
    await page.getByText('Food', { exact: true }).first().click();
    const open = async () => { await page.locator('.ws-card .ws-card__name').first().click(); await page.locator('.pdm-bcard__top').filter({ hasText: '& Boisson' }).click(); };
    const step = name => page.getByRole('group', { name, exact: true }), drinks = step('Une boisson ?'), desserts = step('& Dessert ?');
    const cta = page.locator('.pdm-cta'), number = page.locator('.pdm-qty-stack .pdm-qty__val'), foot = page.locator('.pdm-qty-stack .pdm-qty__btn');
    const tap = async (box, name, sign, times = 1) => { while (times--) await box.getByRole('group', { name, exact: true }).locator('.pdm-qty__btn').nth(sign > 0 ? 1 : 0).click(); };
    const counts = box => box.locator('.pdm-qty__val').allInnerTexts();

    // One menu: the tiles, as before.
    await open();
    assert.equal(await page.locator('.pdm-menus .pdm-options__row').count(), 0);
    assert.equal(await drinks.locator('.pdm-step__choice').count(), 3);
    await drinks.getByRole('button', { name: 'Cola', exact: true }).click();
    assert.match(await cta.innerText(), /15,80/);
    // The second menu takes the same drink, and the counters replace the tiles.
    await foot.last().click();
    assert.deepEqual(await counts(drinks), ['2', '0', '0']);
    assert.deepEqual(await counts(desserts), ['0', '0']);
    assert.match(await cta.innerText(), /31,60/);
    // Back to one: the tile is still chosen.
    await foot.first().click();
    assert.equal(await drinks.getByRole('button', { name: 'Cola', exact: true }).getAttribute('aria-pressed'), 'true');
    // Ten menus, 4 + 3 + 3 drinks and two kinds of dessert.
    for (let i = 0; i < 3; i++) await foot.last().click();
    await tap(drinks, 'Zero', 1, 3); await tap(drinks, 'Fanta', 1, 3);
    assert.equal(await number.innerText(), '10', 'a drink more is a menu more');
    assert.deepEqual(await counts(drinks), ['4', '3', '3']);
    await tap(desserts, 'Brownie', 1, 5); await tap(desserts, 'Tarte', 1, 5);
    assert.equal(await desserts.locator('.pdm-qty__btn:enabled').count(), 2, 'no more desserts than menus');
    assert.match(await cta.innerText(), /177,00/);
    assert.ok(await page.evaluate(() => { const s = document.querySelector('.pdm-scroll'); return s.scrollWidth <= s.clientWidth + 1; }), 'the counters fit the sheet');
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/count-${width}.png` });
    await cta.click();
    await page.waitForFunction(() => !document.querySelector('.pdm'));
    const steps = [[4, 24, 29], [1, 25, 29], [2, 25, 31], [3, 27, 31]];
    for (let i = 0; i < 40 && quotes.at(-1)?.products.length !== 4; i++) await page.waitForTimeout(100);
    assert.deepEqual(quotes.at(-1).products.map(l => [l.quantity, ...l.menu_selection.steps.flatMap(s => s.choice_ids)]), steps);
    assert.equal(new Set(quotes.at(-1).products.map(l => l.line_key)).size, 4);

    // The number first: the drinks must then be shared out before the sheet accepts it.
    await open();
    await foot.last().click(); await foot.last().click();
    assert.match(await drinks.innerText(), /0\/3/);
    await tap(drinks, 'Zero', 1); await tap(drinks, 'Fanta', 1);
    assert.match(await drinks.innerText(), /2\/3/); assert.equal(await cta.isDisabled(), true);
    assert.match(await cta.innerText(), /47,40/, 'the price counts the drink still to choose');
    await tap(drinks, 'Fanta', 1); assert.equal(await cta.isEnabled(), true); assert.equal(await number.innerText(), '3');
    // A quick double tap on « − » down to one menu does not pick another drink.
    await tap(drinks, 'Zero', -1);
    const minus = await drinks.getByRole('group', { name: 'Fanta', exact: true }).locator('.pdm-qty__btn').first().boundingBox();
    await page.mouse.dblclick(minus.x + minus.width / 2, minus.y + minus.height / 2);
    assert.equal(await number.innerText(), '1');
    assert.equal(await drinks.getByRole('button', { name: 'Fanta', exact: true }).getAttribute('aria-pressed'), 'true');
    assert.deepEqual(errors, []);
    await context.close(); console.log('PASS menus with different drinks at width ' + width);
  })); } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
