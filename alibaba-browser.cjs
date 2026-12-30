'use strict';
// Read ordinary rendered Alibaba.com pages in a dedicated Chrome profile.
// No undocumented API, stealth plugin, CAPTCHA solving, credential access or supplier writes.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawn}=require('node:child_process');
const {z,str}=require('./schema.cjs');
const {supplierId}=require('./core.cjs');
const fields={action:z.enum(['status','login','lookup']),products:z.array(z.object({name:str,searchTerms:str.optional(),supplierUrl:z.string().url().optional(),piecesPerOffer:z.number().int().min(1).max(20).default(1),testPieces:z.number().int().min(1).max(20).default(20)}).strict()).min(1).max(4).optional()};
const port=Number(process.env.AFIRCANO_ALIBABA_CDP_PORT||9351);
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid Alibaba dedicated Chrome port');
const profile=path.resolve(process.env.AFIRCANO_ALIBABA_PROFILE||path.join(__dirname,'data','alibaba-chrome'));
const chrome=process.env.AFIRCANO_ALIBABA_CHROME||({darwin:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',win32:path.join(process.env.PROGRAMFILES||'C:/Program Files','Google/Chrome/Application/chrome.exe'),linux:'/usr/bin/google-chrome'}[process.platform]);
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuala_Lumpur',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function canonical(value){
 try{const u=new URL(value);if(u.protocol!=='https:'||!/(^|\.)alibaba\.com$/i.test(u.hostname)||!u.pathname.startsWith('/product-detail/')||!supplierId(u.href))return null;return 'https://www.alibaba.com'+u.pathname;}catch{return null;}
}
function unique(values){const map=new Map(values.map(v=>[JSON.stringify(v),v]));return map.size===1?[...map.values()][0]:undefined}
function facts(text,product,link){
 // Only explicitly single-package labels and separate USD price/quantity pairs are accepted.
 const normalized=text.replace(/\u00a0/g,' ').replace(/\r/g,'');
 const matches=(r)=>Array.from(normalized.matchAll(r));
 const weights=matches(/\bsingle gross weight\s*:?\s*(\d+(?:\.\d+)?)\s*(kg|g)\b/gi).map(m=>Number(m[1])*(m[2].toLowerCase()==='kg'?1000:1)).filter(v=>v>0);
 const sizes=matches(/\bsingle package size\s*:?\s*(\d+(?:\.\d+)?)\s*(?:x|×|\*)\s*(\d+(?:\.\d+)?)\s*(?:x|×|\*)\s*(\d+(?:\.\d+)?)\s*cm\b/gi).map(m=>({length:Number(m[1]),width:Number(m[2]),height:Number(m[3])})).filter(v=>Object.values(v).every(x=>x>0));
 const moqs=matches(/\b(?:min(?:imum)?\.?\s*order(?:\s*quantity)?|moq)\s*:?\s*(\d+)\s*(?:pieces?|pcs?)\b/gi).map(m=>Number(m[1])).filter(v=>v>0);
 const models=matches(/(?:^|\n)\s*(?:model number|model no\.?|sku)\s*:?\s*\n?\s*([^\n]{1,100})/gi).map(m=>m[1].trim()).filter(v=>v&&!/^(?:select|custom|multiple|various|see|n\/a)\b/i.test(v));
 const tiers=matches(/(?:^|\n)\s*(?:(\d+)\s*[-–]\s*(\d+)|(?:≥|>=)\s*(\d+))\s*(?:pieces?|pcs?)\s*\n\s*(?:US\$|USD\s*)\s*(\d+(?:\.\d{1,4})?)(?![\d.,-])/gi).map(m=>({minimumQuantity:Number(m[1]||m[3]),...(m[2]?{maximumQuantity:Number(m[2])}:{}),unitCostUsd:Number(m[4])})).filter(v=>v.unitCostUsd>0&&v.minimumQuantity>0&&(!v.maximumQuantity||v.maximumQuantity>=v.minimumQuantity));
 const packed=unique(weights),dimensions=unique(sizes),moq=unique(moqs),model=unique(models),tier=unique(tiers.filter(t=>t.minimumQuantity<=product.testPieces&&(!t.maximumQuantity||t.maximumQuantity>=product.testPieces)));
 const evidenceLines=normalized.split('\n').map(x=>x.trim()).filter(Boolean);
 const evidence=[];for(let i=0;i<evidenceLines.length;i++)if(/single gross weight|single package size|model number|\bmoq\b|min(?:imum)?\.? order|US\$|\bUSD\b|\bpieces\b/i.test(evidenceLines[i])){const s=evidenceLines.slice(Math.max(0,i-1),i+2).join(' | ').slice(0,250);if(!evidence.includes(s))evidence.push(s);if(evidence.length>=14)break;}
 // Listing-wide attributes are observations, not verified variant-specific packaging.
 // Never assert exact SKU match or product-only price based solely on an arbitrary rendered listing.
 return {supplierUrl:link,observed:{...(packed?{singleGrossGrams:packed}:{}),...(dimensions?{singlePackageDimensionsCm:dimensions}:{}),...(moq?{moq}:{}),...(model?{model}:{}),...(tiers.length?{usdTiers:tiers.slice(0,6)}:{}),...(tier?{tierAtTestQuantity:tier}:{}),evidenceLines:evidence},offer:{supplierUrl:link,...(model?{sku:model}:{}),exactSkuConfirmed:false,...(packed?{packedGramsPerPiece:packed,grossWeightConfirmed:false}:{}),...(dimensions?{packagedDimensionsCm:dimensions,dimensionsConfirmed:false}:{}),...(moq?{moq}:{}),...(tier?{quote:{...tier,productOnlyPriceConfirmed:false}}:{}),evidence:{checkedOn:today(),attestedBy:'AFIRCANO rendered listing reader',note:'Visible listing fields only; confirm exact selected SKU, packaging and eligible USD product-only price against evidence. '+evidence.join('; ').slice(0,1400)}}};
}
function isBlocked(title,text,url){
 return !/^https:\/\/([^/]+\.)?alibaba\.com\//i.test(url)||/captcha|access denied|verify you are human|security verification|unusual traffic|robot check|please verify your identity/i.test(title+' '+text.slice(0,900))||/\/(?:login|signin)(?:[/?]|$)/i.test(url);
}
let busy=false;
async function run(input,{playwright,inspectPage}={}){
 const a=z.object(fields).strict().parse(input);
 if(a.action==='status'){
  let connected=false;try{const response=await fetch('http://127.0.0.1:'+port+'/json/version',{signal:AbortSignal.timeout(1200)});connected=response.ok&&!!(await response.json()).webSocketDebuggerUrl;}catch{}
  return {available:!!chrome&&fs.existsSync(chrome),profileExists:fs.existsSync(profile),connected,ready:connected?'Dedicated browser reachable; supplier access not verified until lookup':'Run dedicated login and keep its window open',mode:'local read-only; no paid API key'};
 }
 if(a.action==='login'){
  if(!chrome||!fs.existsSync(chrome))throw Error('Install Google Chrome or set AFIRCANO_ALIBABA_CHROME');
  fs.mkdirSync(profile,{recursive:true,mode:0o700});
  const p=spawn(chrome,['--user-data-dir='+profile,'--remote-debugging-address=127.0.0.1','--remote-debugging-port='+port,'--no-first-run','https://www.alibaba.com/'],{detached:true,stdio:'ignore'});await new Promise((resolve,reject)=>{p.once('spawn',resolve);p.once('error',reject)});p.unref();
  return {status:'LOGIN_WINDOW_REQUESTED',next:'If sign-in is needed, sign in manually in this dedicated window, then keep that dedicated window open for lookup. Never paste passwords into the MCP.'};
 }
 if(!a.products)throw Error('products required');
 for(const p of a.products)if(p.supplierUrl&&!canonical(p.supplierUrl))throw Error('Only exact https Alibaba.com product-detail links supported');
 if(busy)throw Error('Alibaba reader busy; wait for the first lookup to complete');
 if(!chrome||!fs.existsSync(chrome))return {status:'BROWSER_UNAVAILABLE',next:'Use existing alibaba_source public search; no paid fallback.'};
 busy=true;let browser,page;
 try{
  const pw=playwright||require('playwright-core');
  browser=await pw.chromium.connectOverCDP('http://127.0.0.1:'+port,{timeout:5000});
  const context=browser.contexts()[0];if(!context)throw Error('Dedicated Chrome session not available');
  page=await context.newPage();
  const read=inspectPage|| (async (url)=>{
   const response=await page.goto(url,{waitUntil:'domcontentloaded',timeout:25000});
   await page.locator('body').waitFor({timeout:10000});
   // Normal UI render, not repeated retries or automated interaction with access challenges.
   const text=(await page.locator('body').innerText({timeout:8000})).slice(0,120000),title=await page.title();
   if([401,403,429].includes(response?.status())||isBlocked(title,text,page.url()))return {blocked:true};
   const links=await page.locator('a[href*="/product-detail/"]').evaluateAll(els=>els.filter(e=>e.getClientRects().length).map(e=>({url:e.href,title:(e.innerText||e.getAttribute('title')||'').trim().slice(0,140)})).filter(x=>x.title).slice(0,40));
   return {text,title,url:page.url(),links};
  });
  const results=[];
  for(const product of a.products){
   const url=product.supplierUrl?canonical(product.supplierUrl):'https://www.alibaba.com/trade/search?SearchText='+encodeURIComponent(product.searchTerms||product.name);
   let raw;
   try{raw=await read(url);}catch{results.push({name:product.name,status:'PAGE_UNAVAILABLE'});break;}
   if(raw.blocked){results.push({name:product.name,status:'ACCESS_BLOCKED'});break;}
   if(!product.supplierUrl){
    const found=new Map();for(const item of raw.links||[]){const link=canonical(item.url);if(link&&!found.has(link))found.set(link,{supplierUrl:link,title:item.title});}
    results.push({name:product.name,status:found.size?'LISTINGS_FOUND':'NO_VISIBLE_LISTINGS',listings:[...found.values()].slice(0,5)});
   }else{
    if(canonical(raw.url)!==url){results.push({name:product.name,status:'LISTING_MISMATCH'});continue;}
    const parsed=facts(raw.text,product,url);
    results.push({name:product.name,title:raw.title,status:'OBSERVED',...parsed});
   }
  }
  return {status:'LOOKUP_COMPLETE',results,next:'For matching exact links, use observed evidence to confirm selected variant, package and test-quantity product-only USD quote; call alibaba_source evaluate using confirmed facts only. Search results are candidates, not accepted products. Stop on access challenges; manually sign in if needed. No purchases or messages.'};
 }catch(e){return {status:'BROWSER_UNAVAILABLE',reason:String(e.message||e).split('\n')[0].slice(0,220),next:'Run alibaba_browser login once, keep the dedicated window open, then lookup. Or use existing authorized public search. No automatic retry.'};}finally{if(page)await page.close().catch(()=>{});if(browser)await browser.close().catch(()=>{});busy=false;}
}
module.exports={fields,run,facts,canonical,isBlocked};
if(require.main===module)run({action:process.argv[2]||'status'}).then(r=>console.log(JSON.stringify(r,null,2))).catch(e=>{console.error(e.message);process.exitCode=1;});
