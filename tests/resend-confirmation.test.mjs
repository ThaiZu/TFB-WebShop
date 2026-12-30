import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../webshop-orders-api.jsx', import.meta.url),'utf8');
const ref='WEB-2-20260914-ABCDEF';
function setup({status=200,data=null,signedIn=true,offline=false}={}) {
 const calls=[];
 const window={WSAuth:{authHeaders:()=>signedIn?{Authorization:'Bearer user-token'}:{},
  authenticatedJson:async(url,options)=>{calls.push({url,options});if(offline)throw new Error('offline');return {response:{ok:status<400,status},data};}}};
 vm.runInNewContext(source,{window,URL,console,sessionStorage:{getItem:()=>null}});
 window.WSOrders.endpoint='https://api.test/webshop/orders';
 return {api:window.WSOrders,calls};
}
const plain=value=>JSON.parse(JSON.stringify(value));
test('resend posts to the owner route and reports the address used by the server',async()=>{
 const {api,calls}=setup({data:{ok:true,email:'a@example.invalid',retryAfter:90}});
 assert.deepEqual(plain(await api.resendConfirmation(ref)),{ok:true,email:'a@example.invalid',retryAfter:90});
 assert.equal(calls[0].url,'https://api.test/webshop/orders/'+ref+'/resend-confirmation');
 assert.equal(calls[0].options.method,'POST');
});
test('resend waits one minute when the server gives no delay',async()=>{
 const {api}=setup({data:{ok:true}});
 assert.deepEqual(plain(await api.resendConfirmation(ref)),{ok:true,email:'',retryAfter:60});
});
test('a throttled resend returns the remaining delay and is not a success',async()=>{
 const {api}=setup({status:429,data:{retryAfter:42}});
 assert.deepEqual(plain(await api.resendConfirmation(ref)),{ok:false,email:'',retryAfter:42});
});
test('resend never reports a false success',async()=>{
 for(const options of [{data:null},{data:{}},{data:{ok:false}},{status:500,data:{ok:true}},{status:404},{offline:true}])
  assert.deepEqual(plain(await setup(options).api.resendConfirmation(ref)),{ok:false,email:'',retryAfter:0});
});
test('signed-out visitors send no request',async()=>{
 const {api,calls}=setup({signedIn:false});
 assert.equal((await api.resendConfirmation(ref)).ok,false);
 assert.equal(calls.length,0);
});

test('guest destination stays in the POST body and is never submitted with an account', async()=>{
 const calls=[], refToken='order-only';
 let signed=false, token=refToken, status=200;
 const window={WSAuth:{authHeaders:()=>signed?{Authorization:'Bearer account'}:{}}};
 const fetch=async (url,options)=>{
   calls.push({url,options});
   return {status,json:async()=>({ok:true,retryAfter:35})};
 };
 vm.runInNewContext(source,{window,URL,console,fetch,sessionStorage:{getItem:k=>k==='ws.order.token.'+ref?token:null}});
 const api=window.WSOrders;
 api.endpoint='https://api.test/webshop/orders';
 const send=()=>api.emailConfirmation(ref,'guest@example.test');
 assert.equal((await send()).ok,true);
 assert.deepEqual(plain(calls[0]),{url:api.endpoint+'/'+ref+'/email-confirmation',options:{
   credentials:'omit',method:'POST',headers:{'Content-Type':'application/json','X-Webshop-Order-Token':refToken},
   body:'{"email":"guest@example.test"}'}});
 status=429; assert.deepEqual(plain(await send()),{ok:false,retryAfter:35});
 status=409; assert.deepEqual(plain(await send()),{ok:false,unavailable:true});
 status=403; assert.deepEqual(plain(await send()),{ok:false,unavailable:true});
 status=422; assert.deepEqual(plain(await send()),{ok:false,invalid:true});
 status=503; assert.equal((await send()).ok,false);
 signed=true; assert.equal((await send()).ok,false);
 signed=false;token=null;assert.equal((await send()).ok,false);
 assert.equal(calls.length,6);
});
