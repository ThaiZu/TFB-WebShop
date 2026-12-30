import test from 'node:test';
import assert from 'node:assert/strict';
import { menuCountable, menuLead, stepCounts, stepTotal, resizeMenus, changeMenuCount, crossPieces, menuPieces, menuPieceLine } from '../webshop-menu-count.js';

const slot = (id, n, rest = {}) => ({ id, required: false, kind: 'multi', min_select: 0, max_select: 1,
  choices: Array.from({ length: n }, (_, i) => ({ id: id * 10 + i, product_id: id * 100 + i, delta: 1.9, lead_time: i })), ...rest });
const drink = slot(1, 3), dessert = slot(2, 2), menu = { id: 6, menu_id: 5, version: 4, base_total: 13.9, slots: [drink, dessert] };
const shape = pieces => pieces.map(piece => [piece.qty, ...piece.picks.map(pick => pick.choice.id)]);

test('menus are counted when each step takes one choice', () => {
  assert.equal(menuCountable(menu), true);
  assert.equal(menuCountable({ ...menu, menu_id: null }), false);
  assert.equal(menuCountable({ ...menu, slots: [drink, slot(3, 2, { max_select: 2 })] }), false);
  assert.equal(menuCountable({ ...menu, slots: [] }), false);
  assert.equal(menuCountable(null), false);
  assert.equal(menuLead(menu), drink);
});

test('ten menus with the same drink, then three drinks', () => {
  let state = { counts: resizeMenus(menu, { 1: { 10: 1 } }, 1, 10), qty: 10 };
  assert.deepEqual(state.counts[1], { 10: 10 });
  const tap = (id, delta, times) => { while (times--) state = changeMenuCount(menu, state.counts, state.qty, drink, id, delta); };
  tap(10, -1, 6); assert.equal(state.qty, 4);
  tap(11, 1, 3); tap(12, 1, 3);
  assert.equal(state.qty, 10);
  assert.deepEqual(shape(menuPieces(menu, state.counts, state.qty)), [[4, 10], [3, 11], [3, 12]]);
});

test('a number chosen first is filled before more menus are added', () => {
  let state = { counts: {}, qty: 3 };
  for (const id of [10, 11]) state = changeMenuCount(menu, state.counts, state.qty, drink, id, 1);
  assert.deepEqual([state.qty, stepTotal(drink, state.counts, 3)], [3, 2]);
  state = changeMenuCount(menu, state.counts, state.qty, drink, 11, -1);
  assert.deepEqual([state.qty, stepTotal(drink, state.counts, 3)], [3, 1], 'a wrong tap does not remove a menu');
  for (const id of [11, 12, 12]) state = changeMenuCount(menu, state.counts, state.qty, drink, id, 1);
  assert.equal(state.qty, 4);
});

test('desserts never exceed the menus, and come back with them', () => {
  let state = { counts: { 1: { 10: 2 }, 2: { 20: 1, 21: 1 } }, qty: 2 };
  assert.equal(changeMenuCount(menu, state.counts, 2, dessert, 20, 1).qty, 2);
  assert.deepEqual(changeMenuCount(menu, state.counts, 2, dessert, 20, 1).counts, state.counts);
  state = changeMenuCount(menu, state.counts, 2, drink, 10, -1);
  assert.deepEqual([state.qty, stepCounts(dessert, state.counts, 1)], [1, { 20: 1 }]);
  state = changeMenuCount(menu, state.counts, 1, drink, 11, 1);
  assert.deepEqual([state.qty, stepCounts(dessert, state.counts, 2)], [2, { 20: 1, 21: 1 }]);
});

test('new menus keep the choice only when all had the same', () => {
  assert.deepEqual(resizeMenus(menu, { 1: { 10: 1, 11: 1 }, 2: { 20: 2 } }, 2, 5), { 1: { 10: 1, 11: 1 }, 2: { 20: 5 } });
  assert.deepEqual(resizeMenus(menu, { 1: { 10: 2 }, 2: { 20: 1 } }, 2, 3), { 1: { 10: 3 }, 2: { 20: 1 } });
  assert.equal(stepTotal(drink, { 1: { 10: 4, 11: 3 } }, 5), 5);
});

test('drinks and desserts make the fewest lines, every menu counted once', () => {
  const pieces = menuPieces(menu, { 1: { 10: 4, 11: 3, 12: 3 }, 2: { 20: 5, 21: 4 } }, 10);
  assert.deepEqual(shape(pieces), [[4, 10, 20], [1, 11, 20], [2, 11, 21], [2, 12, 21], [1, 12]]);
  assert.deepEqual(crossPieces([{ qty: 2, options: ['a'] }, { qty: 1, options: [] }], [{ qty: 1, picks: [1] }, { qty: 2, picks: [2] }]),
    [{ qty: 1, options: ['a'], picks: [1] }, { qty: 1, options: ['a'], picks: [2] }, { qty: 1, options: [], picks: [2] }]);
});

test('each line sends one choice per step', () => {
  const [line] = menuPieces(menu, { 1: { 12: 2 } }, 2).map(piece => menuPieceLine(menu, piece.picks, { id: 9, lead_time: 1 }));
  assert.deepEqual(line, { menu_selection: { menu_id: 5, version: 4, formula_id: 6, steps: [{ step_id: 1, choice_ids: [12] }, { step_id: 2, choice_ids: [] }] },
    lead_time: 2, menu_product_ids: [9, 102], bundleSlots: { 1: [12] } });
});

test('when option counters set quantity, changing drinks must preserve all configured menu pieces', () => {
  const full = { 1: {10:2} };
  assert.deepEqual(changeMenuCount(menu, full, 2, drink, 11, 1, false), {counts:full,qty:2});
  const split = changeMenuCount(menu, full, 2, drink, 10, -1, false);
  assert.equal(split.qty,2);
  assert.equal(stepTotal(drink,split.counts,2),1);
  const completed = changeMenuCount(menu, split.counts, 2, drink, 11, 1, false);
  assert.deepEqual(shape(menuPieces(menu, completed.counts, 2)), [[1,10],[1,11]]);
});
