import { test } from 'node:test';
import assert from 'node:assert/strict';
import { menuStepRequired, menuLinePrice, menuStepExtras, menuStepPending } from '../webshop-menu-price.js';

const slot = (id, deltas, rest = {}) => ({ id, required: false, kind: 'multi', min_select: 0, max_select: 1, choices: deltas.map((delta, i) => ({ id: id * 10 + i, delta })), ...rest });
const menu = (slots, rest = {}) => ({ id: 6, menu_id: 5, base_total: 8.1, price_modifier: 2, slots, ...rest });
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.001, `${a} != ${b}`);

test('the menu line announces the price paid with the compulsory drink', () => {
  const drink = slot(1, [1.9, 1.9, 1.9]), dessert = slot(2, [1.9, 1.9]);
  const bundle = menu([drink, dessert]);
  assert.equal(menuStepRequired(drink, bundle), true);
  assert.equal(menuStepRequired(dessert, bundle), false);
  near(menuLinePrice(bundle, 6.1), 10);
  assert.deepEqual(menuStepExtras(drink, bundle), { all: 0, each: [0, 0, 0] });
  assert.deepEqual(menuStepExtras(dessert, bundle), { all: 1.9, each: [0, 0] });
});

test('line price plus the supplement shown is always the price paid', () => {
  const drink = slot(1, [1.9, 2.5]), bundle = menu([drink]);
  near(menuLinePrice(bundle, 6.1), 10);
  assert.deepEqual(menuStepExtras(drink, bundle), { all: 0, each: [0, 0.6] });
  const pair = slot(1, [1, 1, 2], { required: true, min_select: 2, max_select: 2 }), two = menu([pair]);
  near(menuLinePrice(two, 6.1), 10.1);
  assert.deepEqual(menuStepExtras(pair, two).each, [0, 0, 1]);
});

test('the button asks for the price of the line before and after the drink is chosen', () => {
  const drink = slot(1, [1.9, 2.5]), dessert = slot(2, [1.9]), bundle = menu([drink, dessert]);
  near(menuStepPending(drink, bundle, 0), 1.9);
  assert.equal(menuStepPending(drink, bundle, 1), 0);
  assert.equal(menuStepPending(dessert, bundle, 0), 0);
  const pair = slot(1, [1, 2], { required: true, min_select: 2, max_select: 2 });
  assert.deepEqual([0, 1, 2].map(picked => menuStepPending(pair, menu([pair]), picked)), [2, 1, 0]);
});

test('a step that allows more choices than it asks keeps its supplement apart', () => {
  const sides = slot(1, [1.5, 1.5, 1.5], { required: true, min_select: 1, max_select: 3 }), bundle = menu([sides]);
  near(menuLinePrice(bundle, 6.1), 8.1);
  assert.equal(menuStepExtras(sides, bundle).all, 1.5);
});

test('a step the server marks as compulsory replaces the drink rule, empty steps are ignored', () => {
  const drink = slot(1, [1.9]), dessert = slot(2, [3], { required: true }), empty = slot(3, []);
  const bundle = menu([empty, drink, dessert]);
  assert.equal(menuStepRequired(drink, bundle), false);
  near(menuLinePrice(bundle, 6.1), 11.1);
  near(menuLinePrice(menu([empty, drink]), 6.1), 10);
  near(menuLinePrice({ id: 1, slots: [], price_modifier: 2 }, 6.1), 8.1);
});
