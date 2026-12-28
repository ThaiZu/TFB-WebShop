import test from 'node:test';
import assert from 'node:assert/strict';
import { splitPortion, freeUnits, reductionsOnLines, shortAddress } from '../webshop-basket-lines.js';

test('the portion is shown apart from the name', () => {
  assert.deepEqual(splitPortion({ name: 'Abricot & Rhubarbe, 1/4', portion: 'quart' }), { name: 'Abricot & Rhubarbe', portion: '1/4' });
  assert.deepEqual(splitPortion({ name: 'Pommes, poires, 1/2', portion: 'demi' }), { name: 'Pommes, poires', portion: '1/2' });
});

test('a comma in the name of a product sold whole is not a portion', () => {
  assert.deepEqual(splitPortion({ name: 'Pommes, poires', portion: 'entier' }), { name: 'Pommes, poires', portion: '' });
  assert.deepEqual(splitPortion({ name: 'Pommes, poires', portion: null }), { name: 'Pommes, poires', portion: '' });
});

const line = (extra) => ({ quantity: '2', unit_gross_price: '6.90', free_quantity: '1.00000000', item_discount_value: '6.90', total_gross_value_after_discount: '6.90', ...extra });
test('the quote says how many units of a line are free', () => {
  assert.equal(freeUnits(line()), 1);
  assert.equal(freeUnits(line({ quantity: '10', free_quantity: '2.00000000', item_discount_value: '13.80', total_gross_value_after_discount: '55.20' })), 2);
  assert.equal(freeUnits(line({ quantity: '1', total_gross_value_after_discount: '0.00' })), 1);
});

test('a reduction that is not a whole free unit gives no free unit', () => {
  assert.equal(freeUnits(line({ free_quantity: '0.00000000' })), 0, '50 % off two units is not « one free »');
  assert.equal(freeUnits(line({ free_quantity: undefined })), 0);
  assert.equal(freeUnits(line({ free_quantity: '0.50000000', item_discount_value: '3.45', total_gross_value_after_discount: '10.35' })), 0);
  assert.equal(freeUnits(line({ item_discount_value: '3.45', total_gross_value_after_discount: '10.35' })), 0, 'half price on one unit');
  assert.equal(freeUnits(undefined), 0);
});

test('the promotion is not repeated above the total when the lines already show it', () => {
  assert.equal(reductionsOnLines({ remise: 6.9 }, [{ promotionDiscount: 0 }, { promotionDiscount: 6.9 }]), true);
  assert.equal(reductionsOnLines({ remise: 6.9 }, [{ promotionDiscount: 0 }]), false, 'nothing on the lines: keep the row');
  assert.equal(reductionsOnLines({ remise: 6.9, personal: 2 }, [{ promotionDiscount: 8.9 }]), false, 'the lines mix two reductions');
  assert.equal(reductionsOnLines({ remise: 0, bon: 5 }, [{ promotionDiscount: 5 }]), false, 'a voucher keeps its own row');
  assert.equal(reductionsOnLines({ remise: 0 }, []), false);
});

test('the pickup address is short: street and town', () => {
  assert.equal(shortAddress('Grand Route 20, 1325 Corbais'), 'Grand Route 20, Corbais');
  assert.equal(shortAddress('Rue du Test 1'), 'Rue du Test 1');
  assert.equal(shortAddress(null), '');
});
