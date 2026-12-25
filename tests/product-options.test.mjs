import test from 'node:test';
import assert from 'node:assert/strict';
import { countedGroup, countedPieces, plainCount, changeCount, pieceSelection, pieceDelta } from '../webshop-options.js';

const options = [{ id: 3, name: 'Salade', price_delta: '0.00' }, { id: 4, name: 'Tomates', price_delta: '1.50' }];
const group = { id: 2, min_select: 0, max_select: 1, options };
const forced = { ...group, min_select: 1 };

test('pieces are counted only when each takes one option of one group at most', () => {
  assert.equal(countedGroup([group]), group);
  assert.equal(countedGroup([{ ...group, max_select: 2 }]), null);
  assert.equal(countedGroup([group, group]), null);
  assert.equal(countedGroup([]), null);
});
test('five pieces with different options make one line each', () => {
  let state = { counts: {}, qty: 1 };
  for (const id of [3, 3, 4, null]) state = changeCount(group, state.counts, state.qty, id, 1);
  assert.equal(state.qty, 5);
  assert.equal(plainCount(group, state.counts, state.qty), 2);
  const pieces = countedPieces(group, state.counts, state.qty);
  assert.deepEqual(pieces.map(piece => [piece.qty, pieceDelta(piece)]), [[2, 0], [2, 0], [1, 1.5]]);
  assert.deepEqual(pieces.map(piece => pieceSelection(piece, { version: 7 })), [{},
    { personalization_selection: { version: 7, option_ids: [3] } }, { personalization_selection: { version: 7, option_ids: [4] } }]);
  assert.equal(pieceSelection(pieces[1], { version: 7, combinable: true }).personalization_combines, true);
});
test('taking pieces away follows the option, and a required choice has no piece without one', () => {
  assert.deepEqual(changeCount(group, { 3: 2 }, 3, 3, -1), { counts: { 3: 1 }, qty: 2 });
  assert.deepEqual(changeCount(group, { 3: 2 }, 3, null, -1), { counts: { 3: 2 }, qty: 2 });
  assert.deepEqual(countedPieces(forced, {}, 1), []);
  assert.deepEqual(changeCount(forced, {}, 1, 4, 1), { counts: { 4: 1 }, qty: 1 });
  assert.deepEqual(changeCount(forced, { 4: 1 }, 1, 3, 1).qty, 2);
});
