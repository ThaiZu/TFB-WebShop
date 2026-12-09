import { test } from 'node:test';
import assert from 'node:assert/strict';
import { productInformation } from '../webshop-product-information.js';

const buche = {
  information_1: 'Bûche de Noël à la crème fraîche et au chocolat, finie en boutique.',
  information_2: 'Kerststronk met verse room en chocolade, afgewerkt in de winkel.',
};

test('le français lit information_1, le néerlandais information_2', () => {
  assert.equal(productInformation(buche, 'fr'), buche.information_1);
  assert.equal(productInformation(buche, 'nl'), buche.information_2);
  assert.equal(productInformation(buche, 'nl-BE'), buche.information_2);
});

test('les langues sans texte propre reçoivent le français', () => {
  assert.equal(productInformation(buche, 'en'), buche.information_1);
  assert.equal(productInformation(buche, 'pl'), buche.information_1);
  assert.equal(productInformation(buche, undefined), buche.information_1);
});

test('un texte absent ou vide ne montre rien, et le néerlandais ne retombe pas sur le français', () => {
  assert.equal(productInformation({ information_1: 'Brioche au beurre.', information_2: null }, 'nl'), null);
  assert.equal(productInformation({ information_1: '   ', information_2: '' }, 'fr'), null);
  assert.equal(productInformation({}, 'fr'), null);
  assert.equal(productInformation(null, 'fr'), null);
});

test('les espaces autour du texte sont retirés', () => {
  assert.equal(productInformation({ information_1: '  Brioche au beurre.\n' }, 'fr'), 'Brioche au beurre.');
});
