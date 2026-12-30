import { test } from 'node:test';
import assert from 'node:assert/strict';
import { automaticWebOffers, gaugeCandidates, acceptedEntries, loadGaugeOffers, countForOffer, gaugeState, basketGauge, promotionSaving, offerLabel, optionKey, offerCovers } from '../webshop-promotion-gauge.js';

const suggestion = (over = {}) => ({ id_promotion: 2, name: '4 Quarts + 1', promotion_type: 'BUY_X_GET_Y', is_available: true, minimum_receipt_gross: null,
  trigger: { quantity: 4, quantity_unit: 'ITEM' }, reward: { delivery_mode: 'IMMEDIATE', type: 'FREE', quantity: 1 },
  reward_options: [[10, 1], [11, 2], [12, 3]].map(([id_product, id_product_portion]) => ({ id_product, id_product_portion, product_portion_type: 'ONE_QUARTER' })), ...over });
const line = (productId, id_product_portion, qty = 1, over = {}) => ({ line: `${productId}`, productId, id_product_portion, qty, ...over });
const [offer] = gaugeCandidates([suggestion()]);
const applied = (id, discount_total, over = {}) => ({ id_promotion: id, source: 'AUTOMATIC', applications_count: 1, discount_total, promotion_snapshot: { is_repeatable: true }, ...over });
const refused = () => Object.assign(new Error('x'), { code: 'WEBSHOP_PROMOTION_GROUP_INCOMPLETE' });

test('only item-count offers with an immediate reward get a gauge', () => {
  assert.equal(offer.size, 5);
  for (const over of [{ promotion_type: 'BUNDLE_PROMOTION' }, { trigger: { quantity: 1, quantity_unit: 'PIECE_FRACTION', any_portion: false } }, { trigger: { quantity: 0.5, quantity_unit: 'PIECE_FRACTION', any_portion: true } }, { is_available: false },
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
  assert.deepEqual(personal[0].pool.map(option => option.id_product), [10, 12], 'its pieces without option do count');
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
  assert.equal(countForOffer(offer, [line(10, 1, 3, { personalization_selection: {}, personalization_combines: true })]), 3, 'options count once the API says so');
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
  assert.equal(offerLabel({ ...offer, free: false, name: '2 Cookies !' }, t), '2 Cookies');
});
// The live shops sell « 4 quarters + 1 » as « one whole cake in any portions, then a quarter ».
const [parts] = gaugeCandidates([suggestion({ trigger: { quantity: 1, quantity_unit: 'PIECE_FRACTION', any_portion: true } })]);
const W = (id, qty = 1) => line(id, null, qty, { portion: 'entier' }), H = (id, qty = 1) => line(id, 100 + id, qty, { portion: 'demi' }), Q = (id, qty = 1) => line(id, id - 9, qty, { portion: 'quart' });
test('a whole cake in any portions is counted in quarters', () => {
  assert.deepEqual([parts.need, parts.gift, parts.size], [4, 1, 5]);
  assert.ok(offerCovers(parts, 10, null) && offerCovers(parts, 10, 110) && offerCovers(parts, 10, 1));
  assert.ok(!offerCovers(parts, 99, null));
  assert.ok(offerCovers(offer, 10, 1) && !offerCovers(offer, 10, null), 'an offer counted in items keeps its exact portions');
  const { trigger, reward, ...rest } = suggestion({ trigger: { quantity: 1, quantity_unit: 'PIECE_FRACTION', any_portion: true } });
  assert.deepEqual(gaugeCandidates([{ ...rest, trigger, reward, reward_options: [{ id_product: 10, id_product_portion: 1, product_portion_type: 'ONE_QUARTER' }, { id_product: 11, id_product_portion: null }] }]), [], 'mixed rewards keep the card');
});
test('the portion gauge follows the answers read on the live API', () => {
  // [basket, times the API gave the reward, what the gauge shows out of 5]
  for (const [lines, filled] of [
    [[Q(10, 5)], 5], [[Q(10, 4)], 4], [[Q(10, 2), Q(11, 2), Q(12)], 5], [[W(10)], 4], [[W(10), Q(11)], 5], [[H(10, 2), Q(11)], 5],
    [[H(10), H(11), Q(12)], 5], [[H(10), Q(11, 2), Q(12)], 5], [[H(10), Q(11, 3)], 5], [[H(10, 3), Q(10)], 2], [[W(10, 2)], 4],
    [[W(10, 2), Q(10, 2)], 5], [[W(10, 2), Q(10)], 4], [[Q(10, 10)], 5], [[W(10), Q(10, 5)], 4], [[Q(10, 9)], 4], [[W(10), Q(10, 4)], 3],
    [[H(10)], 2], [[H(10, 3)], 4], [[], 0], [[W(99)], 0],
  ]) assert.equal(gaugeState(parts, countForOffer(parts, lines)).filled, filled, JSON.stringify(lines.map(l => [l.productId, l.portion, l.qty])));
});
test('a cake sold only whole counts as bought once the API says so', async () => {
  const portions = suggestion({ trigger: { quantity: 1, quantity_unit: 'PIECE_FRACTION', any_portion: true } });
  const products = [{ id: 10, cat: 5 }, { id: 11, cat: 5 }, { id: 12, cat: 5 }, { id: 13, cat: 5 }, { id: 14, cat: 5 }, { id: 15, cat: 6 }];
  const asked = [];
  const quote = async (basket, preview) => {
    if (preview) return { promotion_suggestions: [portions] };
    asked.push(basket);
    if (basket.some(item => item.productId === 14)) throw refused();
  };
  const [found] = await loadGaugeOffers({ quote, seeds: [{ id: 99 }], products, context: {} });
  assert.deepEqual(found.whole, [13], '14 is refused, 15 is in another category');
  assert.deepEqual(asked[1].filter(item => item.productId === 13).map(item => [item.qty, item.id_product_portion]), [[1, null]]);
  assert.ok(asked[1].filter(item => item.productId === 10).every(item => item.qty === 1 && item.id_product_portion === 1), 'with one offered portion');
  assert.equal(gaugeState(found, countForOffer(found, [W(13)])).filled, 4);
  assert.equal(gaugeState(found, countForOffer(found, [W(13), Q(10)])).filled, 5);
  assert.equal(countForOffer(found, [W(14)]), 0);
  // A failed call leaves the offer as it is.
  let calls = 0;
  const [kept] = await loadGaugeOffers({ quote: async (basket, preview) => { if (preview) return { promotion_suggestions: [portions] }; if (calls++) throw new Error('offline'); }, seeds: [{ id: 99 }], products, context: {} });
  assert.deepEqual([kept.pool.length, kept.whole], [3, []]);
});
test('the gauge does not wait for the check, which can only correct it', async () => {
  const portions = suggestion({ trigger: { quantity: 1, quantity_unit: 'PIECE_FRACTION', any_portion: true } });
  const products = [{ id: 10, cat: 5 }, { id: 11, cat: 5 }, { id: 12, cat: 5 }, { id: 13, cat: 5 }];
  for (const bad of [null, 11]) {
    const seen = [];
    let release;
    const held = new Promise(resolve => { release = resolve; });
    const quote = async (basket, preview) => {
      if (preview) return { promotion_suggestions: [portions] };
      if (basket.length === 3) await held; // the long call, with every product of the offer
      if (basket.some(item => item.productId === bad && item.qty === 5)) throw refused();
    };
    const loading = loadGaugeOffers({ quote, seeds: [{ id: 99 }], products, context: {}, onList: offers => seen.push(offers) });
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.deepEqual(seen[0][0].pool.map(option => option.id_product), [10, 11, 12], 'shown at once');
    assert.equal(gaugeState(seen[0][0], countForOffer(seen[0][0], [W(10)])).filled, 4);
    assert.deepEqual(seen.at(-1)[0].whole, [13]);
    release();
    const [offer] = await loading, shown = seen.length;
    assert.deepEqual(offer.pool.map(option => option.id_product), bad ? [10, 12] : [10, 11, 12]);
    assert.deepEqual(offer.whole, bad ? [11, 13] : [13]);
    await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(seen.length, shown, 'nothing comes after the confirmed list');
  }
});

test('automatic webshop offers respect the channel and activation without hiding threshold cards', () => {
  const valid = [suggestion(), suggestion({ sales_channel_scope: 'WEB_SHOP', activation_mode: 'AUTOMATIC' }),
    suggestion({ sales_channel_scope: 'BOTH', minimum_receipt_gross: '100.00', is_available: false })];
  const excluded = [{ activation_mode: 'VOUCHER_ONLY' }, { sales_channel_scope: 'POS' },
    { status: 'DRAFT' }, { is_active_now: false }].map(suggestion);
  assert.deepEqual(automaticWebOffers([...valid, ...excluded]), valid);
  assert.equal(gaugeCandidates([...valid, ...excluded]).length, 2);
});
