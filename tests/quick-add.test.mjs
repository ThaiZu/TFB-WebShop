import { test } from 'node:test';
import assert from 'node:assert/strict';
import { needsChoice, promotedProducts, allergyCheck, plainLine } from '../webshop-quick-add.js';

test('« + » opens the sheet only when there is something to choose', () => {
  assert.equal(needsChoice({ id: 1, portions: false }), false);
  for (const more of [{ portions: true }, { has_menu_options: true }, { has_personalization: true }, { options: [{ id: 'x' }] }, { upsells: [{}] }, { id: 2200001 }]) {
    assert.equal(needsChoice({ id: 1, ...more }), true, JSON.stringify(more));
  }
  assert.equal(needsChoice({ id: '7' }, { promoted: new Set([7]) }), true);
});

test('an office menu has no menus, offers or personalization, but keeps its portions', () => {
  const office = { standard: false, promoted: new Set([7]) };
  assert.equal(needsChoice({ id: 7, has_menu_options: true, has_personalization: true }, office), false);
  assert.equal(needsChoice({ id: 7, portions: true }, office), true);
});

test('every product named by an available offer counts, whatever the kind of offer', () => {
  assert.deepEqual(promotedProducts([
    { is_available: true, items: [{ id_product: '1' }], reward_options: [{ id_product: 2 }] },
    { promotion_type: 'BUNDLE_PROMOTION', items: [{ id_product: 3 }] },
    { is_available: false, items: [{ id_product: 4 }] },
  ]), [1, 2, 3]);
  assert.deepEqual(promotedProducts(undefined), []);
});

test('marked allergens open the sheet when the product has one or its list is not certain', () => {
  const resolve = code => ({ EGG: 'eggs', MILK: 'milk' })[code] || null;
  assert.equal(allergyCheck({ allergens: ['EGG'] }, [], resolve), false);
  assert.equal(allergyCheck({ allergens: ['EGG'] }, ['eggs'], resolve), true);
  assert.equal(allergyCheck({ allergens: ['EGG'] }, ['milk'], resolve), false);
  assert.equal(allergyCheck({ allergens: ['???'] }, ['milk'], resolve), true);
  assert.equal(allergyCheck({ allergens: null }, ['milk'], resolve), true);
  assert.equal(allergyCheck({ allergens: [] }, ['milk'], resolve), false);
});

test('one more tap raises a plain line, never a menu, an offer or a line at another price', () => {
  const line = { line: 'a', productId: 5, options: [] };
  assert.equal(plainLine([line], '5-0'), line);
  for (const more of [{ promotion_group: 'g' }, { menu_selection: {} }, { bundleId: 1 }, { personalization_selection: {} }, { cross_sell_rule_id: 3 }, { options: [{ label: 'x' }] }, { id_product_portion: 2 }]) {
    assert.equal(plainLine([{ ...line, ...more }], '5-0'), undefined, JSON.stringify(more));
  }
});
