/* Build locally then run node tests/ui-composition.cjs. All API traffic is intercepted. */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const staticBuild = require('./helpers/static-build.cjs');
const path = require('node:path');
const build = path.resolve(process.env.COMPOSITION_BUILD || 'dist');

async function scenario(browser, width) {
  const context = await browser.newContext({ ignoreHTTPSErrors:true, viewport:{ width,height:960 }, serviceWorkers:'block' });
  const errors = [], quotes = [], requests = [];
  const definition = {version:1, name:'Composition', min_pieces:20, max_pieces:20, items:[
    { id:11, id_product:301, name:'Thon', image_url:'img/placeholders/sandwiches.png', max_quantity:12, is_available:true, price_delta:'0.00', allergen_codes:['fish'], lead_time:0 },
    { id:12, id_product:302, name:'Club', image_url:'img/placeholders/sandwiches.png', max_quantity:null, is_available:true, price_delta:'0.50', allergen_codes:['eggs'], lead_time:0 },
    { id:13, id_product:303, name:'Poulet au fromage et à la sauce orientale', max_quantity:null, is_available:false, price_delta:'0.50', allergen_codes:null, lead_time:0 },
    { id:14, id_product:304, name:'Surprise', max_quantity:null, is_available:true, price_delta:'0.00', allergen_codes:null, lead_time:0 }
  ]};
  await context.route('**/*',async route=>{
    const req=route.request(), url=new URL(req.url());
    if(!url.pathname.includes('/api/v1/')) return staticBuild(route,build);
    let body=[];
    if(url.pathname.endsWith('/shops')) body=[{id:2,name:'Test shop',default_lang:'fr',languages:'pl,fr,nl',collect_enabled:1,delivery_enabled:1}];
    else if(url.pathname.endsWith('/products/available')) body=[{id:10,name:'Plateau de mini sandwiches',id_category:3,is_active:1,webshop_active:1,click_and_collect:1,office_delivery:1,is_divisible:0,is_piece_based:1,has_composition:true,category:{id:3,name:'Food',groups:[]},webshop:{price_gross:'50.00',allergen_codes:['milk']},
      portions:[{id:555,portion_type:'ONE_HALF',shop_price_gross:'25.00',is_active:1,is_ready_for_sale:1}],availability_periods:[],webshop_availability:{status:'not_enforced',inventory_enforced:false,quantity_available:null}}];
    else if(url.pathname.endsWith('/composition')) { requests.push(url); body=definition; }
    else if(url.pathname.endsWith('/cart/quote')) {
      const payload=req.postDataJSON();
      quotes.push(payload);
      const items=payload.products.map(l=>{
        const chosen=l.composition_selection?.items || [];
        const snapshot=chosen.map(row=>{
          const {name,allergen_codes,id_product}=definition.items.find(i=>i.id===row.item_id);
          return {...row,name,allergen_codes,id_product};
        });
        const price=50 + 0.5 * (chosen.find(row=>row.item_id===12)?.quantity || 0);
        return {...l, composition_snapshot:snapshot, unit_gross_price:price.toFixed(2), total_gross_value_after_discount:(price*l.quantity).toFixed(2)};
      });
      const stale=items.find(l=>l.composition_selection?.version!==definition.version);
      if(stale) return route.fulfill({status:422,json:{status:'error',description:'COMPOSITION_VERSION_CONFLICT',errors:{line_key:stale.line_key}}});
      const total=items.reduce((sum,line)=>sum+Number(line.total_gross_value_after_discount),0).toFixed(2);
      body={items,totals:{gross_before_discount:total,gross_after_discount:total,discount:'0.00'},applied_promotions:[],promotion_suggestions:[]};
    }
    else if(url.pathname.endsWith('/config')||url.pathname.endsWith('/brand')) body={};
    else if(url.pathname.endsWith('/availability/slots')) body=[{id:1,label:'12:00 – 14:00',start:'12:00',end:'14:00',available:true}];
    return route.fulfill({json:body});
  });
  const page=await context.newPage();
  page.setDefaultTimeout(5000);
  page.on('pageerror',e=>{errors.push(e.message); console.error(e);});
  await page.goto('https://webshop.tfbuddy.local/?shop=2&category=all');
  await page.locator('.ws-cookie-panel button').first().click();
  const cta=page.locator('.pdm-cta');
  const row=name=>page.locator('.pdm-tray .pdm-options__row').filter({hasText:name});
  const plus=name=>row(name).locator('button').last();
  const tap=async(name,times)=>{for(let i=0;i<times;i++) await plus(name).click();};
  const basket=async()=>{
    if(await page.locator('.ws-tabbar__btn--cart').isVisible()) await page.locator('.ws-tabbar__btn--cart').click();
    await page.locator('.ws-line__edit-tray:visible').first().waitFor();
  };
  await page.locator('.ws-nav__allergens-btn').click();
  for (const name of ['Lait', 'Poisson']) await page.locator('.al-card',{hasText:name}).click();
  await page.locator('.al-actions__go').click();
  await page.locator('.ws-card .ws-add').first().click();
  await page.locator('.pdm-tray').waitFor();
  assert.equal(requests[0].searchParams.get('mode'),'collect');
  assert.match(requests[0].searchParams.get('date'),/^\d{4}-\d{2}-\d{2}$/);
  assert.equal(await cta.isDisabled(),true);
  assert.equal(await plus('Poulet').isDisabled(),true);
  const allergens=page.locator('.pdm-allergens');
  assert.equal(await page.locator('.pdm-seg--portions').count(),0);
  assert.match(await allergens.innerText(),/non renseignés/);
  await tap('Thon',12);
  await tap('Surprise',1);
  assert.match(await allergens.innerText(),/Poisson/);
  assert.match(await allergens.innerText(),/non renseignés/);
  await row('Surprise').locator('button').first().click();
  assert.doesNotMatch(await allergens.innerText(),/Lait|non renseignés/);
  assert.equal(await plus('Thon').isDisabled(),true);
  await tap('Club',4);
  assert.match(await cta.innerText(),/Encore 4 pièces/);
  assert.equal(await cta.isDisabled(),true);
  await tap('Club',4);
  assert.match(await cta.innerText(),/54[,.]00/);
  assert.equal(await plus('Club').isDisabled(),true);
  assert.match(await page.locator('.pdm-allergens').innerText(),/Poisson/);
  assert.match(await page.locator('.pdm-allergens').innerText(),/Œufs/);
  await page.locator('.pdm-foot .pdm-qty__btn').last().click();
  assert.match(await cta.innerText(),/108[,.]00/);
  assert.ok(await page.locator('.pdm-scroll').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  if(process.env.SHOTS) await page.screenshot({path:process.env.SHOTS+'/tray-'+width+'.png'});
  await cta.click();
  await page.waitForSelector('.pdm',{state:'hidden'});
  await basket();
  await page.waitForTimeout(500);
  assert.equal(quotes.at(-1).products[0].quantity,2);
  assert.equal(quotes.at(-1).products[0].id_product_portion,undefined);
  assert.equal(await page.locator('.ws-line:visible .ws-diet-alert__icons').first().getAttribute('aria-label'),'Contient Poisson');
  assert.deepEqual(quotes.at(-1).products[0].composition_selection,{version:1,items:[{item_id:11,quantity:12},{item_id:12,quantity:8}]});
  assert.match(await page.locator('.ws-line__opt:visible').first().innerText(),/12 × Thon, 8 × Club/);
  definition.version++;
  await page.reload();
  await page.locator('.ws-cookie-panel button').first().click();
  await page.locator('.ws-card .ws-add').first().waitFor();
  await basket();
  await page.getByText(/La composition a changé/).last().waitFor();
  await page.locator('.ws-line__edit-tray:visible').first().click();
  await page.locator('.pdm-tray').waitFor();
  await row('Thon').locator('button').first().click();
  await page.locator('.pdm-close').click();
  await page.waitForSelector('.pdm',{state:'hidden'});
  await page.locator('.ws-line__edit-tray:visible').first().waitFor();
  assert.match(await page.locator('.ws-line__opt:visible').first().innerText(),/12 × Thon, 8 × Club/);
  await page.locator('.ws-line__edit-tray:visible').first().click();
  await page.locator('.pdm-tray').waitFor();
  assert.match(await cta.innerText(),/108[,.]00/);
  await row('Thon').locator('button').first().click();
  assert.equal(await cta.isDisabled(),true);
  await tap('Club',1);
  assert.match(await cta.innerText(),/109[,.]00/);
  await cta.click();
  await page.waitForSelector('.pdm',{state:'hidden'});
  await page.locator('.ws-line__edit-tray:visible').first().waitFor();
  await page.waitForTimeout(500);
  assert.equal(quotes.at(-1).products.length,1);
  assert.deepEqual(quotes.at(-1).products[0].composition_selection,{version:2,items:[{item_id:11,quantity:11},{item_id:12,quantity:9}]});
  assert.deepEqual(errors,[]);
  await context.close();
  console.log('PASS tray selection, quote, reload and edit at '+width);
}
/* Editing a tray REPLACES its basket line, it does not add a second one. Its own
   units were counted against the stock it needed, so a tray holding the whole
   remaining stock reported « Stock épuisé » and could never be edited again. */
async function editAtStockLimit(browser, width) {
  const context=await browser.newContext({ignoreHTTPSErrors:true, viewport:{width,height:960}, serviceWorkers:'block'});
  const errors=[], quotes=[];
  const definition={version:1, name:'Composition', min_pieces:2, max_pieces:2, items:[
    {id:21, id_product:401, name:'Thon', max_quantity:null, is_available:true, price_delta:'0.00', allergen_codes:[], lead_time:0},
    {id:22, id_product:402, name:'Club', max_quantity:null, is_available:true, price_delta:'0.00', allergen_codes:[], lead_time:0}]};
  await context.route('**/*',async route=>{
    const req=route.request(), url=new URL(req.url());
    if(!url.pathname.includes('/api/v1/')) return staticBuild(route,build);
    let body=[];
    if(url.pathname.endsWith('/shops')) body=[{id:2,name:'Test shop',default_lang:'fr',languages:'pl,fr,nl',collect_enabled:1}];
    else if(url.pathname.endsWith('/products/available')) body=[{id:10,name:'Plateau de mini sandwiches',id_category:3,is_active:1,webshop_active:1,click_and_collect:1,is_divisible:0,is_piece_based:1,has_composition:true,
      category:{id:3,name:'Food',groups:[]},webshop:{price_gross:'50.00',allergen_codes:[]},portions:[],availability_periods:[],
      inventory_initialized_at:'2026-01-01 08:00:00',webshop_availability:{status:'available',inventory_enforced:true,quantity_available:2}}];
    else if(url.pathname.endsWith('/composition')) body=definition;
    else if(url.pathname.endsWith('/cart/quote')) {
      const payload=req.postDataJSON();
      quotes.push(payload);
      const items=payload.products.map(l=>({...l,
        composition_snapshot:(l.composition_selection?.items||[]).map(row=>({...row,id_product:0,allergen_codes:[],name:definition.items.find(i=>i.id===row.item_id).name})),
        unit_gross_price:'50.00', total_gross_value_after_discount:(50*l.quantity).toFixed(2)}));
      const total=items.reduce((sum,line)=>sum+Number(line.total_gross_value_after_discount),0).toFixed(2);
      body={items,totals:{gross_before_discount:total,gross_after_discount:total,discount:'0.00'},applied_promotions:[],promotion_suggestions:[]};
    }
    else if(url.pathname.endsWith('/config')||url.pathname.endsWith('/brand')) body={};
    else if(url.pathname.endsWith('/availability/slots')) body=[{id:1,label:'12:00 – 14:00',start:'12:00',end:'14:00',available:true}];
    return route.fulfill({json:body});
  });
  const page=await context.newPage();
  page.setDefaultTimeout(5000);
  page.on('pageerror',e=>{errors.push(e.message); console.error(e);});
  await page.goto('https://webshop.tfbuddy.local/?shop=2&category=all');
  await page.locator('.ws-cookie-panel button').first().click();
  const cta=page.locator('.pdm-cta');
  const plus=name=>page.locator('.pdm-tray .pdm-options__row').filter({hasText:name}).locator('button').last();
  const minus=name=>page.locator('.pdm-tray .pdm-options__row').filter({hasText:name}).locator('button').first();
  await page.locator('.ws-card .ws-add').first().click();
  await page.locator('.pdm-tray').waitFor();
  await plus('Thon').click();
  await plus('Club').click();
  await page.locator('.pdm-foot .pdm-qty__btn').last().click();   // two trays: the whole stock
  assert.match(await cta.innerText(),/100[,.]00/);
  await cta.click();
  await page.waitForSelector('.pdm',{state:'hidden'});
  if(await page.locator('.ws-tabbar__btn--cart').isVisible()) await page.locator('.ws-tabbar__btn--cart').click();
  await page.locator('.ws-line__edit-tray:visible').first().click();
  await page.locator('.pdm-tray').waitFor();
  assert.equal(await page.locator('.pdm-delivery-notice',{hasText:'Stock épuisé'}).count(),0);
  assert.match(await cta.innerText(),/Enregistrer/);
  assert.equal(await cta.isDisabled(),false);
  await minus('Thon').click();
  await plus('Club').click();
  await cta.click();
  await page.waitForSelector('.pdm',{state:'hidden'});
  await page.locator('.ws-line__edit-tray:visible').first().waitFor();
  await page.waitForTimeout(500);
  assert.equal(quotes.at(-1).products.length,1);
  assert.equal(quotes.at(-1).products[0].quantity,2);
  assert.deepEqual(quotes.at(-1).products[0].composition_selection,{version:1,items:[{item_id:22,quantity:2}]});
  assert.deepEqual(errors,[]);
  await context.close();
  console.log('PASS tray edit at the stock limit at '+width);
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined, headless:true,args:['--no-sandbox']});
  try { for(const width of [390,1440]) { await scenario(browser,width); await editAtStockLimit(browser,width); } }
  finally {await browser.close();}
})().catch(error=>{console.error(error);process.exit(1);});
