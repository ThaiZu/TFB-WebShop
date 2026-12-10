const assert = require('node:assert/strict');
const path = require('node:path');
const {build} = require('esbuild');
const {chromium} = require('playwright');

(async () => {
  const root = path.resolve(__dirname, '..');
  const bundle = await build({
    stdin: {
      resolveDir: root, loader: 'jsx',
      contents: `
        import React from 'react';
        import {createRoot} from 'react-dom/client';
        import {LoyaltyWallet} from './webshop-loyalty-wallet.jsx';
        import labels from './public/locales/pl.json';
        window.React = React;
        window.useT = () => ({t: (key, vars={}) => Object.entries(vars).reduce((s,[k,v])=>s.replace('{'+k+'}',v), labels[key] || key), lang: 'pl'});
        window.joinRequests = 0;
        window.WSAuth = {
          authenticatedJson: async (url, options) => {
            if (url.endsWith('/personal/join')) {
              if (options.method !== 'POST' || JSON.parse(options.body).campaign_id !== 2) throw new Error('Unexpected enrollment');
              window.joinRequests++;
              return {response: {ok:true}, data:{}};
            }
            if (url.endsWith('/personal/redeem')) {
              const intent = JSON.parse(options.body);
              if (intent.campaign_id !== 27 || intent.product_id !== undefined) throw new Error('Invalid offer identity');
              const saved = sessionStorage.getItem('mock-issued-voucher');
              if (!saved) {
                sessionStorage.setItem('mock-issued-voucher', intent.request_key);
                throw new Error('Lost response after commit');
              }
              if (saved !== intent.request_key) throw new Error('Duplicate redemption');
              return {response:{ok:true}, data:{voucher_code_id:5}};
            }
            if (url.endsWith('/wallet?history_before=11')) return {response:{ok:true}, data:{history:[{source:'PURCHASE',points:99,occurred_at:'2026-12-01'}],history_next:null}};
            if (!url.endsWith('/personal/wallet')) throw new Error('Unexpected path');
            return {response:{ok:true}, data:{balance:window.testRewards && sessionStorage.getItem('mock-issued-voucher') ? 0 : 12,history:window.testRewards ? Array.from({length:10},()=>({source:'PURCHASE',points:1,occurred_at:'2026-12-01'})) : [],history_next:window.testRewards?11:null,
              offers:window.testRewards ? [{campaign_id:27,product_id:null,point_price:12,name:'Zestaw degustacyjny',validity_days:30,products:[{id:1200001,name:'Pierwszy produkt — 1/4',image_url:'https://wallet.test/reward.webp'},{id:1200002,name:'Drugi produkt — 1/4',image_url:'https://wallet.test/second.webp'}]}] : [],
              weekly_bingo:window.withWeeks ? {joined:true, name:'Winter',aliases:{pl:'Sezon zimowy'}, starts_at:'2027-01-04', ends_at:'2027-04-04',
                threshold_cents:1000,rewards:{3:200,6:200,9:200,12:200,13:1000}, weeks:Array.from({length:13},(_,i)=>({start:new Date(Date.UTC(2027,0,4+i*7)).toISOString().slice(0,10),theme:i?'':'Coffee', aliases:i?{}:{pl:'Kawa'}, icon:'heart',amount_cents:i?0:1100,complete:!i,state:i?'future':'current'}))} : null,
              bingo:window.noCampaign ? null : {id:2,name:'Listopad',joined:window.joinRequests > 0,
                starts_at:'2026-11-01 00:00:00', ends_at:'2026-12-01 00:00:00',
                tasks:['PURCHASES','QUANTITY','SPEND','DAYS'].map((type,i)=>({id:i+1,name:'Zadanie '+(i+1),type,
                  progress:window.joinRequests ? 1 : 0, target:2, points:3, complete:i===0 && window.joinRequests>0}))}}};
          },
        };
        createRoot(document.getElementById('root')).render(<LoyaltyWallet identity={{status:'loading'}}
          shopId={1} user={{id: 1}} onClose={() => {}}/>);
      `,
    },
    loader: {'.jpg': 'dataurl', '.ttf': 'dataurl', '.otf': 'dataurl', '.svg': 'dataurl'},
    bundle: true, write: false, format: 'iife', logLevel: 'silent', outdir: 'out',
    define: {'import.meta.env.BASE_URL': JSON.stringify('/shop/'), __WS_API_BASE_URL__: JSON.stringify('https://api.example.invalid/api/v1')},
  });
  const browser = await chromium.launch({
    headless: true, executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', args: ['--no-sandbox'],
  });
  try {
    const page = await browser.newPage({viewport: {width: 390, height: 844}});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setContent('<!doctype html><meta name="viewport" content="width=device-width"><div id="root"></div>');
    const css = bundle.outputFiles.find(file => file.path.endsWith('.css'));
    if (css) await page.addStyleTag({content: css.text});
    await page.addScriptTag({content: bundle.outputFiles.find(file => file.path.endsWith('.js')).text});
    await page.getByRole('button', {name: 'Bingo', exact: true}).click();
    await page.getByRole('button', {name: 'Dołącz', exact: true}).click({timeout: 5000}).catch(async error => { throw new Error((await page.locator('body').innerText()) + '\n' + errors.join(' | '), {cause: error}); });
    await page.getByText('✓ Ukończono', {exact:true}).waitFor();
    assert.equal(await page.locator('.ws-bingo li').count(), 4);
    assert.equal(await page.locator('.ws-bingo li.is-complete').count(), 1);
    assert.equal(await page.evaluate(() => window.joinRequests), 1);
    await page.reload();
    await page.setContent('<div id="root"></div>');
    await page.evaluate(() => {window.noCampaign = true;});
    await page.addScriptTag({content: bundle.outputFiles.find(file => file.path.endsWith('.js')).text});
    await page.getByRole('button', {name:'Bingo', exact:true}).click();
    await page.getByText('Obecnie nie trwa żadna edycja Bingo.').waitFor();
    await page.route('http://wallet.test/shop/bingo-week-icons.svg', route => route.fulfill({
      path: path.join(root, 'public/bingo-week-icons.svg'), contentType: 'image/svg+xml',
    }));
    await page.route('http://wallet.test/', route => route.fulfill({body:'<div id="root"></div>', contentType:'text/html'}));
    await page.goto('http://wallet.test/');
    await page.evaluate(() => {window.noCampaign = true;});
    await page.addScriptTag({content: bundle.outputFiles.find(file => file.path.endsWith('.js')).text});
    await page.locator('.ws-points-hero__balance').waitFor();
    await page.evaluate(() => {window.withWeeks = true;});
    await page.getByRole('button', {name:'Bingo', exact:true}).click();
    await page.getByRole('heading', {name:'Sezon zimowy'}).waitFor();
    await page.getByText('Kawa', {exact:true}).waitFor();
    assert.equal(await page.locator('.ws-weekly-cell').count(),13);
    assert.equal(await page.locator('.ws-weekly-reward').count(),5);
    assert.equal(await page.locator('.ws-weekly-cell[aria-current="step"]').count(),1);
    await page.getByText(/Uczestniczysz automatycznie/).waitFor();
    assert.equal(await page.evaluate(() => window.joinRequests), 0);
    await page.waitForFunction(() => document.querySelector('use[href="/shop/bingo-week-icons.svg#heart"]')?.getBBox().width > 0);
    assert.equal(await page.getByText('Obecnie nie trwa żadna edycja Bingo.').count(), 0);
    await page.route('https://wallet.test/', route => route.fulfill({body:'<div id="root"></div>', contentType:'text/html'}));
    await page.goto('https://wallet.test/');
    await page.route('https://wallet.test/reward.webp', route => route.fulfill({path:path.join(root,'assets/product_pictures/1200001.webp')}));
    await page.route('https://wallet.test/second.webp', route => route.fulfill({path:path.join(root,'assets/product_pictures/1200002.webp')}));
    async function openPoints() {
      await page.evaluate(() => {window.testRewards = true;});
      await page.addScriptTag({content:bundle.outputFiles.find(file => file.path.endsWith('.js')).text});
      await page.getByRole('button',{name:'Punkty',exact:true}).click();
    }
    await openPoints();
    assert.equal(await page.locator('.ws-points-nav button').first().getAttribute('aria-pressed'),'true');
    await page.locator('.ws-reward-offer').waitFor();
    await page.getByRole('button',{name:'Przegląd',exact:true}).click();
    assert.equal(await page.locator('.ws-personal-history li').count(),10);
    await page.getByRole('button',{name:'Dalej',exact:true}).click();
    await page.getByText('+99',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Wstecz',exact:true}).click();
    await page.getByRole('button',{name:'Produkty za punkty'}).click();
    await page.waitForFunction(()=>{const pictures=[...document.querySelectorAll('.ws-reward-offer img')];return pictures.length===2 && pictures.every(picture=>picture.naturalWidth>0);});
    await page.getByRole('button',{name:'Odbierz voucher'}).click();
    await page.getByText('Sprawdź poprzedni odbiór').waitFor();
    await page.reload();
    await openPoints();
    await page.getByRole('button',{name:'Sprawdź poprzedni odbiór'}).click();
    await page.getByText('Voucher jest już na Twoim koncie.').waitFor();
    assert.equal(await page.getByRole('button',{name:'Brakuje 12 pkt'}).isDisabled(),true);
    assert.deepEqual(errors, []);
    console.log('PASS: Fidelity wallet, explicit enrollment, four task types, progress and a gap between editions a configured weekly icon and redemption recovery after reload at 390 px');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
