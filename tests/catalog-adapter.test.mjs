import { test } from 'node:test';
import assert from 'node:assert/strict';
import { voucherProductPortions } from '../webshop-voucher-targets.js';
import { adaptShopCatalogue } from '../webshop-catalog-adapter.js';
const product = (overrides = {}) => ({
  inventory_initialized_at: '2026-09-09 00:00:00', id: 11, name: 'Cake', id_category: 3, is_active: 1, webshop_active: 1,
  click_and_collect: 1, office_delivery: 0, is_divisible: 0,
  category: { id: 3, name: 'Cakes', groups: [{id: 8, name: 'Bakery'}, {id: 9, name: 'Desserts'}] },
  webshop: { price_gross: '12.50', allergen_codes: ['milk'], ingredients: 'Milk' },
  portions: [{ id: 101, portion_type: 'ONE_HALF', is_active: 1, is_ready_for_sale: true, shop_price_gross: '7.00' }],
  availability_periods: [{id: 4, name: 'Summer', is_active: 1, webshop_active: 1}, {id: 5, name: 'All year', is_active: 1, webshop_active: 1}],
  ...overrides,
});
test('one response provides product groups as parents, categories as children, seasons and priced portions', () => {
  const result = adaptShopCatalogue([product(), product({id:12})], {mode:'collect'});
  assert.equal(result.products.length,2); assert.equal(result.categories.length,2);
  assert.equal(result.assortments.length,2);
  assert.deepEqual(result.products[0].groupIds,['8','9']);
  assert.equal(result.categories[0].kind, 'group');
  assert.equal(result.categories[0].id, 'group:8');
  assert.deepEqual(result.categories[0].subs.map((sub) => sub.id), ['category:3']);
  assert.deepEqual(result.products[0].seasons,['4','5']);
  assert.equal(result.products[0].portionOptions[1].price,7);
  assert.equal(result.products[0].portionOptions[1].id_product_portion,101);
});
test('product information survives catalogue adaptation, including empty fields and older responses', () => {
  const { products } = adaptShopCatalogue([
    product({ information_1: 'First < note', information_2: null }),
    product({ id: 12 }),
  ]);
  assert.equal(products[0].information_1, 'First < note');
  assert.equal(products[0].information_2, null);
  assert.equal(products[1].information_1, null);
  assert.equal(products[1].information_2, null);
});
test('category image supplied by the webshop API takes priority over local icon guesses', () => {
  const result = adaptShopCatalogue([product({category: {id: 3, name: 'Bread', webshop_image: {url: 'https://images.example/categories/3.webp'}, groups: []}})], {mode:'collect'});
  assert.equal(result.categories[0].img, 'https://images.example/categories/3.webp');
  assert.equal(result.categories[0].kind, 'category');
  assert.equal(result.categories[0].id, 'category:3');
});
test('group image supplied by the webshop API is used for the parent storefront tile', () => {
  const result = adaptShopCatalogue([product({category: {id: 3, name: 'Bread', groups: [{id: 8, name: 'Bakery', webshop_image: {url: 'https://images.example/groups/8.webp'}}]}})], {mode:'collect'});
  assert.equal(result.categories[0].img, 'https://images.example/groups/8.webp');
});
test('product image supplied by the webshop API takes priority over the local fallback', () => {
  const result = adaptShopCatalogue([product({webshop_image: {url: 'https://images.example/products/11.webp'}})], {mode:'collect'});
  assert.equal(result.products[0].img, 'https://images.example/products/11.webp');
});
test('the translated API name is displayed and base_name is its fallback', () => {
  assert.equal(adaptShopCatalogue([product({name: 'Ciasto', base_name: 'Cake'})]).products[0].name, 'Ciasto');
  assert.equal(adaptShopCatalogue([product({name: '', base_name: 'Cake'})]).products[0].name, 'Cake');
});
test('availability period image supplied by the webshop API takes priority over the local fallback', () => {
  const result = adaptShopCatalogue([product({availability_periods: [{
    id: 4, name: 'Summer', is_active: 1, webshop_active: 1,
    photo: {url: 'https://images.example/periods/4.webp'},
  }]})], {mode:'collect'});
  assert.equal(result.assortments[0].img, 'https://images.example/periods/4.webp');
});
test('channels, flags and missing prices never produce sellable fallback products', () => {
  for (const row of [product({webshop_active:0}),product({is_active:0}),product({webshop:{price_gross:null}}),product({webshop:{price_gross:0}})]) {
    assert.equal(adaptShopCatalogue([row]).products.length,0);
  }
  assert.equal(adaptShopCatalogue([product()],{mode:'delivery'}).products.length,0);
  assert.equal(adaptShopCatalogue([]).categories.length,0);
  assert.throws(()=>adaptShopCatalogue({}),/array/);
  assert.throws(()=>adaptShopCatalogue([{}]),/Incomplete/);
});
test('compositions are whole trays even when the catalogue also lists a priced half', () => {
  const [tray] = adaptShopCatalogue([product({has_composition: '1'})]).products;
  assert.equal(tray.has_composition, true);
  assert.equal(tray.portions, false);
  assert.deepEqual(tray.portionOptions, []);
  assert.equal(tray.price, 12.5);
  const target = portion => ({targets:{products:[{id:tray.id, portion}]}});
  assert.deepEqual(voucherProductPortions(target('ONE_HALF'), tray), []);
  assert.deepEqual(voucherProductPortions(target('WHOLE'), tray), [{value:'entier',label:'1/1'}]);
  assert.deepEqual(voucherProductPortions(target('ANY'), tray), [{value:null,label:null}]);
});

test('weighted products keep kg pricing and do not acquire piece portions', () => {
  const row=adaptShopCatalogue([product({is_divisible:1,webshop:{price_gross:19,allergen_codes:null}})]).products[0];
  assert.equal(row.price,19); assert.equal(row.is_weighted,true);
  assert.equal(row.portions,false); assert.equal(row.allergens,null);
});

test('uninitialized stock stays visible with a blocked availability state, including legacy 999', () => {
  const item = adaptShopCatalogue([product({inventory_initialized_at:null,in_stock:999})]).products[0];
  assert.equal(item.availability.status, 'uninitialized');
  assert.equal(item.availability.quantity_available, null);
});

test('bulk quantity shortcuts require explicit opt in from the catalogue', () => {
  for (const value of [undefined, null, false, 0, '0', 'false']) {
    assert.equal(adaptShopCatalogue([product({webshop_bulk_quantity_enabled:value})]).products[0].webshop_bulk_quantity_enabled, false);
  }
  for (const value of [true, 1, '1']) {
    assert.equal(adaptShopCatalogue([product({webshop_bulk_quantity_enabled:value})]).products[0].webshop_bulk_quantity_enabled, true);
  }
});

test('product order notes require explicit opt in from the catalogue', () => {
  for (const value of [undefined, null, false, 0, '0', 'false']) {
    assert.equal(adaptShopCatalogue([product({order_note_enabled:value})]).products[0].order_note_enabled, false);
  }
  for (const value of [true, 1, '1']) {
    assert.equal(adaptShopCatalogue([product({order_note_enabled:value})]).products[0].order_note_enabled, true);
  }
});

test('portion aliases only replace labels, with numeric fallbacks for older catalogues', () => {
  const half = product().portions[0];
  const localized = product({
    whole_display_label: ' Ganze Torte ',
    portions: [
      {...half, display_label: 'Halbe Torte'},
      {...half, id: 102, portion_type: 'ONE_QUARTER', display_label: ' ', shop_price_gross: '4.00'},
    ],
  });
  const [cake, legacy] = adaptShopCatalogue([localized, product({id: 12})]).products;
  assert.deepEqual(cake.portionOptions, [
    {v:'entier', label:'Ganze Torte', price:12.5},
    {v:'demi', label:'Halbe Torte', price:7, id_product_portion:101},
    {v:'quart', label:'1/4', price:4, id_product_portion:102},
  ]);
  assert.equal(legacy.portionOptions[1].label, '1/2');
  assert.equal(legacy.wholeLabel, '');
});

test('language changes refresh existing basket labels while preserving quantities and prices', async () => {
  const {displayBasketLine}=await import('../webshop-product-labels.js');
  const [cake]=adaptShopCatalogue([product({
    name:'Kuchen',whole_display_label:'Ganz',
    portions:[{...product().portions[0],display_label:'Hälfte'}],
  })]).products;
  const line={productId:11, name:'Gâteau', portion:'demi', id_product_portion:101, qty:3, price:7, options:[]};
  assert.deepEqual(displayBasketLine(line,cake),{...line,name:'Kuchen · Hälfte'});
  const whole={...line,id_product_portion:null,portion:'entier'};
  assert.deepEqual(displayBasketLine(whole,cake),{...whole,name:'Kuchen · Ganz'});
  const offer={...line,promotion_group:'offer'};
  assert.deepEqual(displayBasketLine(offer,cake),{...offer,name:'Kuchen',portion_label:'Hälfte'});
  const unavailable={...line,id_product_portion:999};
  assert.equal(displayBasketLine(unavailable,cake),unavailable);
});

test('a whole item missing from the current catalogue uses its localized quote name', async () => {
  const {displayBasketLine}=await import('../webshop-product-labels.js');
  const line={productId:11,name:'Beza',qty:2,price:8,options:[]};
  const item={id_product:11,product_name:'Baiser',portion_display_label:null};
  assert.deepEqual(displayBasketLine(line,null,item),{...line,name:'Baiser'});
  assert.equal(displayBasketLine({...line,portion:'entier'},null,item).name,'Baiser');
  assert.equal(displayBasketLine(line,null,{...item,id_product:12}),line);
  assert.equal(displayBasketLine(line,null,{...item,product_name:' '}),line);
  for (const special of [
    {...line,promotion_group:'offer'},
    {...line,personalization_selection:{option_ids:[3]}},
    {...line,portion:'demi',id_product_portion:101},
  ]) assert.equal(displayBasketLine(special,null,item),special);
  const half={...line,portion:'demi',id_product_portion:101};
  const quotedHalf={...item,id_product_portion:101,portion_display_label:'Hälfte'};
  assert.equal(displayBasketLine(half,null,quotedHalf).name,'Baiser · Hälfte');
  assert.equal(displayBasketLine(half,null,{...quotedHalf,id_product_portion:102}),half);
  assert.equal(displayBasketLine(half,null,{...quotedHalf,id_product_portion:null}),half);
  assert.equal(displayBasketLine(line,null,quotedHalf),line);
});

test('a missing catalogue portion uses only a matching, fully labelled quote for an ordinary line', async () => {
  const {displayBasketLine}=await import('../webshop-product-labels.js');
  const [cake]=adaptShopCatalogue([product()]).products;
  const line={productId:11,name:'Beza · Ćwiartka',portion:'quart',id_product_portion:102,qty:2,price:4,options:[]};
  const item={id_product:11,id_product_portion:102,product_name:'Baiser',portion_display_label:'Viertel'};
  assert.deepEqual(displayBasketLine(line,cake,item),{...line,name:'Baiser · Viertel'});
  for (const quote of [
    undefined, {...item,id_product:12}, {...item,id_product_portion:101},
    {...item,id_product:undefined}, {...item,id_product_portion:undefined},
    {...item,portion_display_label:null}, {...item,portion_display_label:'  '}, {...item,product_name:''},
  ]) assert.equal(displayBasketLine(line,cake,quote),line);
  for (const special of [
    {...line,id_product_portion:null}, {...line,productId:null},
    {...line,promotion_group:'offer'}, {...line,personalization_selection:{option_ids:[3]}},
    {...line,bundleOfferId:6},
  ]) assert.equal(displayBasketLine(special,cake,item),special);
});
