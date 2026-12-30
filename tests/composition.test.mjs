import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changeTray, putTray, trayCounts, trayLabel, traySummary } from '../webshop-composition.js';
import { needsChoice, plainLine } from '../webshop-quick-add.js';
import { planVoucherBasket } from '../webshop-voucher-basket.js';
import { linesUnavailableOn } from '../webshop-basket-day.js';

const tray = {
  version: 3, min_pieces: 20, max_pieces: 20,
  items: [
    { id: 8, id_product: 301, name: 'Thon', price_delta: '0.00', max_quantity: 12, is_available: true, lead_time: 2, allergen_codes: ['fish'] },
    { id: 2, id_product: 302, name: 'Club', price_delta: '0.50', max_quantity: null, is_available: true, allergen_codes: ['eggs'] },
    { id: 3, id_product: 303, name: 'Brie', price_delta: '0.10', max_quantity: null, is_available: false, allergen_codes: null }
  ]
};
test('when available products cannot meet the minimum the whole tray is unavailable', () => {
  const limited = { ...tray, items: [tray.items[0], tray.items[2]] };
  assert.equal(traySummary(limited, {}).unavailable, true);
  assert.equal(traySummary({ ...limited, min_pieces: 12 }, {}).unavailable, false);
});
test('limits are per tray and the definition may use a range', () => {
  assert.equal(traySummary(null, {}), null);
  assert.equal(traySummary({version:0, items:[]}, {}), null);
  const counts = {8:12, 2:4};
  assert.equal(traySummary(tray, counts).missing, 4);
  assert.equal(traySummary(tray, counts).valid, false);
  assert.equal(traySummary({...tray,min_pieces:16}, counts).valid, true);
  assert.equal(changeTray(tray, counts, 8, 1), counts);
  assert.equal(changeTray(tray, counts, 3, 1), counts);
  assert.equal(changeTray(tray, counts, 2, -1)[2], 3);
  assert.equal(traySummary(tray, {8:13,2:7}).valid,false);
  assert.equal(traySummary(tray, {8:12,2:9}).valid,false);
  const full = {8:12,2:8};
  assert.equal(changeTray(tray, full, 2, 1), full);
  const disabled = traySummary(tray, {8:12,2:7,3:1});
  assert.equal(disabled.valid,false);
  assert.ok(disabled.allergens.includes(null));
  assert.equal(changeTray(tray, {3:1}, 3, -1)[3],0);
});
test('summaries retain the selected lead time, allergens and per-tray supplements separately from the request', () => {
  const counts={8:12,2:8};
  const summary=traySummary(tray,counts);
  assert.ok(summary.valid && summary.full);
  assert.deepEqual(summary.allergens,['fish','eggs']);
  assert.equal(summary.leadTime,2);
  assert.equal(summary.delta,4);
  assert.equal((50+summary.delta)*2,108);
  assert.equal(trayLabel(summary.snapshot),'12 × Thon, 8 × Club');
  assert.deepEqual(summary.selection,{version:3,items:[{item_id:2,quantity:8},{item_id:8,quantity:12}]});
  assert.deepEqual(trayCounts(summary.selection),counts);
  assert.deepEqual(traySummary({...tray,items:[...tray.items].reverse()},counts).selection,summary.selection);
});
test('identity includes choice, version and note. An edit targets one basket line only', () => {
  const line = {line:'one',productId:10,qty:2,composition_selection:traySummary(tray,{8:12,2:8}).selection};
  const variant = {...line,line:'two',composition_selection:traySummary(tray,{8:11,2:9}).selection};
  const basket=putTray([line],variant,false);
  assert.equal(basket.length,2);
  const merged=putTray(basket,{...line,line:'three'},false);
  assert.equal(merged[0].line,'one');
  assert.equal(merged[0].qty,4);
  assert.equal(putTray(basket,{...line,note:'Separate'},false).length,3);
  assert.equal(putTray(basket,{...line,composition_selection:{...line.composition_selection,version:4}},false).length,3);
  assert.deepEqual(putTray(basket,{...line,qty:3},true),[{...line,qty:3},variant]);
  assert.equal(plainLine(basket,'10-0'),undefined);
  assert.deepEqual(linesUnavailableOn(basket,[],new Set(['10'])),[]);
});
test('voucher and quick-add require an explicit choice', () => {
  const product={id:10,has_composition:true};
  assert.equal(needsChoice(product),true);
  assert.equal(planVoucherBasket({targets:{products:[{id:10}]}},[product],[],'collect'),null);
});
