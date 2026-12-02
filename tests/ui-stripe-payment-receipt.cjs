const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const historicalRef = 'WEB-2-20260914-ABCDEF';
  const ordinaryRef = 'WEB-2-20261202-ABCDEF';
  const hostedReceipt = 'https://pay.stripe.com/receipts/payment/historical-test';
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
    args: ['--no-sandbox'],
  });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await context.addInitScript(() => {
      const now = Date.now();
      for (const [key, value] of Object.entries({ ws_auth_token: 'test', 'ws.lang': 'pl' })) {
        sessionStorage.setItem('ws.session.v1:' + key, JSON.stringify({ value, createdAt: now, expiresAt: now + 43200000 }));
      }
    });
    let receiptReads = 0;
    const statusChecks = [];
    const detail = ref => ({
      orderId: ref === historicalRef ? 10 : 11, orderRef: ref, source: 'webshop', status: 'picked_up',
      mode: 'collect', total: 18, itemsCount: 1, slot: { dateTime: '2026-09-20 12:00:00' },
      payment: { method: 'stripe', status: 'paid', stripeReceiptEligible: ref === historicalRef },
      billing: { mode: 'person' },
      items: [{ id: 1, name: 'Historical baguette', quantity: 1, unitGrossPrice: 18, totalGross: 18 }],
    });
    await context.route('**/api/v1/**', async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      let status = 200;
      let data = [];
      if (path.endsWith('/shops')) {
        data = [{ id: 2, name: 'Test shop', default_lang: 'pl', languages: 'pl,fr,nl', collect_enabled: 1 }];
      } else if (path.endsWith('/clients/auth/me')) {
        data = { user: { id: 7, email: 'test@example.invalid', firstName: 'Test', lastName: 'Client', postalCode: '00-001', activationRequired: false } };
      } else if (path.endsWith('/webshop/orders/me')) {
        data = [detail(historicalRef), detail(ordinaryRef)];
      } else if (path.endsWith('/webshop/transactions/me')) {
        data = { items: [], nextBefore: null };
      } else if (path.endsWith('/payment-receipt')) {
        assert.equal(path, '/api/v1/webshop/orders/' + historicalRef + '/payment-receipt');
        assert.equal(request.method(), 'GET');
        assert.equal(request.headers().authorization, 'Bearer test');
        receiptReads++;
        status = receiptReads === 1 ? 404 : 200;
        data = status === 200 ? { url: hostedReceipt } : { description: 'WEBSHOP_STRIPE_RECEIPT_UNAVAILABLE' };
      } else if (path.endsWith('/stripe-status')) {
        statusChecks.push(path);
        data = { status: 'paid', orderRef: ordinaryRef, amountMinor: 1800, currency: 'eur' };
      } else if (path.includes('/webshop/billing/orders/')) {
        data = { invoice: null, eligible: false };
      } else if (path.includes('/webshop/orders/WEB-')) {
        data = detail(path.split('/').pop());
      } else if (path.endsWith('/config') || path.endsWith('/brand')) {
        data = {};
      }
      await route.fulfill({ status, json: data });
    });
    await context.route(hostedReceipt, route => route.fulfill({ body: 'Stripe receipt fixture' }));

    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    await page.goto(process.env.WEBSHOP_TEST_URL || 'http://127.0.0.1:4177/?shop=2');
    await page.getByRole('button', { name: 'Konto', exact: true }).first().click();
    await page.getByRole('tab', { name: 'Moje transakcje', exact: true }).click();
    await page.getByText('Na tym koncie nie ma transakcji.', { exact: true }).waitFor();
    await page.getByRole('tab', { name: 'Moje zamówienia', exact: true }).click();

    async function openOrder(ref) {
      const card = page.locator('.ws-purchase-fold').filter({ hasText: ref });
      await card.locator('summary').click();
      await card.getByRole('button', { name: 'Szczegóły zamówienia', exact: true }).click();
      await page.getByText('Historical baguette', { exact: true }).first().waitFor();
    }

    await Promise.all([
      page.waitForResponse(response => response.url().endsWith(ordinaryRef + '/stripe-status')),
      openOrder(ordinaryRef),
    ]);
    assert.equal(await page.getByRole('button', { name: 'Potwierdzenie płatności', exact: true }).count(), 0);
    await page.locator('.ws-purchase-details').getByRole('button', { name: /Moje zamówienia/ }).click();
    await openOrder(historicalRef);
    const receiptButton = page.getByRole('button', { name: 'Potwierdzenie płatności', exact: true });
    assert.equal(receiptReads, 0);
    await receiptButton.click();
    await page.getByText('Potwierdzenie płatności jest niedostępne.', { exact: false }).waitFor();
    for (const [language, label] of [['fr', 'Confirmation de paiement'], ['nl', 'Betalingsbewijs'], ['pl', 'Potwierdzenie płatności']]) {
      await page.evaluate(lang => window.WSI18n.setLang(lang), language);
      await page.getByRole('button', { name: label, exact: true }).first().waitFor();
      assert.equal(await page.locator('.ws-purchase-details').getByRole('button', {
        name: /^(Confirmation de paiement|Betalingsbewijs|Potwierdzenie płatności)$/,
      }).count(), 1, 'Re-rendering the order must keep exactly one Stripe receipt button.');
    }
    await Promise.all([page.waitForURL(hostedReceipt), receiptButton.click()]);
    assert.equal(receiptReads, 2);
    assert.deepEqual(statusChecks, ['/api/v1/webshop/orders/' + ordinaryRef + '/stripe-status']);
    console.log('PASS: historical order opens Stripe confirmation without payment reconciliation or a transaction entry.');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
