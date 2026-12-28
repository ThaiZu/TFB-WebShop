/* Collect orders ask for the pickup time before the account: the time and the basket survive the login. */
const {chromium}=require('playwright');const assert=require('node:assert/strict');
(async()=>{const browser=await chromium.launch({headless:true,args:['--no-sandbox','--host-resolver-rules=MAP webshop.tfbuddy.local 127.0.0.1']});try{
const slots=[{id:1,label:'09:00 – 09:30',capacity:30,current_orders:0,available:true},{id:2,label:'10:00 – 10:30',capacity:30,current_orders:0,available:true}];
const account={id:9,firstName:'Ana',lastName:'Test',email:'ana@example.test',phone:'+32470000000',postalCode:'1000',locality:'Bruxelles',preferredShopId:2,needsPostcode:false,activationRequired:false,invoice:{}};
for(const viewport of [{width:390,height:844},{width:1440,height:1000}]){
const context=await browser.newContext({ignoreHTTPSErrors:true,viewport,serviceWorkers:'block'});
await context.addInitScript(()=>{sessionStorage.setItem('ws.session.v1:ws.lang',(at=>JSON.stringify({value:'fr',createdAt:at,expiresAt:at+43200000}))(Date.now()));});
let signedIn=false,orderWrites=0;const errors=[];
await context.route('**/*',async route=>{const req=route.request(),u=new URL(req.url()),p=u.pathname;if(!['webshop.tfbuddy.local','tfb.tfbuddy.local'].includes(u.hostname))return route.abort();if(!p.includes('/api/v1/'))return route.continue();let data=[];
if(p.endsWith('/shops'))data=[{id:2,name:'Test shop',address:'Rue du Test 1',default_lang:'fr',languages:'fr,nl',collect_enabled:1}];
else if(p.endsWith('/clients/auth/login')){signedIn=true;data={access_token:'test',session_transport:'cookie'};}
else if(p.endsWith('/clients/auth/me')){if(!signedIn)return route.fulfill({status:401,contentType:'application/json',body:'{}'});data={user:account};}
else if(p.endsWith('/products/available'))data=[{id:11,name:'Baguette',id_category:3,is_active:1,webshop_active:1,click_and_collect:1,category:{id:3,name:'Pain',groups:[]},webshop:{price_gross:'10.00',allergen_codes:[],ingredients:''},portions:[],availability_periods:[],webshop_availability:{status:'not_enforced',inventory_enforced:false}}];
else if(p.endsWith('/webshop/offices'))data={offices:[]};
else if(p.endsWith('/cart/quote')){const b=req.postDataJSON();data={items:b.products.map(x=>({...x,total_gross_value_after_discount:'10.00',unit_gross_price:'10.00'})),shopping_context:b.shopping_context,billing:{mode:'person'},totals:{gross_before_discount:'10.00',discount:'0.00',gross_after_discount:'10.00'}};}
else if(p.endsWith('/availability/slots'))data=slots;
else if(p.endsWith('/payment-methods'))data=[{method:'stripe',family:'card',label:'Carte'}];
else if(p.endsWith('/webshop/orders')&&req.method()==='POST')orderWrites++;
else if(p.endsWith('/config')||p.endsWith('/brand'))data={};
return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});});
const page=await context.newPage();page.setDefaultTimeout(8000);page.on('pageerror',e=>errors.push(e.message));await page.goto('https://webshop.tfbuddy.local/?shop=2');
await page.getByRole('button',{name:'Compris',exact:true}).click();await page.locator('.ws-category-card').first().click();
const add=page.locator('.ws-card .ws-add');await add.waitFor();
const tap=await add.evaluate(e=>{const s=getComputedStyle(e,'::after');return [s.width,s.height].map(parseFloat);});assert.ok(tap.every(n=>n>=40),`the tap area of the add button is ${tap}`);
assert.ok(parseFloat(await add.evaluate(e=>getComputedStyle(e).borderRadius))<=12,'the add button is a rounded square');
if(process.env.SHOTS)await page.screenshot({path:`${process.env.SHOTS}/a${viewport.width}.png`});
await page.locator('.ws-card .ws-card__name').click();await page.locator('.pdm-cta').click();await page.locator('.pdm-cta').waitFor({state:'detached'});
const shot=n=>process.env.SHOTS?page.screenshot({path:`${process.env.SHOTS}/${n}${viewport.width}.png`}):null;
if(viewport.width<600)await page.locator('.ws-tabbar__btn--cart').click();
const basket=page.locator('.ws-basket:visible');await basket.waitFor();
for(const button of await basket.locator('.ws-line__stepper button').all()){const b=await button.boundingBox();assert.ok(b.width>=40&&b.height>=40,'quantity buttons are at least 40 px');}
assert.equal(await basket.locator('.ws-line__remove').getAttribute('aria-label'),'Retirer Baguette du panier');
assert.equal((await basket.locator('.ws-cta').innerText()).trim(),'Choisir l’heure');
await shot('b');await basket.locator('.ws-dayrow__block').click();await basket.locator('.ws-co-daystrip').waitFor();await shot('c');assert.equal(await basket.getByRole('button',{name:'Changer de boutique'}).count(),1);
await basket.locator('.ws-dayrow__block').click();
await basket.locator('.ws-cta').click();
const checkout=page.locator('.ws-checkout'),next=checkout.locator('.ws-checkout__foot-actions .ws-cta');
await checkout.getByText('À quelle heure venez-vous ?').waitFor();
assert.deepEqual((await checkout.locator('.ws-stepper__step').allInnerTexts()).map(s=>s.replace(/\s+/g,' ').trim()),['1. Créneau','2. Compte','3. Paiement']);
await checkout.locator('.ws-slot').nth(1).waitFor();assert.equal(await next.isDisabled(),true,'a time must be chosen');
await checkout.locator('.ws-slot').nth(1).click();await shot('d');await next.click();
await checkout.getByText('Connectez-vous pour continuer').waitFor();
await shot('e');assert.equal(await checkout.getByRole('button',{name:'Se connecter'}).count(),1,'one sign-in button');
assert.match(await checkout.locator('.ws-dayrow').innerText(),/10:00 – 10:30/);
// Going back keeps the chosen time.
await checkout.locator('.ws-dayrow__change').click();await checkout.locator('.ws-slot.is-active').waitFor();assert.match(await checkout.locator('.ws-slot.is-active').innerText(),/10:00/);
await next.click();await checkout.getByRole('button',{name:'Se connecter'}).click();
await page.locator('input[type="password"]').first().waitFor();
await page.locator('.ws-form input[type="email"], input[autocomplete="email"], input[autocomplete="username"]').first().fill('ana@example.test');
await page.locator('input[type="password"]').first().fill('Secret-123');await page.locator('input[type="password"]').first().press('Enter');
await page.locator('.ws-shop-confirm').getByRole('button',{name:'Continuer avec Test shop'}).click();
await checkout.getByText('Vos coordonnées',{exact:true}).waitFor();
assert.match(await checkout.locator('.ws-dayrow').innerText(),/10:00 – 10:30/,'the time survives the login');
await shot('f');await next.click();await checkout.locator('.ws-pay input[value="stripe"]').waitFor();
assert.equal(orderWrites,0);assert.deepEqual(errors,[]);
assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'nothing is wider than the screen');
await context.close();}
console.log('PASS: pickup time first, one sign-in button, time and basket kept through the login');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
