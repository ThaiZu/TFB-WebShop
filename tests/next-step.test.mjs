import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stepState, stepAfter } from '../webshop-next-step.js';

test('a step is full at its maximum, and needed until its minimum', () => {
  assert.equal(stepState(0, { required: true }), 'needed');
  assert.equal(stepState(1, { required: true }), 'done');
  assert.equal(stepState(0, { required: false }), 'open');
  assert.equal(stepState(1, { max: 3, required: true, min: 2 }), 'needed');
  assert.equal(stepState(2, { max: 3, required: true, min: 2 }), 'open');
  assert.equal(stepState(3, { max: 3, required: true, min: 2 }), 'done');
});
test('after a choice comes the next step to fill, then a forgotten one, then the button', () => {
  assert.equal(stepAfter(['done', 'needed', 'open'], 0), 1);
  assert.equal(stepAfter(['done', 'done', 'open'], 0), 2);
  assert.equal(stepAfter(['needed', 'done'], 1), 0);
  assert.equal(stepAfter(['done', 'done'], 0), -1);
  assert.equal(stepAfter(['open', 'done'], 1), -1, 'an optional step that was passed is not asked again');
  assert.equal(stepAfter(['open', 'needed'], 0), null, 'more choices are possible, or the choice was taken back');
});
