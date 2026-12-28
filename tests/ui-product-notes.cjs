const assert = require('node:assert/strict');
const {launch, shop} = require('./helpers/guest-store.cjs');

async function checkout(browser, width, noteProducts, promotion, changed = false) {
  const {page, cart, next, openCart, chooseSlot, submitContact, close} =
    await shop(browser, {width, noteProducts, promotion, changed});
  try {
    await page.locator('.ws-card .ws-card__name').first().click();
    await page.locator('.pdm-cta').waitFor();
    assert.equal(await page.locator('.pdm-note').count(), noteProducts.includes(11) ? 1 : 0);
    if (promotion) await page.locator('.pdm-promotion__card').click();
    await page.locator('.pdm-cta').click();
    await page.locator('.pdm-cta').waitFor({state:'detached'});
    await openCart();
    const notes = cart.locator('.ws-line__note');
    // Empty comments stay behind a link: one per product that accepts them, plus the order.
    const links = cart.locator('.ws-comment-link');
    assert.equal(await links.count(), noteProducts.length + 1);
    if (promotion) {
      const row = cart.locator('.ws-line--promotion');
      for (const name of ['Cola', 'Brioche']) {
        await row.locator('.ws-line__opt:visible').filter({hasText:name}).waitFor();
      }
    }
    if (noteProducts.length) {
      await links.first().click();
      assert.match(await notes.getAttribute('aria-label'), /Cola/);
      await notes.fill('Sans glace');
    }
    await links.last().click();
    await cart.locator('textarea').fill('Sac papier');
    await cart.locator('.ws-cta').click();
    await chooseSlot();
    await submitContact();
    assert.equal(await page.locator('.ws-summary-note').count(), noteProducts.length);
    // Simulate an administrator disabling the switch after the customer opened the cart.
    if (changed) await page.route('**/webshop/orders',route=>route.fulfill({status:422,json:{description:'ORDER_PRODUCT_NOTE_DISABLED'}}));
    const sent = page.waitForRequest(req=>req.url().endsWith('/webshop/orders'));
    await next.click();
    const body = (await sent).postDataJSON();
    assert.equal(body.note, 'Sac papier');
    for (const line of body.basket) {
      assert.equal(line.note, noteProducts.includes(line.productId) ? 'Sans glace' : null);
      assert.ok(!('order_note_enabled' in line));
    }
    if (changed) await page.getByText(/Un des produits n’accepte plus/).first().waitFor();
    else await page.locator('.ws-recover').waitFor();
    console.log('PASS product notes', {width, noteProducts, promotion, changed});
  } finally { await close(); }
}

(async()=>{
  const browser = await launch();
  try {
    await checkout(browser, 390, [], false);
    await checkout(browser, 390, [], true);
    await checkout(browser, 390, [12], true);
    await checkout(browser, 1440, [12], true, true);
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
