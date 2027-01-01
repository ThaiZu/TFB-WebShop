/* Ce que la vitrine envoie et accepte sur les champs fidélité du devis.
   Repris de loyalty-preview.test.mjs et loyalty-reward.test.mjs, dont le reste
   portait sur les écrans de cartes à tampons retirés du webshop. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {normaliseShoppingContext,basketShoppingContext} from '../webshop-office-context.js';

const card={id:1,name:'Pain',required:10,before:8,increment:3,after:1,newRewards:1,remaining:9,pendingEvents:2};
const preview=()=>({status:'available',cards:[{...card}],lines:[{lineKey:'web-a',cardId:1,increment:2},{lineKey:'web-b',cardId:1,increment:1}]});

function loadQuote(window) {
  vm.runInNewContext(fs.readFileSync(new URL('../webshop-quote-api.jsx',import.meta.url),'utf8').replace(/^import .*\r?\n/gm,''),
    {window,normaliseShoppingContext,basketShoppingContext});
  return window.WSQuote;
}

test('loyalty quote uses session-bound JSON and sends no client identity',async()=>{
 let request;
 const window={WSAuth:{authHeaders:()=>({Authorization:'Bearer test'}),authenticatedJson:async(url,options)=>{
   request=options;return {response:{ok:true},data:{items:[{line_key:'web-a',total_gross_value_after_discount:'6.00'}],totals:{gross_before_discount:'6.00',gross_after_discount:'6.00',discount:'0.00'},loyalty_preview:preview()}};
 }}};
 const quote=loadQuote(window);
 quote.endpoint='https://api.example.invalid/quote';
 const result=await quote.quote({shopId:2,basket:[{line:'a',productId:11,qty:3}],includeLoyalty:true});
 const payload=JSON.parse(request.body);assert.equal(payload.include_loyalty,true);assert.equal(payload.id_client,undefined);assert.equal(request.cache,'no-store');
 assert.equal(result.loyalty_preview.cards[0].before,8);
 window.WSAuth.authenticatedJson=async()=>{throw new Error('SESSION_CHANGED');};
 await assert.rejects(()=>quote.quote({shopId:2,basket:[{line:'a',productId:11,qty:3}],includeLoyalty:true}),/SESSION_CHANGED/);
});

test('reward quote requires authenticated response confirmation and never falls back to full price',async()=>{
 let request;
 const body={items:[{line_key:'web-a',total_gross_value_after_discount:'0.00'}],totals:{gross_before_discount:'2.00',discount:'2.00',gross_after_discount:'0.00'},
   loyalty_reward:{id:4,line_index:0,discount:'2.00'}};
 const window={WSAuth:{authHeaders:()=>({}),authenticatedJson:async(url,options)=>{request=JSON.parse(options.body);return {response:{ok:true},data:body};}}};
 const quote=loadQuote(window);
 quote.endpoint='https://example.invalid/quote';
 const args={shopId:1,basket:[{line:'a',productId:1,qty:1}],loyaltyReward:{id:4,line_index:0}};
 await quote.quote(args);
 assert.deepEqual(request.loyalty_reward,{id:4,line_index:0});assert.equal(request.id_client,undefined);
 delete body.loyalty_reward;
 await assert.rejects(()=>quote.quote(args),/LOYALTY_REWARD_UNAVAILABLE/);
});
