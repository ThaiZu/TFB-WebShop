import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { categoryRank, drawingKey, periodWindow } from '../webshop-category-display.js';
import { adaptShopCatalogue } from '../webshop-catalog-adapter.js';
import { searchProducts } from '../webshop-product-search.js';
import { phoneTooShort, quickValid } from '../webshop-quick.js';
import { linesUnavailableOn, basketDayMessage } from '../webshop-basket-day.js';
import { orderLines, saveOrderLines, readOrderLines, acceptedTotalMinor } from '../webshop-order-lines.js';

const period = (id, name, start_date, end_date, from_md, to_md, is_recurring = 1) => ({ id, name, start_date, end_date, from_md, to_md, is_recurring, is_active: 1, webshop_active: 1 });
const noel = period(8, 'Noël & Nouvel An', '2025-10-18', '2026-01-15', 1018, 115);
const epiphanie = period(10, 'Épiphanie', '2025-11-01', '2026-01-15', 1101, 115);
const row = (id, name, category, groups = [], availability_periods = []) => ({ id, name, id_category: category.id, category: { groups, ...category },
  is_active: 1, webshop_active: 1, click_and_collect: 1, is_piece_based: 1, portions: [], availability_periods,
  webshop: { price_gross: '5.00', allergen_codes: [] }, webshop_availability: { status: 'not_enforced', inventory_enforced: false } });

test('a recurring period over New Year keeps its dates every year and ends by itself', () => {
  assert.deepEqual(periodWindow(noel, '2026-12-23'), { start: '2026-10-18', end: '2027-01-15' });
  assert.deepEqual(periodWindow(noel, '2027-01-15'), { start: '2026-10-18', end: '2027-01-15' });
  assert.equal(periodWindow(noel, '2027-01-16'), null);
  assert.equal(periodWindow(noel, '2026-10-17'), null);
  assert.deepEqual(periodWindow(period(1, 'Été', '', '', 601, 831), '2026-07-02'), { start: '2026-06-01', end: '2026-08-31' });
  assert.equal(periodWindow(period(1, 'Unique', '2026-02-01', '2026-02-14', 201, 214, 0), '2026-02-15'), null);
  assert.deepEqual(periodWindow({ id: 1 }, '2026-02-15'), {});
});

test('catalogue sorts periods by start date and categories in the agreed order, in any language', () => {
  const groups = [['Boissons', 25], ['Épicerie', 28], ['Traiteur', 26], ['Fêtes & Occasions', 34], ['Biscuiterie', 31], ['Quiches', 32], ['Tartes', 27], ['Pâtisserie', 33], ['Boulangerie', 29], ['Viennoiserie', 30], ['Nouveau', 99]];
  const rows = groups.map(([name, id], i) => row(100 + i, 'P' + i, { id: 1000 + i, name: 'X' + i }, [{ id, name: 'pl-' + name, base_name: name }], i ? [] : [epiphanie, noel]));
  const { categories, assortments } = adaptShopCatalogue(rows, { mode: 'collect', date: '2026-12-23' });
  assert.deepEqual(categories.map(c => c.label.slice(3)), ['Viennoiserie', 'Boulangerie', 'Pâtisserie', 'Tartes', 'Quiches', 'Traiteur', 'Fêtes & Occasions', 'Biscuiterie', 'Épicerie', 'Boissons', 'Nouveau']);
  assert.deepEqual(assortments.map(a => [a.label, a.end]), [['Noël & Nouvel An', '2027-01-15'], ['Épiphanie', '2027-01-15']]);
  assert.deepEqual(adaptShopCatalogue(rows, { date: '2027-02-01' }).assortments, []);
  assert.equal(categoryRank('Pain'), categoryRank('Boulangerie'));
});

test('products without a photo get the drawing of their own category', () => {
  assert.deepEqual(['Quiches', 'Tartissières - 12Ø', 'Croutes Fruits Frais', 'Viennoiserie Ind.', 'Petite Boulangerie', 'Financier', 'Sandwiches garnis', 'Entremets - Individuel'].map(drawingKey),
    ['quiches', 'tartes', 'tartes', 'viennoiserie', 'boulangerie', 'biscuiterie', 'traiteur', 'patisserie']);
  for (const key of ['quiches', 'tartes', 'viennoiserie', 'boulangerie', 'biscuiterie', 'traiteur', 'patisserie'])
    assert.ok(fs.existsSync(new URL(`../public/assets/category_icons/${key}.png`, import.meta.url)), key);
});

test('small words do not hide results, and the period of a product counts', () => {
  const products = [{ id: 1, name: 'Bûche Chocolat', cat: 'Bûches Noël & Nouvel An' }, { id: 2, name: 'Quiche saumon', cat: 'Quiches' }, { id: 3, name: 'Pain de campagne', cat: 'Pain' }];
  const find = q => searchProducts(products, q, p => p.cat).map(p => p.id);
  assert.deepEqual(find('bûche de noël'), [1]);
  assert.deepEqual(find('quiche au saumon'), [2]);
  assert.deepEqual(find('quiche au chocolat'), []);
  assert.deepEqual(find('de'), [3]);
});

test('an incomplete phone number is refused, a complete one is not', () => {
  const contact = (phone, phonePrefix = '+32') => ({ firstName: 'A', lastName: 'B', phone, phonePrefix });
  for (const phone of ['470 12 34', '0470 12 34 5', '02 345 67 8']) assert.equal(phoneTooShort(contact(phone)), true, phone);
  for (const phone of ['470 12 34 56', '0470 12 34 56', '02 345 67 89', '04 221 12 34', '+32 470 12 34 56', '']) assert.equal(phoneTooShort(contact(phone)), false, phone);
  assert.equal(quickValid(contact('470 12 34 5')), false);
  assert.equal(quickValid(contact('470 12 34 56')), true);
  assert.equal(phoneTooShort(contact('6 12 34 56 78', '+33')), false);
  assert.equal(quickValid(contact('0470/12.34.56')), true, 'the usual Belgian spelling');
  assert.equal(phoneTooShort(contact('0470/12.34')), true);
});

test('a change of day only takes out what the shop does not sell then', () => {
  const basket = [{ line: 1, productId: 1, name: 'Bûche', qty: 1 }, { line: 2, productId: 2, name: 'Pain', qty: 2 }, { line: 3, productId: 3, name: 'Tarte', qty: 1 }];
  const products = [{ id: 1, availability: { status: 'out_of_stock', quantity_available: 0 } }, { id: 2, availability: { status: 'not_enforced' } }];
  assert.deepEqual(linesUnavailableOn(basket, products, new Set(['1', '2', '3'])).map(l => l.line), [1, 3]);
  assert.deepEqual(linesUnavailableOn(basket, products, new Set(['1', '2'])).map(l => l.line), [1], 'sold only inside a menu');
  const t = (key, values = {}) => JSON.parse(fs.readFileSync(new URL('../public/locales/fr.json', import.meta.url)))[key].replace(/\{(\w+)\}/g, (_, k) => values[k]);
  assert.equal(basketDayMessage([basket[0]], basket.slice(1), products, t, 'fr-BE').join(' '), 'Bûche n’est pas disponible ce jour-là et a été retiré. Vos 3 autres articles restent dans le panier.');
  assert.equal(basketDayMessage(basket.slice(0, 2), basket.slice(2), products, t, 'fr-BE').join(' '), 'Bûche et Pain ne sont pas disponibles ce jour-là et ont été retirés. Votre autre article reste dans le panier.');
  assert.match(basketDayMessage(basket, [], products, t, 'fr-BE').join(' '), /Votre panier est vide\.$/);
  assert.match(basketDayMessage([{ ...basket[0], promotion_group: 'g' }], basket.slice(1), products, t, 'fr-BE')[1], /offre/);
  assert.equal(basketDayMessage([], basket.slice(1), products, t, 'fr-BE'), null);
  const few = [{ id: 2, availability: { status: 'available', quantity_available: 1 } }];
  assert.deepEqual(basketDayMessage([], basket, few, t, 'fr-BE'), ['Il ne reste pas assez de Pain ce jour-là : réduisez la quantité.']);
});

test('the guest confirmation keeps names, quantities and prices, never the comments', () => {
  const lines = orderLines([{ quantity: 2, price: 9, line: { name: 'Pain', note: 'secret', options: [{ label: 'Tranché' }] }, lines: [], isPromotion: false }]);
  assert.deepEqual(lines, [{ name: 'Pain', quantity: 2, unitGrossPrice: 4.5, totalGross: 9, options: [{ label: 'Tranché' }] }]);
  saveOrderLines('WEB-1', lines);
  assert.deepEqual(readOrderLines('WEB-1'), lines);
  assert.deepEqual(readOrderLines('WEB-2'), []);
  assert.equal(acceptedTotalMinor('WEB-1'), null);
  saveOrderLines('WEB-3', lines, 8.25);
  assert.equal(acceptedTotalMinor('WEB-3'), 825);
  assert.deepEqual(readOrderLines('WEB-3'), lines);
});
