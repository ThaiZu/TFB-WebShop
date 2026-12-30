// Exercise a production build. Every origin is intercepted, including auth, SMS and Stripe.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const serveBuild = require('./static-build.cjs');

const ref = 'WEB-2-20261222-ABCDEF';
const product = (id, name, price, allergen_codes, fields = {}) => ({
  id, name, id_category:3, is_active:1, webshop_active:1, is_piece_based:1, click_and_collect:1,
  category:{id:3,name:'Bread',groups:[]}, webshop:{price_gross:String(price),allergen_codes,ingredients:''},
  portions:[], availability_periods:[], webshop_availability:{status:'not_enforced',inventory_enforced:false}, ...fields,
});
const catalogue = [
  product(11,'Brioche',10,['eggs']),product(12,'Cola',2,[]),product(13,'Cookie',3,['eggs']),
  product(14,'Pomme',4,null),product(15,'Menu',5,[],{has_menu_options:1}),product(16,'Orange',6,[]),
];
const launch = () => chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox']});

async function shop(browser, {width,lang='fr',enabled=true,recommend=false,lost=false,expiry=false,redirect=false,recoverPayment=false,promotion=false,noteProducts=[11,12],todayOnly=[],shops=['Shop A'],quoteFault}) {
  const context = await browser.newContext({viewport:{width,height:890},isMobile:width<600,hasTouch:width<600,serviceWorkers:'block'});
  const page = await context.newPage();
  const calls = [], errors = [];
  let total, login=false;
  const today = new Date().toLocaleDateString('sv-SE');
  const requests = path => calls.filter(c => c.path.endsWith(path));
  page.setDefaultTimeout(7500);
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(lang => {
    const now = Date.now();
    sessionStorage.setItem('ws.session.v1:ws.lang',JSON.stringify({value:lang,createdAt:now,expiresAt:now+43200000}));
  },lang);
  await context.route('**/*',async route=>{
    const req = route.request(), url = new URL(req.url()), path = url.pathname;
    if (url.hostname==='webshop.test') return serveBuild(route,process.env.FIDELITY_BUILD||'dist');
    if (url.hostname!=='api.example.invalid') return route.abort();
    const body = req.postData() ? req.postDataJSON() : null;
    calls.push({path,body,headers:req.headers(),url:url.href});
    let status=200, json=[];
    if (path.endsWith('/shops')) json=shops.map((name,i)=>({id:2+i,name,default_lang:lang,languages:'pl,fr,nl',collect_enabled:1}));
    else if (path.endsWith('/products/available')) json=catalogue
      .filter(p=>!todayOnly.includes(p.id) || url.searchParams.get('date')===today)
      .map(p=>noteProducts.includes(p.id) ? {...p,order_note_enabled:1} : p);
    else if (path.endsWith('/cart/quote')) {
      const fault = quoteFault && !body.promotion_preview_line_key && quoteFault(body,today);
      if (fault) return fault==='offline' ? route.abort() : route.fulfill({status:400,json:{code:fault}});
      const items=body.products.map(line=>{
        const price=Number(catalogue.find(c=>c.id===line.id_product).webshop.price_gross);
        return {...line,total_gross_value_after_discount:price*line.quantity,unit_gross_price:price};
      });
      const gross=items.reduce((sum,line)=>sum+line.total_gross_value_after_discount,0);
      json={items, shopping_context:body.shopping_context, billing:{mode:'person'},
        applied_promotions:promotion && body.selected_automatic_promotion_id===56 ? [{id_promotion:56}] : [],
        totals:{gross_before_discount:gross,gross_after_discount:gross,discount:0},promotion_suggestions:promotion ? [{
          id_promotion:56,name:'Cola + Brioche',promotion_type:'BUY_X_GET_Y',is_available:true,
          promotion_total_gross_after_discount:'2.00',trigger:{quantity:1,product_ids:[12]},reward:{type:'FREE',quantity:1},
          items:[{id_product:12,quantity:1,product_name:'Cola',role:'trigger'},
            {id_product:11,quantity:1,product_name:'Brioche',role:'reward'}],
        }] : []};
    }
    else if (path.endsWith('/config')) {
      if(enabled===null) status=503;
      json={quickOrderEnabled:enabled};
    }
    else if (path.endsWith('/cross-sell') && recommend) json=catalogue.slice(1)
      .filter(p=>!body.productIds.includes(p.id) && (recommend===true || recommend.includes(p.id)))
      .map(p=>({ruleId:99,productId:p.id,name:p.name,price:Number(p.webshop.price_gross),allergen_codes:p.webshop.allergen_codes}));
    else if (path.endsWith('/availability/slots')) json=[{id:1,label:'15:00 – 15:30',capacity:30,current_orders:0,available:true}];
    else if (path.endsWith('/payment-methods')) json=['shop','deferred','stripe'].map(method=>({method,family:method,label:method}));
    else if (path.endsWith('/quick-session')) json={access_token:'temporary-bearer',session_type:'quick',
      expires_in:expiry && requests('/quick-session').length===1 ? 1 : 1800};
    else if (path.endsWith('/webshop/orders')) {
      total=body.total;
      if (lost && requests('/webshop/orders').length===1) return route.abort();
      json={ok:true,orderRef:ref,total,paymentType:'stripe',paymentStatus:'pending',guestAccessToken:'order-token'};
    }
    else if (path.endsWith('/stripe-checkout')) {
      if(recoverPayment && requests('/stripe-checkout').length===1) {
        status=503; json={description:'WEBSHOP_STRIPE_NOT_CONFIGURED'};
      } else json={status:redirect?'pending':'paid'};
    }
    else if (path.endsWith('/stripe-status')) json={status:recoverPayment && requests('/stripe-checkout').length<2?'not_started':'paid',amountMinor:total*100};
    else if (path.endsWith('/'+ref) || path.endsWith('/orders/me')) {
      const summary={orderRef:ref,total,mode:'collect',status:'new',source:'webshop',itemsCount:2,
        slot:{label:'15:00 – 15:30',dateTime:'2026-12-22 15:00:00'},
        payment:{method:'stripe',status:recoverPayment && requests('/stripe-checkout').length<2?'pending':'paid'}};
      const account=req.headers().authorization==='Bearer account-token';
      if (path.endsWith('/orders/me')) json=account ? [summary] : [];
      else json=account ? {...summary,note:'Emballer séparément',items:[{id:1,name:'Brioche',quantity:2,unitGrossPrice:10,totalGross:20}]}
        : {...summary,creditedPoints:9383};
    }
    else if (path.endsWith('/password/reset/sms/request')) {status=202;json={request_token:'a'.repeat(64),expires_in:180,retry_after:60};}
    else if (path.endsWith('/password/reset/sms/confirm')) json={ok:true};
    else if (path.endsWith('/clients/auth/login')) {login=true;json={session_transport:'cookie',access_token:'account-token'};}
    else if (path.endsWith('/clients/auth/refresh')) {status=401;json={};}
    else if (path.endsWith('/clients/auth/me')) {
      status=login?200:401;
      json=login?{user:{id:1,firstName:'Camille',lastName:'Dupont',email:'',phone:'+32470123456',postalCode:'1000',locality:'Bruxelles',preferredShopId:2,needsPostcode:false,activationRequired:false,invoice:{}}}:{};
    }
    else if (path.endsWith('/personal/wallet')) json={balance:9383,offers:[],history:[]};
    else if (path.endsWith('/privacy-config')) json={schemaVersion:1,scope:'atelierby',policyVersion:'test',consentMode:'basic',choiceLifetimeMonths:6,status:'ready',policies:{},integrations:{}};
    else if (path.endsWith('/locale')) json={language:lang};
    await route.fulfill({status,json});
  });
  const url = 'https://webshop.test/?shop=2&category=category%3A3';
  await page.goto(url);
  await page.locator('.ws-card').first().waitFor();
  await page.waitForFunction(()=>window.WSConsent?.configuration()!=null);
  if(await page.locator('.ws-cookie-panel').count())await page.locator('.ws-cookie-actions button').last().click();
  const cart = page.locator('.ws-basket:visible');
  const next = page.locator('.ws-checkout__foot-actions .ws-cta');
  const openCart = async () => {if (width<=1024) await page.locator('.ws-tabbar__btn--cart').click();};
  // Highlights an allergen from the « 14 allergens » window.
  const mark = async name => {
    await page.locator('.ws-nav__allergens-btn').click();
    await page.locator('.al-card',{hasText:name}).click();
    await page.locator('.al-actions__go').click();
    await page.locator('.al-modal').waitFor({state:'detached'});
  };
  const add = async note => {
    await page.locator('.ws-card .ws-card__name').first().click();
    if (note) {
      await page.locator('.pdm-fold').filter({has:page.locator('.pdm-note')}).locator('summary').click();
      await page.locator('.pdm-note').fill(note);
    }
    await page.locator('.pdm-cta').click();
    await page.locator('.pdm-cta').waitFor({state:'detached'});
  };
  const chooseSlot = async () => {
    await page.locator('.ws-slot').first().click();
    await next.click();
  };
  const submitContact = async () => {
    await page.locator('.ws-quick [autocomplete=given-name]').fill('Camille');
    await page.locator('.ws-quick [autocomplete=family-name]').fill('Dupont');
    await page.locator('#quick-phone').fill('0470 12 34 56');
    await next.click();
    await page.locator('input[name=payment]:checked').waitFor({state:'attached'});
  };
  const screenshot = async name => {
    if (process.env.GUEST_SCREEN_DIR) {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({path:process.env.GUEST_SCREEN_DIR+'/'+name+'-'+width+'.png',animations:'disabled'});
    }
  };
  const close = async () => {await context.close();assert.deepEqual(errors,[]);};
  return {page,errors,calls,requests,ref,url,cart,next,openCart,add,mark,chooseSlot,submitContact,screenshot,close};
}
module.exports={launch,shop};
