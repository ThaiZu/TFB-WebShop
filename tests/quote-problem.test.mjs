import test from 'node:test';
import assert from 'node:assert/strict';
import { quoteProblem } from '../webshop-quote-problem.js';

test('the checkout names what blocks the basket', () => {
  assert.equal(quoteProblem({ status: 'ready', error: '' }), null);
  assert.equal(quoteProblem({ status: 'loading', error: '' }), null);
  assert.deepEqual(quoteProblem({ status: 'voucherError', error: 'Code invalide' }), { text: 'Code invalide', voucher: true });
  for (const code of ['MENU_VOUCHER_NO_ELIGIBLE_PRODUCTS', 'WEBSHOP_VOUCHER_INVALID', 'OFFICE_OFFER_VOUCHER_CONFLICT'])
    assert.deepEqual(quoteProblem({ status: 'error', error: code }), { text: code, voucher: true });
  // A menu refusal stays on screen while the next price is loading.
  assert.deepEqual(quoteProblem({ status: 'loading', error: 'product_menu_unavailable' }), { text: 'menu.dateUnavailable' });
});

test('trying again is offered only when it can help', () => {
  for (const error of ['Failed to fetch', 'error.quote', 'Cart quote failed (HTTP 503).'])
    assert.deepEqual(quoteProblem({ status: 'error', error }), { text: error, retry: true });
  for (const error of ['PRODUCT_NOT_FOUND', 'OFFICE_DELIVERY_UNAVAILABLE', 'WEBSHOP_SELECTED_PROMOTION_UNAVAILABLE', 'WEBSHOP_PROMOTION_GROUP_INCOMPLETE'])
    assert.equal(quoteProblem({ status: 'error', error }).retry, false);
});

test('temporary HTTP failures with a service code still allow a new quote', () => {
  assert.deepEqual(quoteProblem({status:'error', error:'SERVICE_UNAVAILABLE', retryable:true}), {text:'error.quote', retry:true});
  assert.equal(quoteProblem({status:'error', error:'WEBSHOP_PROMOTION_SELECTION_CONFLICT'}).voucher, true);
});
