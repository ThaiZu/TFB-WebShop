import test from 'node:test';
import assert from 'node:assert/strict';
import { scaleValue } from '../storefront-scale.js';

test('storefront sizes are 20 % smaller, with readable texts and usable buttons', () => {
  assert.equal(scaleValue('20px 10px', 'padding'), '16px 8px');
  assert.equal(scaleValue('24px', 'font-size'), '19.2px');
  assert.equal(scaleValue('14px', 'font-size'), '12px');
  assert.equal(scaleValue('11px', 'font-size'), '11px');
  assert.equal(scaleValue('44px', 'height'), '40px');
  assert.equal(scaleValue('34px', 'min-height'), '32px');
  assert.equal(scaleValue('360px', 'width'), '288px');
  assert.equal(scaleValue('1px', 'height'), '1px');
  assert.equal(scaleValue('calc(50% - 50vw)', 'left'), 'calc(50% - 50vw)');
  assert.equal(scaleValue("url('a-20px.svg') 10px", 'background'), "url('a-20px.svg') 8px");
});
