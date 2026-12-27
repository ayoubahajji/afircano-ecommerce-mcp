'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
const schema=require('./youcan-schema-keys.json');
const roles=['hero','benefits','use','offer'];
const layouts=['image','link-button','express-checkout-form','image','image','html-editor','image','link-button','html-editor'];
const palettes={
 'navy-red':{accent:'#C8323D',description:'premium deep navy, warm cream, and restrained red CTA accents'},
 'turquoise-orange':{accent:'#087A88',description:'deep turquoise, clean white and warm orange accents'},
 'gold':{accent:'#9D7528',description:'warm cream, charcoal and elegant muted gold accents'}
};
const clean=s=>s.trim();
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const displayPrice=(n,currency='FCFA')=>String(n).replace(/\B(?=(\d{3})+(?!\d))/g,' ')+' '+(['XAF','XOF'].includes(currency)?'FCFA':currency);
function design(operations,a){
 const {r,c,q}=operations.task(a.taskId,a.worker,'landing_page'),m=q.pricing.markets[a.country];
 if(!m)throw Error('Country not supported by current approved pricing policy.');
 if(!path.isAbsolute(a.referenceImage)||!fs.statSync(a.referenceImage).isFile())throw Error('Use the inspected exact supplier-product image.');
 if(!['.png','.jpg','.jpeg','.webp'].includes(path.extname(a.referenceImage).toLowerCase()))throw Error('Expected a PNG, JPEG or WebP product reference.');
 if(a.benefits.some(b=>!clean(b))||a.steps.some(b=>!clean(b)))throw Error('Supply factual benefits and use steps.');
 const palette=palettes[a.palette],price=displayPrice(m.price,m.currency),offer='Lot de '+c.piecesPerOffer+' '+(c.piecesPerOffer===1?'pièce':'pièces');
 const common=(process.env.AFIRCANO_BRAND||'AFIRCANO')+' French mobile commerce image. Portrait 2:3, '+palette.description+'. Exact reference product: '+a.productIdentity+'. Preserve selected variant, color, shape, construction, controls and packaging. Included in one offer: '+c.boxContents+'. Show '+offer+' only, never imaginary extras. High-contrast large legible French typography; one dominant realistic product photo; minimal fine text. Do not invent reviews, ratings, certificates, scarcity, guarantees or performance results. No browser UI. Use the French text verbatim, check accents and digits.';
 const instructions=[
  'HERO: bold problem-first scene, show exact product clearly in the foreground and realistic context. Headline: « '+a.hook+' ». Brand: '+(process.env.AFIRCANO_BRAND||'AFIRCANO')+'. Offer: « '+offer+' • '+price+' ».',
  'BENEFITS: new photographic composition with separate truthful visual details or closeups, not a repeated hero. Show only these supplied features/benefits: '+a.benefits.map(x=>'« '+x+' »').join(' ; ')+'. No before/after proof fabrication.',
  'HOW TO USE: distinct composition, accurate sequential visual instructions: '+a.steps.map((x,i)=>'« '+(i+1)+'. '+x+' »').join(' ; ')+'. Depict plausible operation, no imaginary attachments.',
  'FINAL OFFER: clean flat-lay of the exact included pieces/accessories, quantity unambiguous. Text: « '+offer+' • '+price+' »; « Livraison comprise. Paiement à la réception. »; « 1. Commandez  2. Confirmez par téléphone  3. Recevez votre commande. »'
 ];
 const scenes=instructions.map(x=>common+' '+x);
 const folder=path.join(operations.folder(r),a.country,'design-'+crypto.randomUUID().slice(0,8));fs.mkdirSync(folder,{recursive:true});
 const flow={project:'afircano-'+r.id.slice(0,8)+'-r'+r.revision+'-'+a.country.toLowerCase()+'-landing',aspect_ratio:'2:3',scenes,references:[{name:'exact_product',image:a.referenceImage,kind:'object'}],scene_references:roles.map(()=>['exact_product'])};
 const brief={candidateId:r.id,revision:r.revision,country:a.country,price:m.price,currency:m.currency,quantity:c.piecesPerOffer,offerLabel:offer,accentColor:palette.accent,hook:a.hook,productIdentity:a.productIdentity,referenceImage:a.referenceImage,visualOrder:roles,layout:layouts,flowTool:'google_flow.flow_agent_images',flowArgs:flow,checks:['Verify exact product and quantity in every composition','Read all French image text and price at phone width','Confirm actual usage/features; generated imagery is illustration, not verified performance evidence','Preserve original PNG/JPEG and use optimized distinct WebP for upload','Use live HTML for checkout and FAQ; no fabricated reviews']};
 const briefFile=path.join(folder,'landing-design.json');fs.writeFileSync(briefFile,JSON.stringify(brief,null,2));
 return {status:'design_plan_only',briefFile,price:m.price,currency:m.currency,quantity:c.piecesPerOffer,offerLabel:offer,accentColor:palette.accent,visualOrder:roles,flowTool:brief.flowTool,flowArgs:flow,checks:brief.checks,note:'Prices are based on current approved AFIRCANO formula. User-supplied features must have genuine source evidence. No generation or upload occurred.'};
}
function binary(name){return process.env[name.toUpperCase()+'_PATH']||name;}
function run(name,args){const r=spawnSync(binary(name),args,{encoding:'utf8',timeout:120000,maxBuffer:1024*1024});if(r.status!==0)throw Error(name+' failed: '+String(r.stderr||r.error||'unknown').slice(0,400));return r.stdout;}
function dimensions(f){const p=JSON.parse(run('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=width,height,codec_name','-of','json',f]));const x=p.streams?.[0];if(!x?.width||!x.height)throw Error('Not a readable image');return x;}
function assets(operations,a){
 const {r}=operations.task(a.taskId,a.worker,'landing_page');
 const files=roles.map(k=>a.images[k]);
 for(const f of files)if(!path.isAbsolute(f)||!fs.statSync(f).isFile()||!['.png','.jpeg','.jpg','.webp'].includes(path.extname(f).toLowerCase()))throw Error('Expected four existing PNG/JPEG/WebP image files.');
 if(new Set(files.map(hash)).size!==4)throw Error('Four distinct source images required.');
 const folder=path.join(operations.folder(r),'assets-'+crypto.randomUUID().slice(0,8));fs.mkdirSync(folder,{recursive:true});
 const out={};
 for(const [i,f] of files.entries()){
  const source=dimensions(f),dest=path.join(folder,roles[i]+'.webp');
  // Only rescale for web delivery, no crop, compositing or content changes.
  run('ffmpeg',['-v','error','-nostdin','-i',f,'-frames:v','1','-vf',"scale=w='min(1024,iw)':h=-1",'-c:v','libwebp','-quality','82','-compression_level','6','-y',dest]);
  const d=dimensions(dest);if(d.codec_name!=='webp')throw Error('WebP conversion failed');
  out[roles[i]]={source:f,file:dest,width:d.width,height:d.height,bytes:fs.statSync(dest).size,sourceWidth:source.width,sourceHeight:source.height};
 }
 if(new Set(roles.map(k=>hash(out[k].file))).size!==4)throw Error('Optimized images are not distinct');
 const manifest=path.join(folder,'assets.json');fs.writeFileSync(manifest,JSON.stringify(out,null,2));
 return {status:'local_assets_only',manifest,images:out,next:'Inspect exact product, text, price and quantity; upload only approved assets. YouCan needs actual HTTPS hosted URLs, not these local paths.'};
}
function validatePage(page,config){
 const checks=[];
 const ok=(name,pass)=>checks.push({name,pass:Boolean(pass)});
 const sec=Array.isArray(page?.sections)?page.sections:[],setting=page?.settings||{},checkout=sec.find(x=>x.name==='express-checkout-form'),params=checkout?.blocks?.parameters||{};
 const expectedPrice=displayPrice(config.price_fcfa,config.currency_label||"FCFA");
 ok('Exact nine-section saved layout',sec.map(x=>x.name).join('|')===layouts.join('|'));
 ok('Unique section IDs',sec.every(x=>typeof x.id==='string'&&x.id.length)&&new Set(sec.map(x=>x.id)).size===sec.length);
 const imageSec=sec.filter(x=>x.name==='image');
 const urls=imageSec.map(x=>x.blocks?.parameters?.image);
 ok('Four distinct exact hosted HTTPS images',urls.length===4&&new Set(urls).size===4&&roles.every((k,i)=>urls[i]===config.images[k]&&typeof urls[i]==='string'&&urls[i].startsWith('https://')));
 ok('Exact checkout and page product UUID',params['product-id']===config.product_id&&Array.isArray(setting['page-product-ids'])&&setting['page-product-ids'].length===1&&setting['page-product-ids'][0]===config.product_id);
 ok('One offer, no variants, bundles or compare-at',params['show-variants-selector']===false&&params['show-bundles']===false&&params['show-product-compare-at-price']===false&&params['show-product-price']===true);
 const ctas=sec.filter(x=>x.name==='link-button');
 ok('Both CTAs return to checkout',ctas.length===2&&ctas.every(x=>x.blocks?.parameters?.['target-section']===checkout?.id)&&ctas[1]?.blocks?.parameters?.['sticky-mobile']===true);
 ok('Approved price on form and both CTAs',String(params['button-text']).includes(expectedPrice)&&String(params['express-checkout-form-header']).includes(expectedPrice)&&ctas.length===2&&ctas.every(x=>String(x.blocks?.parameters?.content).includes(expectedPrice)));
 ok('Offer and COD explanation',String(params['express-checkout-form-header']).includes('Paiement à la réception')&&String(params['express-checkout-form-header']).includes('Livraison comprise')&&String(params['express-checkout-form-header']).includes(config.offer_label.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#x27;')));
 const invalid=[];
 for(const k of Object.keys(setting))if(!schema.settings[k])invalid.push('settings.'+k);
 for(const [i,x] of sec.entries()){
  const def=schema.sections[x.name];if(!def){invalid.push('sections.'+i);continue;}
  for(const [b,v] of Object.entries(x.blocks||{}))for(const k of Object.keys(v||{}))if(!def[b]?.[k])invalid.push('sections.'+i+'.'+b+'.'+k);
 }
 ok('Known YouCan schema field names',invalid.length===0);
 const raw=JSON.stringify(page);
 ok('No unresolved template placeholders or script elements',!raw.includes('__')&&!/<script\b|<style\b|javascript:|@import\b/i.test(raw));
 return {status:checks.every(x=>x.pass)?'LOCAL_PASS_LIVE_QA_PENDING':'LOCAL_FAIL',passed:checks.filter(x=>x.pass).length,total:checks.length,checks,invalidSchemaKeys:invalid,liveQaRequired:['Actual product SKU and backend price/quantity','All four hosted images load; correct content, text, price and product identity at 390px','Correct checkout city/country restriction and exactly name, phone, address fields','CTA navigation, no overflow, usable order button','No real order submission; separate seller authorization for publication'],note:'Static checks do not verify visual images, actual checkout, city restriction, rendered page or live store state.'};
}
function validateDraft(operations,a){
 const {r}=operations.task(a.taskId,a.worker,'landing_page');
 const root=fs.realpathSync(operations.folder(r)),file=fs.realpathSync(a.pageImport);
 if(!file.startsWith(root+path.sep)||path.basename(file)!=='youcan-import.json')throw Error('Use current candidate revision landing draft.');
 const manifest=JSON.parse(fs.readFileSync(path.join(path.dirname(file),'manifest.json'),'utf8'));
 if(manifest.candidateId!==r.id||manifest.revision!==r.revision||fs.realpathSync(manifest.pageImport)!==file)throw Error('Draft manifest mismatch');
 const config=JSON.parse(fs.readFileSync(path.join(path.dirname(file),'config.json'),'utf8'));
 const result=validatePage(JSON.parse(fs.readFileSync(file,'utf8')),config);
 return {pageImport:file,...result};
}
module.exports={design,assets,validatePage,validateDraft,palettes};
