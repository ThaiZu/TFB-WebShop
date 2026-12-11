const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const serveBuild = require('./helpers/static-build.cjs');

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox']});
  try {
    const page = await browser.newPage({serviceWorkers: 'block'});
    let active = [{id: 2, name: 'Test A'}, {id: 3, name: 'Test B'}];
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.hostname === 'webshop.test' && !url.pathname.startsWith('/api/v1/')) {
        return serveBuild(route, path.resolve(__dirname, '../dist'));
      }
      if (url.pathname === '/api/v1/public/shops' && url.searchParams.get('webshop_enabled') === '1') {
        return route.fulfill({json: active});
      }
      return route.fulfill({json: []});
    });
    const picker = page.locator('.ws-shopselect');
    await page.goto('https://webshop.test/?shop=99');
    await picker.getByText('Test A').waitFor();
    assert.equal(await picker.locator('.ws-shopselect__card').count(), 2);
    const consent = page.locator('.ws-cookie-actions button').last();
    if (await consent.isVisible()) await consent.click();
    await picker.getByText('Test A').click();
    await picker.waitFor({state: 'detached'});
    active = active.slice(0, 1);
    await page.locator('.ws-nav__shopchip:visible,.ws-nav__shopplate:visible,.ws-shopbar__switch:visible').first().click();
    const switcher = page.locator('.ws-modal--switcher');
    await switcher.getByText('Test A').waitFor();
    await switcher.getByText('Test B').waitFor({state:'detached'});
    active = [];
    await page.goto('https://webshop.test/?shop=2&stripe=return&orderRef=WEB-2-20261211-ABCDEF');
    await page.locator('#ws-stripe-return-title').waitFor();
    assert.equal(await picker.locator('.ws-shopselect__card,.ws-shopselect__spinner').count(), 0);
    assert.equal(await picker.locator('h1').innerText(), await page.evaluate(() => window.WSI18n.t('ui.noActiveShops')));
    console.log('PASS: filtered directory, disabled link, refreshed switcher, empty directory, existing Stripe return');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
