import test from 'node:test';
import assert from 'node:assert/strict';
import { menusPerChoice, shareMenuSteps } from '../webshop-menu-share.js';
import { stepNeed, menuLead, stepCounts, stepTotal, resizeMenus, changeMenuCount, menuPieces, menuPieceLine } from '../webshop-menu-count.js';
import { menuLinePrice, menuStepExtras, menuStepPending } from '../webshop-menu-price.js';

const PLATTER = 2200004;
const step = (rest = {}) => ({ id: 11, required: false, kind: 'multi', min_select: 0, max_select: 1,
  choices: [36, 37, 38].map(id => ({ id, product_id: id + 1000, delta: 0, lead_time: 0 })), ...rest });
const raw = (slots = [step()]) => ({ id: 8, menu_id: 7, version: 6, base_total: 14.5, slots });
const [menu] = shareMenuSteps(PLATTER, [raw()]), [bread] = menu.slots;

test('one bread for two people, rounded up', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 10].map(qty => stepNeed(bread, qty)), [1, 1, 2, 2, 3, 3, 4, 5]);
  assert.equal(stepNeed(step(), 7), 7, 'other steps keep one choice per menu');
});

test('only a platter with one optional bread step is shared', () => {
  assert.equal(menusPerChoice(bread), 2);
  const same = (id, bundle) => assert.deepEqual(shareMenuSteps(id, [bundle]), [bundle]);
  same(10, raw());
  same(PLATTER, raw([step({ required: true, min_select: 1 }), step({ id: 12, required: true, min_select: 1 })])); // the menu of today
  same(PLATTER, raw([step({ required: true, min_select: 1 })]));
  same(PLATTER, raw([step({ max_select: 2 })]));
  same(PLATTER, raw([step({ menus_per_choice: 3 })])); // the API decides
  assert.equal(shareMenuSteps(PLATTER, undefined), undefined);
});

test('the breads follow the number of people', () => {
  assert.deepEqual(resizeMenus(menu, { 11: { 36: 1 } }, 1, 2)[11], { 36: 1 });
  assert.deepEqual(resizeMenus(menu, { 11: { 36: 1 } }, 2, 7)[11], { 36: 4 });
  assert.deepEqual(stepCounts(bread, { 11: { 36: 2, 37: 2 } }, 5), { 36: 2, 37: 1 });
});

test('one bread more or less never changes the number of people', () => {
  assert.equal(menuLead(menu), null);
  let state = { counts: { 11: { 36: 4 } }, qty: 7 };
  assert.deepEqual(changeMenuCount(menu, state.counts, 7, bread, 37, 1), state, 'four breads are enough for seven');
  state = changeMenuCount(menu, state.counts, 7, bread, 36, -1);
  assert.deepEqual([state.qty, stepTotal(bread, state.counts, 7)], [7, 3]);
  state = changeMenuCount(menu, state.counts, 7, bread, 37, 1);
  assert.deepEqual([state.qty, stepCounts(bread, state.counts, 7)], [7, { 36: 3, 37: 1 }]);
});

test('seven platters are sent with exactly four breads', () => {
  const pieces = menuPieces(menu, { 11: { 36: 3, 37: 1 } }, 7);
  assert.deepEqual(pieces.map(piece => [piece.qty, menuPieceLine(menu, piece.picks, { id: PLATTER }).menu_selection.steps]), [
    [3, [{ step_id: 11, choice_ids: [36] }]], [1, [{ step_id: 11, choice_ids: [37] }]], [3, [{ step_id: 11, choice_ids: [] }]]]);
});

test('a supplement on a shared bread is shown apart, not in the price per person', () => {
  const [dear] = shareMenuSteps(PLATTER, [raw([step({ choices: [{ id: 36, delta: 1 }, { id: 37, delta: 1 }] })])]);
  assert.equal(menuLinePrice(dear, 14.5), 14.5);
  assert.equal(menuStepExtras(dear.slots[0], dear).all, 1);
  assert.equal(menuStepPending(dear.slots[0], dear, 0), 0);
});
