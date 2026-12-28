/* Real storefront UI, controlled API. Does not create orders or payments. */
const {chromium}=require('playwright');const assert=require('node:assert/strict');
const origin = new URL(process.env.WEBSHOP_BROWSER_TEST_URL || 'https://webshop.tfbuddy.local');
(async()=>{const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--no-sandbox','--host-resolver-rules=MAP webshop.tfbuddy.local 127.0.0.1']});try{
for(const width of [1440,390]){
 const context=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width,height:700}});
 await context.addInitScript(()=>sessionStorage.setItem('ws.session.v1:' + 'ws.lang', ((createdAt)=>JSON.stringify({value:'pl', createdAt, expiresAt:createdAt+43200000}))(Date.now())));
 const errors=[],quotes=[],menuReads=[];let blockedDate;await context.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());if(![origin.hostname,'tfb.tfbuddy.local'].includes(url.hostname))return route.abort();
  if(!url.pathname.includes('/api/v1/'))return process.env.BUILD_DIR ? require('./helpers/static-build.cjs')(route,process.env.BUILD_DIR) : route.continue();
  const german=url.searchParams.get('lang_code')==='de';
  let body=[];
  if(url.pathname.endsWith('/shops'))body=[{id:2,name:'Test shop',default_lang:'pl',languages:'pl,fr,nl',collect_enabled:1,delivery_enabled:1}];
  else if(url.pathname.endsWith('/products/available'))body=[{id:10,name:german?'Torte':'Menu food',whole_display_label:german?'Ganze Torte':null,id_category:3,is_active:1,webshop_active:1,click_and_collect:1,office_delivery:1,is_divisible:0,is_piece_based:1,has_menu_options:true,category:{id:3,name:'Food',groups:[]},webshop:{price_gross:'8.00',allergen_codes:[]},portions:[{id:60,display_label:german?'Halbe Torte':null,portion_type:'ONE_HALF',is_active:1,is_ready_for_sale:1,shop_price_gross:'4.00'}],availability_periods:[],webshop_availability:{status:'not_enforced',inventory_enforced:false,quantity_available:null}}];
  else if(url.pathname.endsWith('/products/10/menus')){const date=url.searchParams.get('date'); menuReads.push(date); body=date===blockedDate?[]:[{id:2,base_portion_id:60,menu_id:1,version:3,menu_name:german?'Mittagessen':'Lunch',menu_description:german?'Täglich frisch':null,name:german?'Mit Getränk':'Food and drink',base_total:9,price_modifier:1,slots:[{id:3,label:german?'Getränk':'Drink',required:true,kind:'single',min_select:1,max_select:1,choices:[{id:4,product_id:20,label:'Cola',portion_display_label:german?'Klein':null,delta:0,img:null}]}]},{id:7,base_portion_id:60,menu_id:5,version:1,menu_name:'Lunch plus',name:'Food, drink, dessert',base_total:8.1,price_modifier:2,slots:[{id:8,label:'Which drink?',required:false,kind:'multi',min_select:0,max_select:1,choices:[{id:9,product_id:20,label:'Cola',delta:1.9,img:null},{id:10,product_id:21,label:'Water',delta:1.9,img:null}]},{id:11,label:'Dessert?',required:false,kind:'multi',min_select:0,max_select:1,choices:[{id:12,product_id:22,label:'Brownie',delta:1.9,img:null}]}]}];}
  else if(url.pathname.endsWith('/cart/quote')){const p=req.postDataJSON();quotes.push(p);const blocked=p.delivery_date===blockedDate&&p.products.find(line=>line.menu_selection);
    if(blocked)return route.fulfill({status:409,json:{description:'product_menu_unavailable',errors:{line_key:blocked.line_key,date:blockedDate}}});
    body={items:p.products.map(l=>({...l,unit_gross_price:'9.00',total_gross_value_after_discount:'9.00'})),totals:{gross_before_discount:'9.00',gross_after_discount:'9.00',discount:'0.00'},applied_promotions:[],promotion_suggestions:[]};
    if(req.headers()['accept-language']==='de') for(const line of body.items) {
      if(line.menu_selection) line.menu_snapshot={name:'Mittagessen',formula_name:'Mit Getränk',components:[
        {step_id:null,product_name:'Torte · Halbe Torte',portion_display_label:'Halbe Torte'},
        {step_id:3,step_label:'Getränk',choice_label:'Cola',portion_display_label:'Klein'},
      ]};
    }
  }
  else if(url.pathname.endsWith('/config')||url.pathname.endsWith('/brand'))body={};
  else if(url.pathname.endsWith('/availability/slots'))body=[{id:1,label:'12:00 – 14:00',start:'12:00',end:'14:00',available:true}];
  else if(url.pathname.endsWith('/payment-methods'))body=[{method:'stripe',family:'stripe',label:'Online'}];
  return route.fulfill({json:body});
 });
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(new URL('?shop=2', origin).href);
 await page.getByRole('button', { name: 'Rozumiem' }).click();
 await page.getByText('Food', { exact:true }).first().click();
 await page.locator('.ws-card .ws-card__name').first().click();await page.getByRole('radio',{name:/1\/2/}).last().click();const menu=page.locator('.pdm-bcard').filter({hasText:'Food and drink'});
 // After each choice the next one is in view, under the close button, and has the focus.
 const next=async name=>{await page.waitForFunction(name=>{const f=document.activeElement;return (f.getAttribute('aria-label')||(f.matches('.pdm-cta')?'button':''))===name;},name);await page.waitForTimeout(700);
  const [top,bottom,area,close]=await page.evaluate(()=>{const box=n=>n.getBoundingClientRect(),a=box(document.querySelector('.pdm-scroll')),f=box(document.activeElement);return [f.top-a.top,f.bottom-a.top,a.height,box(document.querySelector('.pdm-close')).bottom-a.top];});
  if(name!=='button')assert.ok(top>=Math.max(0,close)&&(bottom<=area+1||top<=Math.max(0,close)+20),`${name}: ${[top,bottom,area,close]}`);};
 // The line announces the price paid with the compulsory drink, and the button asks for the same.
 const plus=page.locator('.pdm-bcard').filter({hasText:'Food, drink, dessert'}),line=plus.locator('.pdm-bcard__top');
 assert.match(await line.innerText(),/10[,.]00/);await line.click();assert.equal(await line.getAttribute('aria-pressed'),'true');await next('Which drink?');
 assert.equal(await page.locator('.pdm-cta').isDisabled(),true,'the drink must be chosen');
 assert.match(await page.locator('.pdm-cta').innerText(),/10[,.]00/,'the button asks for the price of the line from the start');
 const cola=plus.getByRole('button',{name:'Cola',exact:true}),water=plus.getByRole('button',{name:'Water',exact:true});
 await cola.click();await next('Dessert?');await water.click();await next('Dessert?');
 assert.deepEqual([await cola.getAttribute('aria-pressed'),await water.getAttribute('aria-pressed')],['false','true'],'another drink replaces the first');
 assert.match(await page.locator('.pdm-cta').innerText(),/10[,.]00/);assert.equal(await page.locator('.pdm-cta').isEnabled(),true);
 assert.match(await plus.getByRole('group',{name:'Dessert?',exact:true}).innerText(),/Opcjonalnie, \+1[,.]90/);
 await plus.getByRole('button',{name:'Brownie',exact:true}).click();await next('button');assert.match(await page.locator('.pdm-cta').innerText(),/11[,.]90/);
 await menu.locator('.pdm-bcard__top').click();
 await page.waitForTimeout(400);assert.equal(await page.locator('.pdm-cta').isDisabled(),true);
 await menu.getByRole('button',{name:'Cola',exact:true}).click();assert.equal(await page.locator('.pdm-cta').isEnabled(),true);
 assert.match(await page.locator('.pdm-cta').innerText(),/9[,.]00/);await page.locator('.pdm-cta').click();
 await page.waitForTimeout(700);const selected=quotes.find(q=>q.products.some(p=>p.menu_selection));assert.ok(selected,'menu selection reached cart quote');assert.equal(selected.products[0].id_product_portion,60,'base portion must survive selection and quote');assert.deepEqual(selected.products[0].menu_selection.steps,[{step_id:3,choice_ids:[4]}]);
 if (width === 1440) {
   const firstDay = selected.delivery_date;
   const date = new Date(firstDay + 'T12:00:00Z'); date.setUTCDate(date.getUTCDate() + 1);
   blockedDate = date.toISOString().slice(0, 10);
   await page.locator('.ws-nav__date:visible').first().click();
   await page.locator('.ws-datepop__strip .ws-daytile').nth(1).click();
   await page.getByText('Menu niedostępne w tym dniu', { exact: true }).waitFor();
   assert.equal(await page.locator('.ws-basket .ws-cta').isDisabled(), true);
   assert.ok(quotes.some(quote => quote.delivery_date === blockedDate && quote.products.some(line => line.menu_selection)));
   await page.locator('.ws-card .ws-card__name').first().click();
   await page.waitForFunction(() => !document.querySelector('.pdm-options-loading'));
   assert.equal(await menu.count(), 0);
   assert.ok(menuReads.includes(blockedDate), 'menu discovery used the unavailable fulfillment date');
   await page.goBack();
   await page.locator('.ws-nav__date:visible').first().click();
   await page.locator('.ws-datepop__strip .ws-daytile').first().click();
   await page.getByText('Menu niedostępne w tym dniu', { exact: true }).waitFor({ state:'hidden' });
   await page.waitForFunction(() => !document.querySelector('.ws-basket .ws-cta')?.disabled);
   assert.equal(await page.locator('.ws-line__name').filter({ hasText: 'Lunch' }).count(), 1);
   await page.evaluate(()=>window.WSI18n.setLang('de'));
   await page.locator('.ws-line__name').filter({hasText:'Mittagessen · Torte · Halbe Torte'}).waitFor();
   await page.locator('.ws-line__opt').filter({hasText:'Getränk · Cola · Klein'}).waitFor();
   assert.deepEqual(quotes.at(-1).products[0].menu_selection,selected.products[0].menu_selection);
   await page.locator('.ws-card .ws-card__name').first().click();
   await page.getByRole('radio',{name:/Ganze Torte/}).waitFor();
   await page.getByRole('radio',{name:/Halbe Torte/}).click();
   const localized=page.locator('.pdm-bcard').filter({hasText:'Mittagessen · Mit Getränk'});
   await localized.getByText('Täglich frisch').waitFor();
   await localized.locator('.pdm-bcard__top').click();
   await localized.getByRole('button',{name:'Cola · Klein'}).click();
   assert.match(await page.locator('.pdm-cta').innerText(),/9[,.]00/);
 }
 assert.deepEqual(errors,[]);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal page overflow');
 await context.close();console.log('PASS menu selection and quote at width '+width);
}
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exit(1);});
