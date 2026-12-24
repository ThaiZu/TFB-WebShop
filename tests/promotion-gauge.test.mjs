import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gaugeCandidates, acceptedEntries, loadGaugeOffers, countForOffer, gaugeState, basketGauge, promotionSaving, offerLabel, optionKey } from '../webshop-promotion-gauge.js';

const suggestion = (over = {}) => ({ id_promotion: 2, name: '4 Quarts + 1', promotion_type: 'BUY_X_GET_Y', is_available: true, minimum_receipt_gross: null,
  trigger: { quantity: 4, quantity_unit: 'ITEM' }, reward: { delivery_mode: 'IMMEDIATE', type: 'FREE', quantity: 1 },
  reward_options: [[10, 1], [11, 2], [12, 3]].map(([id_product, id_product_portion]) => ({ id_product, id_product_portion, product_portion_type: 'ONE_QUARTER' })), ...over });
const line = (productId, id_product_portion, qty = 1, over = {}) => ({ line: `${productId}`, productId, id_product_portion, qty, ...over });
const [offer] = gaugeCandidates([suggestion()]);
const applied = (id, discount_total, over = {}) => ({ id_promotion: id, source: 'AUTOMATIC', applications_count: 1, discount_total, promotion_snapshot: { is_repeatable: true }, ...over });
const refused = () => Object.assign(new Error('x'), { code: 'WEBSHOP_PROMOTION_GROUP_INCOMPLETE' });

test('only item-count offers with an immediate reward get a gauge', () => {
  assert.equal(offer.size, 5);
  for (const over of [{ promotion_type: 'BUNDLE_PROMOTION' }, { trigger: { quantity: 1, quantity_unit: 'PIECE_FRACTION' } }, { is_available: false },
    { reward: { delivery_mode: 'VOUCHER', type: 'FREE', quantity: 1 } }, { minimum_receipt_gross: '20.00' }, { reward_options: [] }, { trigger: { quantity: 1.5, quantity_unit: 'ITEM' } }]) {
    assert.deepEqual(gaugeCandidates([suggestion(over)]), [], JSON.stringify(over));
  }
  assert.deepEqual(gaugeCandidates(undefined), []);
});
test('products are kept only when the API accepts them as bought and offered', async () => {
  const calls = [];
  const quote = async (basket, preview) => {
    calls.push(basket);
    if (preview) return { promotion_suggestions: [suggestion()] };
    assert.ok(basket.every(item => item.qty === 5 && item.promotion_id === 2 && item.promotion_group));
    if (basket.some(item => item.productId === 11)) throw refused();
  };
  const products = [10, 11, 12].map(id => ({ id }));
  const offers = await loadGaugeOffers({ quote, seeds: [{ id: 99 }], products, context: {} });
  assert.deepEqual(offers[0].pool.map(option => option.id_product), [10, 12]);
  const personal = await loadGaugeOffers({ quote, seeds: [{ id: 99 }], products: [{ id: 10, has_personalization: true }, { id: 12 }], context: {} });
  assert.deepEqual(personal[0].pool.map(option => option.id_product), [12]);
});
test('a network failure is never read as a refusal, and the calls are limited', async () => {
  await assert.rejects(loadGaugeOffers({ quote: async (b, preview) => { if (preview) return { promotion_suggestions: [suggestion()] }; throw new Error('offline'); }, seeds: [{ id: 1 }], products: [{ id: 10 }], context: {} }));
  let calls = 0;
  await acceptedEntries(Array.from({ length: 40 }, (_, i) => i), async () => { calls += 1; return false; });
  assert.ok(calls <= 12);
});
const shop = (pools, refusedIds) => {
  const suggestions = pools.map((ids, index) => suggestion({ id_promotion: index + 1, reward_options: ids.map(id_product => ({ id_product, id_product_portion: null })) }));
  const state = { calls: 0 };
  state.load = () => loadGaugeOffers({ context: {}, seeds: [{ id: 1 }], products: pools.flat().map(id => ({ id })), quote: async (basket, preview) => {
    if (preview) return { promotion_suggestions: suggestions };
    state.calls += 1;
    if (basket.some(item => refusedIds.includes(item.productId))) throw refused();
  } });
  return state;
};
const range = (from, count) => Array.from({ length: count }, (_, index) => from + index);
test('a refused offer never cuts the products of another one', async () => {
  const normal = shop([range(1, 23), range(100, 6)], []);
  assert.deepEqual((await normal.load()).map(item => item.pool.length), [23, 6]);
  assert.equal(normal.calls, 1, 'one call when everything is accepted');
  const mixed = shop([range(1, 6), range(100, 12)], range(1, 6));
  assert.deepEqual((await mixed.load()).map(item => [item.id, item.pool.length]), [[2, 12]]);
});
test('an offer is complete or absent, never partial', async () => {
  for (const [size, bad] of [[12, [3, 8]], [20, [2, 15]], [28, [5, 6]], [28, [1, 9, 17, 25]]]) {
    const state = shop([range(1, size)], bad), offers = await state.load();
    assert.ok(!offers.length || offers[0].pool.length === size - bad.length, `${size}/${bad}`);
    assert.ok(state.calls <= 31);
  }
});
test('counts ordinary lines of the offer only, without units used by another one', () => {
  const lines = [line(10, 1, 2), line(11, 2), line(10, null), line(12, 3, 1, { promotion_group: 'g' }), line(12, 3, 1, { personalization_selection: {} })];
  assert.equal(countForOffer(offer, lines), 3);
  const quote = { applied_promotions: [applied(7, '1.00', { protected_line_quantities: { 'k-0': '1.00000000' } })] };
  assert.equal(countForOffer(offer, lines, quote, (_, index) => `k-${index}`), 2);
});
test('the gauge fills, starts again after a full set, and shows the saving of the API', () => {
  assert.deepEqual(gaugeState(offer, 3), { filled: 3, missing: 2, saving: 0 });
  assert.deepEqual(gaugeState(offer, 5), { filled: 5, missing: 0, saving: 0 }, 'no saving is ever computed here');
  const quote = { applied_promotions: [applied(2, '6.30'), applied(2, '6.90'), applied(8, '1.00'), { id_promotion: 2, source: 'PERSONAL_B2B', discount_total: '9' }] };
  assert.deepEqual(gaugeState(offer, 6, quote), { filled: 1, missing: 4, saving: 13.2 });
  assert.equal(promotionSaving(quote), 14.2);
  const once = { applied_promotions: [applied(2, '6.30', { promotion_snapshot: { is_repeatable: false } })] };
  assert.deepEqual(gaugeState(offer, 6, once), { filled: 5, missing: 0, saving: 6.3 });
});
test('the basket shows the unfinished offer closest to its goal', () => {
  const [cookies] = gaugeCandidates([suggestion({ id_promotion: 9, trigger: { quantity: 1, quantity_unit: 'ITEM' }, reward_options: [{ id_product: 30 }] })]);
  const pick = lines => basketGauge([offer, cookies], lines, null, item => item.line);
  assert.equal(pick([]), null);
  assert.equal(pick([line(10, 1, 5)]), null, 'complete');
  assert.equal(pick([line(10, 1), line(30, null)]).offer.id, 9);
  assert.equal(pick([line(10, 1, 4), line(30, null)]).offer.id, 2);
  assert.equal(optionKey(30, undefined), '30-0');
});
test('labels', () => {
  const t = (key, values) => `${key}:${values.need}+${values.gift}`;
  assert.equal(offerLabel(offer, t), 'promotion.gauge.freeOne:4+1');
  assert.equal(offerLabel(offer, t, true), 'promotion.gauge.quartersOne:4+1');
  assert.equal(offerLabel({ ...offer, free: false, name: '2 Cookies !' }, t), '2 Cookies');
});
