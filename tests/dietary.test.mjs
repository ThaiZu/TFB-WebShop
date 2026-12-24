import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transformSync} from 'esbuild';
import {runInNewContext} from 'node:vm';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

const window = {};
const load = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
runInNewContext(transformSync(load('webshop-allergens.jsx'), {loader:'jsx'}).code, {window, React});
const module = {exports:{}};
const source = load('webshop-dietary.jsx').replace("import './webshop-dietary.css';", '');
runInNewContext(transformSync(source, {loader:'jsx', format:'cjs'}).code, {
  window, module, React:{...React,useContext:()=>state}
});
const state = {
  selected:['eggs','sulphites'], highlighted:['eggs','sulphites'],
  byId:new Map([
    ['1',{allergens:[],bundleOffer:{id:5,items:[{productId:2},{productId:3}]}}],
    ['2',{allergens:['eggs','egg','milk']}],
    ['3',{allergens:['sulphur_dioxide_sulphites']}],
    ['4',{allergens:null}],
    ['5',{allergens:['new_code']}]
  ])
};
const t=(key,p)=>p?.names || key;
const render=lines=>renderToStaticMarkup(React.createElement(module.exports.BasketDietaryWarning,{t,lines}));
test('checkout combines offer, menu and promotion components without duplicate warnings',()=>{
  for (const lines of [
    [{productId:1,bundleOfferId:5}],
    [{productId:1,bundleId:4,menu_product_ids:[1,2,3]}],
    [{productId:2},{productId:2},{productId:3}]
  ]) {
    const html=render(lines);
    assert.match(html,/aria-label="[^"]*Œufs, Sulfites/);
    assert.equal(html.match(/ws-diet-alert__icons/g).length,1);
    assert.doesNotMatch(html,/<span>[^<]*Œufs/,'icon only in the basket');
    assert.doesNotMatch(html,/Lait|diet.check/);
  }
});
test('partial data or unavailable options keep the known warning and signal uncertainty',()=>{
  for(const line of [{productId:4},{productId:5},{productId:6},{productId:1,bundleOfferId:10},
    {productId:1,personalization_selection:{option_ids:[10]}}]) {
    const html=render([{productId:2},line]);
    assert.match(html,/Œufs/);
    assert.match(html,/diet.check/);
  }
  assert.equal(render([{productId:1}]),'');
});
test('detail includes extra products and unknown composition, without modifying product data',()=>{
  const base={allergens:[]};
  const html=renderToStaticMarkup(React.createElement(module.exports.DietaryWarning,{t,products:[base],extraIds:[3,42]}));
  assert.match(html,/Sulfites/);
  assert.match(html,/diet.check/);
  assert.deepEqual(base,{allergens:[]});
});
test('no text for an allergen whose icon is shown, but other products still warn',()=>{
  const html=renderToStaticMarkup(React.createElement(module.exports.DietaryWarning,{t,products:[{allergens:['eggs']}],extraIds:[3],shownIds:['eggs']}));
  assert.doesNotMatch(html,/Œufs/);
  assert.match(html,/Sulfites/);
  const alone=renderToStaticMarkup(React.createElement(module.exports.DietaryWarning,{t,products:[{allergens:['eggs']}],shownIds:['eggs']}));
  assert.equal(alone,'');
});
test('an allergen chosen in the 14 allergens window shows its icon, without the incomplete data sentence',()=>{
  const {selected}=state;
  state.selected=[];
  try {
    const html=render([{productId:2},{productId:4}]);
    assert.match(html,/aria-label="[^"]*Œufs/);
    assert.doesNotMatch(html,/diet.check/);
    assert.equal(render([{productId:4}]),'');
  } finally { state.selected=selected; }
});
test('dietary reminders and privacy notice are translated in all storefront languages',()=>{
  for (const lang of ['fr','nl','pl']) {
    const values=JSON.parse(load('public/locales/'+lang+'.json'));
    for (const [,key] of source.matchAll(/t\('(diet\.\w+)'/g)) assert.ok(values[key],lang+' '+key);
    assert.match(values['diet.contains'],/\{names\}/);
    for(const {id} of window.ALLERGENS_LIST) assert.ok(values['allergen.'+id],lang+' '+id);
  }
});
