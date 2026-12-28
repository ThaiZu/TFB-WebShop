// Needs a build: SITE_BASE=/ VITE_API_BASE_URL=https://tfb.tfbuddy.local/api/v1 npx vite build --outDir <dir>
// Run: BUILD_DIR=<dir> [SHOT_DIR=<dir>] node tests/ui-resend-confirmation.cjs
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const serveStaticBuild=require('./helpers/static-build.cjs');
const label='Renvoyer l’e-mail de confirmation', email='sophie.martin@example.invalid';
const order=(orderRef,extra)=>({orderRef,source:'webshop',status:'new',total:24.6,itemsCount:3,mode:'collect',payment:{method:'stripe',status:'paid'},slot:{dateTime:'2026-12-24 10:00:00'},...extra});
async function run(browser,width){
 const context=await browser.newContext({viewport:{width,height:950},serviceWorkers:'block'});
 await context.addInitScript(()=>{for(const [key,value] of [['ws_auth_token','test'],['ws.lang','fr']])sessionStorage.setItem('ws.session.v1:'+key,JSON.stringify({value,createdAt:Date.now(),expiresAt:Date.now()+43200000}));});
 const add=width===390;
 let verified=false,cancelled=false;
 const verificationPosts=[];
 const posts=[],errors=[];let reply={status:500,data:{}};
 await context.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url()),path=url.pathname;
  if(!url.hostname.endsWith('tfbuddy.local'))return route.abort();
  if(!path.includes('/api/v1/'))return serveStaticBuild(route,process.env.BUILD_DIR);
  let data=[],status=200;
  if(path.endsWith('/resend-confirmation')){posts.push(request.method()+' '+path.split('/orders/')[1]);({status,data}=reply);}
  else if(path.endsWith('/confirmation-code')){
   verificationPosts.push([request.method(),path.split('/orders/')[1],request.postDataJSON()]);
   if(add)data={ok:true,verified:false};
   else{status=429;data={retryAfter:30};}
  } else if(path.endsWith('/verify-confirmation-email')){
   verificationPosts.push([request.method(),path.split('/orders/')[1],request.postDataJSON()]);
   verified=request.postDataJSON().code==='123456';
   data={ok:verified,verified};status=verified?200:422;
  }
  else if(path.endsWith('/shops'))data=[{id:2,name:'Corbais',default_lang:'fr',languages:'fr,nl',collect_enabled:1}];
  else if(path.endsWith('/clients/auth/me'))data={user:{id:7,email,firstName:'Sophie',lastName:'Martin',postalCode:'1435',locality:'Corbais',activationRequired:false}};
  else if(path.endsWith('/orders/me'))data=[order('WEB-2-A',{canResendConfirmation:true,confirmationEmail:email}),order('WEB-2-B',{canResendConfirmation:false}),order('WEB-2-C',{}),
   order('WEB-2-D',verified?{canResendConfirmation:true,confirmationEmail:email}:{canResendConfirmation:false,confirmationVerification:add?'add':'verify'}),
   order('WEB-2-E',{status:cancelled?'cancelled':'new',payment:{method:'company_invoice',status:'pending'},
    ...(add?{confirmationVerification:'add'}:{canResendConfirmation:true,confirmationEmail:email})})];
  else if(path.endsWith('/offices')||path.endsWith('/offices/me'))data={offices:[]};
  else if(path.endsWith('/config')||path.endsWith('/brand'))data={};
  return route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
 });
 const page=await context.newPage();page.setDefaultTimeout(8000);page.on('pageerror',e=>errors.push(e.message));
 await page.clock.install();
 await page.goto('https://webshop.tfbuddy.local/?shop=2');
 await page.getByRole('button',{name:'Compris',exact:true}).click();
 const tab=page.locator('.ws-tabbar__btn--account:visible');
 await page.locator('.ws-tabbar__btn--account:visible').or(page.getByRole('button',{name:/Compte|Profil/})).first().waitFor();
 if(await tab.count())await tab.click();else await page.getByRole('button',{name:/Compte|Profil/}).first().click();
 await page.getByText('Mes commandes',{exact:true}).first().click();
 const cards=page.locator('.ws-purchase-fold');await cards.first().waitFor({state:'attached'});
 await cards.evaluateAll(items=>items.forEach(item=>{item.open=true;}));
 const shot=async name=>{if(process.env.SHOT_DIR)await page.screenshot({path:`${process.env.SHOT_DIR}/${name}-${width}.png`});};
 assert.equal(await page.locator('.ws-resend').count(),3,'only orders allowed by the API show the button');
 const box=cards.first().locator('.ws-resend'),button=box.getByRole('button');
 await box.getByText('Il sera envoyé à '+email,{exact:true}).waitFor();
 assert.equal(await button.innerText(),label);await shot('idle');
 await button.click();await box.getByText('L’e-mail n’est pas parti',{exact:false}).waitFor();
 assert.equal(await button.innerText(),'Réessayer');await shot('error');
 reply={status:200,data:{ok:true,email,retryAfter:60}};
 await button.click();await box.getByText('E-mail envoyé à '+email,{exact:true}).waitFor();
 assert.ok(await button.isDisabled());assert.match(await button.innerText(),/^Renvoyer à nouveau dans \d+ s$/);await shot('sent');
 await page.clock.runFor(61000);
 assert.ok(await button.isEnabled());assert.equal(await button.innerText(),label);
 reply={status:429,data:{ok:false,retryAfter:30}};
 await button.click();await box.getByText(/dans (30|29) s/).waitFor();
 assert.equal(await box.locator('.ws-resend__msg--err').count(),0);
 // Advance wall time without ticking the interval, then return to the tab.
 await page.clock.setSystemTime(await page.evaluate(()=>Date.now()+65000));
 await page.evaluate(mobile=>{
  if(mobile)document.dispatchEvent(new Event('visibilitychange'));
  else window.dispatchEvent(new Event('focus'));
 },add);
 assert.ok(await button.isEnabled(),'returning to the tab immediately refreshes the deadline');
 assert.deepEqual(posts,Array(3).fill('POST WEB-2-A/resend-confirmation'));
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 const verification=cards.nth(3).locator('.ws-resend');
 const request=verification.getByRole('button',{name:/Vérifier mon adresse/});
 const input=verification.locator('input[autocomplete=one-time-code]');
 const address=verification.locator('[type=email]');
 const existing=verification.getByRole('button',{name:'J’ai déjà un code'});
 const edit=verification.getByRole('button',{name:'Saisir ou modifier mon adresse e-mail'});
 const repeat=verification.getByRole('button',{name:'Renvoyer le code',exact:true});
 const typo='sophie.martni@example.invalid';
 if(add){
  // Reopen a prior challenge with no email in memory, without sending a new code.
  await existing.click();
  await input.waitFor();
  assert.equal(await repeat.count(),0);
  assert.deepEqual(verificationPosts,[]);
  await edit.click();
  await address.fill(typo);
  await request.click();
  await input.waitFor();
  await edit.click();
  assert.equal(await address.inputValue(),typo);
  await address.fill(email);
  assert.ok(await request.isDisabled());
  await existing.click();
  assert.equal(await repeat.count(),0,'no resend to an unsubmitted address');
  await edit.click();
  await page.clock.fastForward(65000);
  assert.ok(await request.isEnabled(),'OTP request available after sleeping through the 200 cooldown');
  await request.click();
 }else{
  await request.click();
  await verification.getByText(/dans (30|29) s/).waitFor();
  assert.ok(await request.isDisabled());
  await existing.click();
  assert.ok(await repeat.isDisabled());
  assert.ok(await verification.locator('[type=submit]').isEnabled(),'existing code accepted during the cooldown');
 }
 await input.fill('000000');await verification.locator('[type=submit]').click();
 await verification.getByRole('alert').waitFor();
 if(!add){
  await page.clock.fastForward(65000);
  assert.ok(await repeat.isEnabled(),'OTP resend available after sleeping through the 429 cooldown');
 }
 await input.fill('123456');await verification.locator('[type=submit]').click();
 await verification.getByText('Il sera envoyé à '+email,{exact:true}).waitFor();
 assert.deepEqual(verificationPosts,[
  ...(add?[['POST','WEB-2-D/confirmation-code',{email:typo}]]:[]),
  ['POST','WEB-2-D/confirmation-code',add?{email}:{}],
  ['POST','WEB-2-D/verify-confirmation-email',{code:'000000'}],
  ['POST','WEB-2-D/verify-confirmation-email',{code:'123456'}]
 ]);
 const invoice=cards.nth(4);
 await invoice.locator(add?'form.ws-resend':'div.ws-resend').waitFor();
 assert.equal(await invoice.locator(".ws-acc__inv-cancel").count(),0,"orders cannot be cancelled online");
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 // The shop cancels the order while the customer is away.
 cancelled=true;
 await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
 await invoice.locator(".ws-resend").waitFor({state:"detached"});
 assert.equal(await invoice.locator('.ws-resend').count(),0,'cancelled invoice offers neither verification nor resend');
 assert.deepEqual(errors,[]);
 await context.close();console.log('PASS '+width);
}
(async()=>{const browser=await chromium.launch();try{await Promise.all([1440,390].map(width=>run(browser,width)));}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
