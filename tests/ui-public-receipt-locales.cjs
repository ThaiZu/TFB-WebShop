// Run against a local Vite preview with SITE_BASE=/ and a mocked receipt endpoint.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

const base = process.env.WEBSHOP_BASE || 'http://127.0.0.1:4173';
const token = 'a'.repeat(64);
const receipt = {
  has_customer: true, langue: 'nl', boutique: { timezone: 'Europe/Brussels' },
  transaction: { date: '2026-03-20T10:00:00Z', ticket: '123', total: 7.5, discount: 0.5 },
  travailles: ['peanuts', 'celery'],
  lignes: [{
    nom: { fr: 'Tarte', nl: 'Taart' }, qte: 2, prix: 4, total: 7.5, vieMinutes: 120,
    composition: { fr: { items: [['Crème', ['milk']]] } }, allergenes: ['milk', 'eggs'],
    cuisson: ['Cuire'], etapes: ['Couper'], stockage: 'Au frais',
  }],
};

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ locale: 'de-AT', serviceWorkers: 'block', viewport: { width: 320, height: 740 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    let calls = 0;
    await page.route('**/api/v1/**', route => {
      assert.equal(new URL(route.request().url()).pathname, '/api/v1/public/receipts/' + token);
      assert.equal(route.request().headers().authorization, undefined);
      return route.fulfill(++calls === 1 ? { status: 202, json: {} } : { json: receipt });
    });
    const select = lang => page.locator(`.receipt-languages button[lang="${lang}"]`).click();
    await page.goto(base + '/t/' + token);
    await page.getByText('Erneut versuchen').waitFor();
    await select('en');
    await page.getByRole('button', { name: 'Try again' }).click();
    await page.getByText('How would you like to view your receipt?').waitFor();
    assert.equal(await page.locator('.receipt-choice-actions a').first().getAttribute('href'), '/#receipt=' + token);
    await page.locator('a[href="#ticket"]').click();
    await page.locator('.receipt-total').waitFor();
    for (const [lang, title, currency, milk, day] of [
      ['en', 'Your receipt', '€7.50', 'Milk', 'Friday'],
      ['de', 'Ihr Kassenbon', '7,50 €', 'Milch', 'Freitag'],
      ['fr', 'Votre ticket', '7,50 €', 'Lait', 'vendredi'],
      ['nl', 'Uw kasticket', '€ 7,50', 'Melk', 'vrijdag'],
    ]) {
      await select(lang);
      await page.locator(`html[lang="${lang}"] .receipt-languages button[lang="${lang}"][aria-pressed=true]`).waitFor();
      assert.equal(await page.title(), title + ' · L’Atelier By');
      assert.equal(await page.locator('.receipt-total strong').textContent(), currency);
      assert.ok((await page.locator('.receipt-hero li').first().textContent()).includes(day));
      assert.ok((await page.locator('.receipt-freshness strong').textContent()).includes('13:00'));
      assert.equal(await page.locator('.receipt-product h3').textContent(), lang === 'nl' ? 'Taart' : 'Tarte');
      assert.equal(await page.locator(`.receipt-product p[lang="fr"] strong[lang="${lang}"]`).textContent(), milk);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, lang);
    }
    assert.equal(calls, 2, 'Only the initial request and explicit retry should fetch the receipt');
    await page.reload();
    await page.locator('html[lang="nl"] .receipt-total').waitFor();
    assert.deepEqual(errors, []);
    console.log('PASS public receipt FR/NL/EN/DE, retry, shop locale and manual selection, mobile width and fallback');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
