// Registration refused because the e-mail/phone is already known (account or
// guest order): the form must open the password reset it tells the client to use.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const base=process.env.WS_UI_URL||'https://webshop.tfbuddy.local/';
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox','--host-resolver-rules=MAP webshop.tfbuddy.local 127.0.0.1']});
 try {
  const context=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:390,height:844}});
  const resets=[],smsRequests=[],pageErrors=[];
  await context.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.hostname!==new URL(base).hostname)return route.abort();
   if(!u.pathname.includes('/api/v1/'))return route.continue();
   let body=[],status=200;
   if(u.pathname.endsWith('/shops'))body=[{id:2,name:'Test shop',default_lang:'fr'}];
   else if(u.pathname.endsWith('/config')||u.pathname.endsWith('/brand'))body={};
   else if(u.pathname.endsWith('/register')){status=409;body={description:'An account or a previous webshop order already uses this email or phone. Use password reset to access it.'};}
   else if(u.pathname.endsWith('/password/reset/request')){resets.push(req.postDataJSON());body={ok:true};}
   else if(u.pathname.endsWith('/password/reset/sms/request')){smsRequests.push(req.postDataJSON());body={request_token:'a'.repeat(64),expires_in:600,retry_after:60};}
   return route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
  });
  const page=await context.newPage();page.setDefaultTimeout(8000);page.on('pageerror',e=>pageErrors.push(e.message));
  await page.goto(base+'?shop=2&auth=register');
  await page.evaluate(()=>window.WSI18n.setLang('fr'));
  await page.locator('input[autocomplete="given-name"]').waitFor();
  await page.locator('.ws-cookie-heading button').click();
  const reset=page.getByRole('button',{name:'Réinitialiser mon mot de passe',exact:true});
  assert.equal(await reset.count(),0);
  await page.locator('input[autocomplete="given-name"]').fill('Test');await page.locator('input[autocomplete="family-name"]').fill('Client');
  await page.locator('input[autocomplete="email"]').fill('client@example.invalid');
  await page.locator('input[autocomplete="new-password"]').fill('test-password');
  await page.locator('input[autocomplete="tel-national"]').fill('0470000002');
  await page.locator('input[autocomplete="postal-code"]').fill('1502');
  await page.locator('.ws-form').evaluate(el=>el.requestSubmit());
  await page.locator('.ws-form__err').waitFor();
  await reset.waitFor();
  if(process.env.SHOT){await reset.scrollIntoViewIfNeeded();await page.screenshot({path:process.env.SHOT});}
  // An unrelated validation error must not keep the duplicate actions on screen.
  await page.locator('input[autocomplete="given-name"]').fill('');
  await page.locator('.ws-form').evaluate(el=>el.requestSubmit());
  await page.locator('.ws-form__err').waitFor();
  assert.equal(await reset.count(),0);
  await page.locator('input[autocomplete="given-name"]').fill('Test');
  await page.locator('.ws-form').evaluate(el=>el.requestSubmit());
  await reset.click();
  // SMS comes first, with the phone typed at registration.
  assert.equal(await page.getByRole('tab',{name:'SMS',exact:true}).getAttribute('aria-selected'),'true');
  assert.match(await page.locator('.ws-pw-flow input[type="tel"]').inputValue(),/470000002$/);
  // The channel question must stay clear of the tabs, on desktop and mobile.
  for(const width of [1280,390]) {
   await page.setViewportSize({width,height:844});
   if(process.env.SHOT)await page.screenshot({path:process.env.SHOT.replace('.png','-'+width+'.png')});
   const gap=await page.evaluate(()=>document.querySelector('.ws-tabs').getBoundingClientRect().top-document.querySelector('.ws-pw-channel-label').getBoundingClientRect().bottom);
   assert.ok(gap>=8,`channel question to tabs: ${gap}px at ${width}px`);
  }
  await page.locator('.ws-pw-flow').evaluate(el=>el.requestSubmit());
  await page.locator('input[autocomplete="one-time-code"]').waitFor();
  assert.equal(smsRequests.length,1);assert.equal(smsRequests[0].phone,'+32470000002');
  // E-mail stays available in the other tab, prefilled too.
  await page.locator('.ws-tab').first().click();
  assert.equal(await page.locator('.ws-pw-flow input[type="email"]').inputValue(),'client@example.invalid');
  await page.locator('.ws-pw-flow').evaluate(el=>el.requestSubmit());
  await page.locator('.ws-pw-sent').waitFor();
  assert.deepEqual(resets,[{email:'client@example.invalid'}]);
  await page.locator('.ws-pw-flow .ws-cta').click();
  assert.equal(await page.locator('input[autocomplete="username"]').inputValue(),'client@example.invalid');
  assert.deepEqual(pageErrors,[]);
  console.log('PASS: duplicate registration sends an SMS code first, keeps e-mail reset prefilled, then returns to login. API stubbed.');
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
