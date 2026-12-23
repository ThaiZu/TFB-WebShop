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
