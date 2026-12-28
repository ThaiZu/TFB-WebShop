import {planVoucherBasket} from '../webshop-voucher-basket.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {voucherProductPortions} from '../webshop-voucher-targets.js';
import {validateVoucherPage} from '../webshop-vouchers-api.js';

const product={id:101,cat_id:81125,portionOptions:[{v:'entier'},{v:'demi',id_product_portion:2},{v:'quart',id_product_portion:3}]};
test('category voucher matches a product independently of the chosen portion',()=>{
 const voucher={targets:{products:[],categories:[{id:81125,portion:'ONE_QUARTER'}]}};
 assert.deepEqual(voucherProductPortions(voucher,{...product,portion:'entier'}),[{value:'quart',label:'1/4'}]);
 assert.deepEqual(voucherProductPortions(voucher,{...product,portion:'demi'}),[{value:'quart',label:'1/4'}]);
 assert.deepEqual(voucherProductPortions(voucher,{...product,cat_id:99}),[]);
 assert.deepEqual(voucherProductPortions(voucher,{...product,portionOptions:[{v:'entier'}]}),[]);
});
test('explicit product vouchers retain the exact portion and do not match other products',()=>{
 const voucher={targets:{products:[{id:101,portionId:2,portion:'ONE_HALF'}],categories:[]}};
 assert.deepEqual(voucherProductPortions(voucher,product),[{value:'demi',label:'1/2'}]);
 assert.deepEqual(voucherProductPortions(voucher,{...product,id:102}),[]);
 assert.deepEqual(voucherProductPortions({targets:{products:[{id:101,portionId:null,portion:'WHOLE'}],categories:[]}},product),[{value:'entier',label:'1/1'}]);
 assert.deepEqual(voucherProductPortions(null,product),[]);
});
test('wallet validates target metadata while allowing older API responses',()=>{
 const data={status:'available',asOf:'2026-11-03T10:00:00Z',nextCursor:null,items:[{id:1,name:'Tarta',code:'CODE',status:'READY',canUse:true,source:'PROMOTION',validFrom:null,validTo:null,targets:{products:[],categories:[{id:81125,name:'Tarty',portion:'ONE_QUARTER'}]}}]};
 assert.equal(validateVoucherPage(data),data);
 data.items[0].targets.categories[0].portion='INVALID';
 assert.throws(()=>validateVoucherPage(data),/VOUCHER_INVALID_RESPONSE/);
 delete data.items[0].targets;
 assert.equal(validateVoucherPage(data),data);
});


const pair={targets:{products:[
 {id:101,portionId:3,portion:'ONE_QUARTER'},
 {id:102,portionId:null,portion:'WHOLE'},
],categories:[]}};
const catalogue=[{...product,name:'Abricot',portionOptions:[{v:'entier'},{v:'quart',id_product_portion:3,price:6.9}]},
 {id:102,name:'Quiche',price:12}];

test('direct voucher adds exact portions once, keeping an unrelated whole tart',()=>{
 const basket=[{productId:101,qty:1,portion:'entier'}];
 const {lines}=planVoucherBasket(pair,catalogue,basket,'collect');
 assert.deepEqual(lines.map(l=>[l.productId,l.id_product_portion,l.qty,l.price]),[[101,3,1,6.9],[102,null,1,12]]);
 assert.deepEqual(planVoucherBasket(pair,catalogue,[...basket,...lines],'collect'),{lines:[]});
 assert.equal(basket.length,1);
});
test('unavailable second item blocks the entire voucher and manual choices have no shortcut',()=>{
 const blocked={...catalogue[1],availability:{status:'out_of_stock',quantity_available:0}};
 assert.deepEqual(planVoucherBasket(pair,[catalogue[0],blocked],[],'collect'),{error:'stock.quantityChanged'});
 assert.equal(planVoucherBasket(pair,[catalogue[0]],[],'collect'),null);
 assert.equal(planVoucherBasket({...pair,targets:{...pair.targets,categories:[{id:70}]}},catalogue,[],'collect'),null);
 assert.equal(planVoucherBasket(pair,[catalogue[0],{...catalogue[1],has_personalization:true}],[],'collect'),null);
});

test('voucher descriptions, selection and direct additions use catalogue aliases without changing IDs', async () => {
  const {voucherDisplayTarget, voucherProductName, voucherProductSummary}=await import('../webshop-voucher-targets.js');
  const cake={...catalogue[0],name:'Aprikosentorte',portionOptions:[{v:'entier'},{v:'quart',id_product_portion:3,price:6.9,label:'Viertel'}]};
  const target=voucherDisplayTarget({...pair.targets.products[0],name:'Abricot'},cake);
  assert.equal(voucherProductName(target),'Aprikosentorte — Viertel');
  assert.equal(voucherProductSummary(target),'Viertel — Aprikosentorte');
  assert.deepEqual(voucherProductPortions(pair,cake),[{value:'quart',label:'Viertel'}]);
  const {lines}=planVoucherBasket(pair,[cake,catalogue[1]],[],'collect');
  assert.equal(lines[0].name,'Aprikosentorte, Viertel');
  assert.equal(lines[0].id_product_portion,3);
  assert.equal(lines[0].price,6.9);
});
