// Existing option counters with a menu or an automatic 4+1. Static build and intercepted API.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const serveBuild = require('./helpers/static-build.cjs');

const product = (id,name,price) => ({
  id, name, id_category:3, is_active:1, webshop_active:1, click_and_collect:1, office_delivery:1, is_piece_based:1,
  has_menu_options:id===10, has_personalization:id!==12, category:{id:3,name:'Food',groups:[]},
  webshop:{price_gross:price,allergen_codes:[]}, portions:[], availability_periods:[],
  webshop_availability:{status:'not_enforced',inventory_enforced:false}
});
const definition = required => ({version:1,combinable:true,groups:[{
  id:1,name:'Options',min_select:required?1:0,max_select:1,required,
  options:[{id:21,name:'Salade frisée',operation:'ADD',price_delta:required?'1.00':'0.00'},
    {id:22,name:'Tomates cerises',operation:'ADD',price_delta:required?'1.50':'0.00'}]
}]});
const menu = {id:6,base_portion_id:null,menu_id:5,version:5,menu_name:'Menu Lunch',name:'& Boisson',base_total:8.3,price_modifier:2,
  slots:[{id:8,label:'Boisson',required:true,kind:'multi',min_select:1,max_select:1,choices:[
    {id:31,product_id:51,label:'Cola',delta:1.9,lead_time:0},{id:32,product_id:52,label:'Eau',delta:1.9,lead_time:0}
  ]}]};
const offer = {id_promotion:4,name:'4+1',promotion_type:'BUY_X_GET_Y',is_available:true,
  trigger:{quantity:4,quantity_unit:'ITEM'},reward:{delivery_mode:'IMMEDIATE',type:'FREE',quantity:1},
  items:[{id_product:11,product_name:'Cinnamon',role:'trigger_and_reward',quantity:'5',trigger_quantity:'4',reward_quantity:'1'}],
  reward_options:[{id_product:11,id_product_portion:null,quantity:'1',additional_cost_gross:'0.00'}]};

function quote(p) {
  const count = p.products.reduce((n,l) => n + (l.id_product===11 ? l.quantity : 0),0);
  const items = p.products.map(l => {
    const option = l.personalization_selection?.option_ids[0];
    const price = l.id_product===10 ? (l.menu_selection?10.2:6.3)+(option===21?1:option===22?1.5:0) : 3;
    const drink = l.menu_selection?.steps[0].choice_ids[0];
    return {...l, unit_gross_price:price.toFixed(2), total_gross_value_after_discount:(price*l.quantity).toFixed(2),
      personalization_snapshot:option?[{name:'Options',value:option===21?'Salade frisée':'Tomates cerises'}]:[],
      menu_snapshot:drink?{name:'Menu Lunch',formula_name:'& Boisson',components:[
        {step_id:null,product_name:'Américain'}, {step_id:8,step_label:'Boisson',product_name:drink===31?'Cola':'Eau'}]}:null};
  });
  const total = items.reduce((sum,line)=>sum+Number(line.total_gross_value_after_discount),0);
  const discount = Math.floor(count/5)*3;
  return {items,totals:{gross_before_discount:total.toFixed(2),gross_after_discount:(total-discount).toFixed(2),discount:discount.toFixed(2)},
    applied_promotions:discount?[{id_promotion:4,source:'AUTOMATIC',discount_total:discount.toFixed(2),promotion_type:'BUY_X_GET_Y'}]:[],
    promotion_suggestions:p.promotion_preview_line_key?[offer]:[]};
}

async function scenario(browser,width) {
  const context = await browser.newContext({viewport:{width,height:900},hasTouch:width<600,serviceWorkers:'block'});
  const quotes=[], errors=[];
  await context.route('**/*',async route=>{
    const req=route.request(), url=new URL(req.url());
    if(!url.pathname.includes('/api/v1/')) return serveBuild(route,process.env.BUILD_DIR||'dist');
    let body=[];
    if(url.pathname.endsWith('/shops')) body=[{id:2,name:'Test shop',default_lang:'fr',languages:'fr,nl',collect_enabled:1,delivery_enabled:1}];
    else if(url.pathname.endsWith('/products/available')) body=[product(10,'Américain','6.30'),product(11,'Cinnamon','3.00'),product(12,'Plain','3.00')];
    else if(url.pathname.endsWith('/products/10/menus')) body=[menu];
    else if(url.pathname.endsWith('/personalization')) body=definition(url.pathname.includes('/10/'));
    else if(url.pathname.endsWith('/cart/quote')) {
      const p=req.postDataJSON();
      if(!p.promotion_preview_line_key && !p.products.some(l=>l.promotion_group)) quotes.push(p);
      body=quote(p);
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
  const open=name=>page.locator('.ws-card .ws-card__name').filter({hasText:name}).first().click();
  const row=name=>page.locator('.pdm-options__row').filter({hasText:name});
  const plus=name=>row(name).locator('button').last().click();
  const cta=page.locator('.pdm-cta');
  const formula=page.locator('.pdm-bcard__top').filter({hasText:'& Boisson'});
  await open('Américain');
  await plus('Salade frisée');
  await formula.click();
  await page.getByRole('button',{name:'Cola',exact:true}).click();
  assert.match(await cta.innerText(),/11,20/);
  await page.locator('.pdm-bcard__top').first().click();
  assert.match(await cta.innerText(),/7,30/);
  await formula.click();
  await page.getByRole('button',{name:'Cola',exact:true}).click();
  await plus('Tomates cerises');
  assert.equal(await row('Eau').locator('button').last().isDisabled(),true);
  await row('Cola').locator('button').first().click();
  assert.equal(await cta.isDisabled(),true);
  await plus('Eau');
  assert.match(await cta.innerText(),/22,90/);
  await cta.click();
  await page.locator('.pdm').waitFor({state:'detached'});
  await page.waitForTimeout(500);
  assert.deepEqual(quotes.at(-1).products.map(p=>[p.quantity,p.personalization_selection.option_ids,p.menu_selection.steps[0].choice_ids]),[[1,[21],[31]],[1,[22],[32]]]);
  // A standalone configured menu must survive before any promotion line exists.
  const menuCalls=quotes.length;
  await page.reload();
  await page.locator('.ws-cookie-panel button').first().click();
  await page.locator('.ws-card .ws-add').first().waitFor();
  await page.waitForTimeout(500);
  assert.ok(quotes.length > menuCalls);
  assert.deepEqual(quotes.at(-1).products.map(p=>p.menu_selection.steps[0].choice_ids),[[31],[32]]);
  await open('Cinnamon');
  await plus('Salade frisée');
  await plus('Salade frisée');
  await plus('Tomates cerises');
  assert.match(await cta.innerText(),/12,00/);
  await plus('Tomates cerises');
  await page.locator('.pdm .ws-gauge__head span').filter({hasText:'3,00'}).waitFor();
  assert.match(await cta.innerText(),/12,00/);
  await cta.click();
  await page.locator('.pdm').waitFor({state:'detached'});
  await page.waitForTimeout(500);
  assert.deepEqual(quotes.at(-1).products.filter(p=>p.id_product===11).map(p=>[p.quantity,p.personalization_selection?.option_ids]),[[1,undefined],[2,[21]],[2,[22]]]);
  if(await page.locator('.ws-tabbar__btn--cart').isVisible()) await page.locator('.ws-tabbar__btn--cart').click();
  const before=quotes.at(-1).products;
  const calls=quotes.length;
  await page.reload();
  await page.locator('.ws-cookie-panel button').first().click();
  await page.locator('.ws-card .ws-add').first().waitFor();
  if(await page.locator('.ws-tabbar__btn--cart').isVisible()) await page.locator('.ws-tabbar__btn--cart').click();
  await page.locator('.ws-line__opt:visible').first().waitFor();
  await page.waitForTimeout(500);
  assert.ok(quotes.length > calls);
  assert.deepEqual(quotes.at(-1).products,before);
  const labels=await page.locator('.ws-line__opt:visible').allInnerTexts();
  assert.ok(labels.some(label=>label.includes('Cola')));
  assert.ok(labels.some(label=>label.includes('Eau')));
  assert.ok(labels.some(label=>label.includes('Salade frisée')));
  assert.deepEqual(errors,[]);
  await context.close();
  console.log('PASS options, mixed menus, à la carte and 4+1 at '+width);
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined, headless:true,args:['--no-sandbox']});
  try { for(const width of [390,1440]) await scenario(browser,width); }
  finally {await browser.close();}
})().catch(error=>{console.error(error);process.exit(1);});
