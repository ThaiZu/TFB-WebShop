import test from 'node:test';
import assert from 'node:assert/strict';
import { newRow, glideDistance, glideStep } from '../webshop-basket-glide.js';

test('only a product added to a basket already in use is new', () => {
  assert.equal(newRow(['a', 'b'], ['a', 'b', 'c']), 'c');
  assert.equal(newRow(['a'], ['a', 'b', 'c']), 'c', 'the last one when several come together');
  assert.equal(newRow(['a', 'b'], ['a', 'b']), null, 'a new quantity or a new price');
  assert.equal(newRow(['a', 'b'], ['b']), null, 'a product taken out');
  assert.equal(newRow(null, ['a', 'b']), null, 'a restored basket');
  assert.equal(newRow([], ['a']), null, 'the first product is already at the top');
});

test('the basket moves only as far as needed to show the line', () => {
  const view = { top: 0, bottom: 500 };
  assert.equal(glideDistance({ top: 100, bottom: 180 }, view), 0, 'already in view');
  assert.equal(glideDistance({ top: 460, bottom: 540 }, view), 40);
  assert.equal(glideDistance({ top: -30, bottom: 50 }, view), -30);
  assert.equal(glideDistance({ top: 200, bottom: 900 }, view), 200, 'a line taller than the view stops at its top');
  assert.equal(glideDistance({ top: -100, bottom: 600 }, view), 0, 'and does not go back and forth');
});

// The whole movement, at 60 images per second.
function run(distance) {
  let left = distance, v = 0, seconds = 0, fastest = 0;
  while (Math.abs(left) >= 0.5 && seconds < 20) { const step = glideStep(left, v, 1 / 60); v = step.v; left -= step.move; seconds += 1 / 60; fastest = Math.max(fastest, v); }
  return { left, seconds, fastest };
}
test('it starts and arrives softly, at the approved speed', () => {
  const { left, seconds, fastest } = run(264);
  assert.ok(Math.abs(left) < 0.5);
  assert.ok(seconds > 0.9 && seconds < 2.2, 'about one second in the approved mockup: ' + seconds);
  assert.ok(fastest <= 300);
  assert.ok(run(-264).left > -0.5, 'upwards too');
  assert.ok(glideStep(3, 300, 0.05).move <= 3, 'never past the line');
});
