'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {z}=require('../schema.cjs');
const roles=['hero','benefits','use','offer'];
const slug=z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).min(3).max(100);
const https=z.string().url().refine(v=>v.startsWith('https://'));
const visibility=z.union([z.boolean(),z.literal('0'),z.literal('1'),z.literal(0),z.literal(1)]);
const isVisible=v=>v===true||v===1||v==='1';
const uuid=z.string().uuid();
const money=z.union([z.number(),z.string().regex(/^\d+(?:\.\d{1,2})?$/)]).transform(Number).pipe(z.number().nonnegative());
const booleanish=visibility.transform(isVisible);
const images=z.object(Object.fromEntries(roles.map(k=>[k,https]))).strict().refine(a=>new Set(Object.values(a)).size===4,'Four distinct images required');
const brief=z.object({name:z.string().trim().min(3).max(60),slug,price:z.number().int().positive(),country:z.enum(['TD','CI','BF','ML']),offerLabel:z.string().min(1).max(160),hook:z.string().min(1).max(180),images,faq:z.array(z.object({question:z.string().min(1),answer:z.string().min(1)})).max(8).default([]),publish:z.boolean().default(true)}).strict();
const esc=v=>v.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
function page(b,productId){
 const price=b.price.toLocaleString('fr-FR').replace(/\s/g,' ')+' '+'FCFA',form='PBS-'+b.slug+'-commande',accent='#9D7528';
 const target={type:'scroll-to-section','target-section':form,'target-external-section':'#'+form};
 const section=(id,name,parameters,style={})=>({id:'PBS-'+b.slug+'-'+id,name,blocks:{parameters,style}});
 const image=k=>section(k,'image',{image:b.images[k],...target},{'is-full-width':true,'image-alignment':'center','margin-top':0,'margin-bottom':0});
 const button=k=>section(k,'link-button',{content:'<strong>Je commande • '+price+'</strong>',...target},{'is-full-width':true,'background-color':accent,'text-color':'#FFFFFF','padding-top':16,'padding-bottom':16});
 const checkout=section('commande','express-checkout-form',{'product-id':productId,'show-product-price':true,'show-product-compare-at-price':false,'show-variants-selector':false,'show-bundles':false,'button-text':'JE COMMANDE • '+price,'express-checkout-form-header':'<h2>'+esc(b.hook)+'</h2><p>'+esc(b.offerLabel)+' • '+price+'<br>Paiement à la réception.</p>','express-checkout-form-pre-footer':'<p>Indiquez votre numéro joignable, votre ville, quartier et adresse.</p>','express-checkout-form-footer':'<p>Nous vous appellerons pour confirmer votre commande.</p>'},{'form-alignment':'center','price-text-color':accent});
 const faq=section('faq','html-editor',{htmlText:'<h2>Questions fréquentes</h2>'+b.faq.map(v=>'<h3>'+esc(v.question)+'</h3><p>'+esc(v.answer)+'</p>').join('')});
 return {name:b.name,slug:b.slug,visibility:b.publish,settings:{'page-direction':'ltr','page-product-ids':[productId],'is-full-width':false,width:820,'center-elements':true,'background-color':'#FFFBF3','font-family':'Lato','font-size-mobile':16,'content-alignment':'center','section-alignment':'center'},sections:[image('hero'),button('cta-haut'),checkout,image('benefits'),image('use'),...(b.faq.length?[faq]:[]),image('offer'),button('cta-bas')]};
}
function hash(o){return crypto.createHash('sha256').update(JSON.stringify(o)).digest('hex')}
class Jobs{
 constructor(root){this.root=root;fs.mkdirSync(root,{recursive:true,mode:0o700})}
 file(id){return path.join(this.root,uuid.parse(id)+'.json')}
 get(id){return JSON.parse(fs.readFileSync(this.file(id),'utf8'))}
 save(j){const f=this.file(j.id),tmp=f+'.'+crypto.randomUUID();fs.writeFileSync(tmp,JSON.stringify(j),{mode:0o600});fs.renameSync(tmp,f);return j}
 start(input){
 const b=brief.parse(input);
 for(const f of fs.readdirSync(this.root).filter(x=>x.endsWith('.json'))){const j=this.get(f.slice(0,-5));if(j.brief.slug===b.slug){if(hash(j.brief)!==hash(b)){if(b.publish&&!j.brief.publish&&hash({...j.brief,publish:true})===hash(b))return this.activate(j.id);throw Error('Slug already has a different saved job. Choose a new slug or inspect existing job.');}return this.summary(j)}}
 return this.summary(this.save({id:crypto.randomUUID(),brief:b,stage:'LOOKUP_PRODUCT'}));
 }
 activate(id){const j=this.get(id);j.brief.publish=true;j.stage='LOOKUP_PRODUCT';delete j.conflict;delete j.pageVerified;delete j.activationAttempted;delete j.pagePublishAttempted;return this.summary(this.save(j));}
 find(slugValue){for(const f of fs.readdirSync(this.root).filter(x=>x.endsWith('.json'))){const j=this.get(f.slice(0,-5));if(j.brief.slug===slugValue)return j;}}
 summary(j){const b=j.brief;
 const next=({
 LOOKUP_PRODUCT:{tool:'youcan.get_product_by_slug',args:{slug:b.slug,include:['images','variants']}},
 LOOKUP_PAGE_PRECREATE:{tool:'youcan.list_pages',args:{q:b.slug}},
 CREATE_PRODUCT:{tool:'youcan.create_product',args:{name:b.name,slug:b.slug,price:b.price,has_variants:false,track_inventory:false,description:'<p>'+esc(b.hook)+'</p>',visibility:false,images:roles.map((k,order)=>({name:b.images[k],type:1,order}))}},
 VERIFY_PRODUCT:{tool:'youcan.get_product_by_slug',args:{slug:b.slug,include:['images','variants']}},
 REPAIR_PRODUCT_PRICE:{tool:'youcan.update_product',args:{id:j.productId,price:b.price}},
 LOOKUP_PAGE:{tool:'youcan.list_pages',args:{q:b.slug}},
 READ_EXISTING_PAGE:{tool:'youcan.get_page_builder',args:{id:j.pageId}},
 CREATE_PAGE:{tool:'youcan.create_builder_page',args:{...page(b,j.productId),visibility:false}},
 ACTIVATE_PRODUCT:{tool:'youcan.update_product',args:{id:j.productId,visibility:true,track_inventory:false}},
 PUBLISH_PAGE:{tool:'youcan.update_page',args:{id:j.pageId,name:j.pageName||b.name,visibility:true}},
 VERIFY_PAGE:{tool:'youcan.get_page_builder',args:{id:j.pageId}},
 DONE:null,CONFLICT:null
 })[j.stage];
 return {jobId:j.id,stage:j.stage,slug:b.slug,price:b.price,publishRequested:b.publish,inventoryTracking:j.trackInventory,productSaved:!!j.productId,productPriceVerified:j.productPriceVerified===true,pageSaved:!!j.pageId,...(j.productId?{productId:j.productId}:{}),...(j.pageId?{pageId:j.pageId}:{}),...(j.publicUrl?{publicUrl:j.publicUrl}:{}),...(j.productVisibility!==undefined?{productVisibility:j.productVisibility}:{}),...(j.pageVisibility!==undefined?{pageVisibility:j.pageVisibility}:{}),...(j.conflict?{conflict:j.conflict}:{}),...(j.stage==='DONE'?{completion:j.pageVisibility===undefined?'SAVED_LEGACY_VERIFY_VISIBILITY':j.pageVisibility===true?'PUBLISHED':'SAVED_HIDDEN',message:j.pageVisibility===undefined?'Legacy saved job. Read the product and page IDs to verify current visibility.':j.pageVisibility===true?'Saved product and live landing page.':'Saved product and landing page in YouCan Pages; hidden, not publicly published.'}:{}),note:'Continue next calls until DONE or explicit CONFLICT: uploading images is not product/page completion. Verify exact slug before repeating any create; no uncertain writes. Read current page builder schema before creating. Provider seller authorization applies.',next};}
 advance(id,event){
 const j=this.get(id),b=j.brief;
 const conflict=(reason,details={})=>{j.stage='CONFLICT';j.conflict={reason,...details};return this.summary(this.save(j));};
 if(event.kind==='product_missing'&&j.stage==='LOOKUP_PRODUCT'){if(j.productId)return conflict('SAVED_PRODUCT_MISSING',{productId:j.productId});j.stage='LOOKUP_PAGE_PRECREATE'}
 else if(event.kind==='page_missing'&&j.stage==='LOOKUP_PAGE_PRECREATE'){j.stage='CREATE_PRODUCT'}
 else if(event.kind==='product_created'&&j.stage==='CREATE_PRODUCT'){j.productId=event.id;j.createdByJob=true;j.stage='VERIFY_PRODUCT'}
 else if(event.kind==='product_activated'&&j.stage==='ACTIVATE_PRODUCT'){j.activationAttempted=true;j.stage='VERIFY_PRODUCT'}
 else if(event.kind==='page_published'&&j.stage==='PUBLISH_PAGE'){j.pagePublishAttempted=true;j.stage='VERIFY_PAGE'}
 else if(event.kind==='price_updated'&&j.stage==='REPAIR_PRODUCT_PRICE'){j.priceRepairAttempted=true;j.stage='VERIFY_PRODUCT'}
 else if(event.kind==='product'&&['LOOKUP_PRODUCT','CREATE_PRODUCT','VERIFY_PRODUCT'].includes(j.stage)){
 const p=event.product;
 if(p.slug!==b.slug||p.name!==b.name||p.has_variants!==false)return conflict('PRODUCT_IDENTITY_MISMATCH',{expectedSlug:b.slug,actualSlug:p.slug,actualName:p.name,productId:p.id});
 if(j.productId&&p.id!==j.productId)return conflict('PRODUCT_ID_CHANGED',{expected:j.productId,actual:p.id});
 j.productId=uuid.parse(p.id);j.productVisibility=isVisible(p.visibility);j.trackInventory=p.track_inventory;
 if(j.stage==='CREATE_PRODUCT'){j.createdByJob=true;j.stage='VERIFY_PRODUCT';return this.summary(this.save(j));}
 if(!p.variants?.length){j.stage='VERIFY_PRODUCT';j.productPriceVerified=false;return this.summary(this.save(j));}
 if(Number(p.price)!==b.price||p.variants.some(v=>Number(v.price)!==b.price)){
  j.productPriceVerified=false;
  if(j.createdByJob&&!j.priceRepairAttempted&&!(p.compare_at_price!=null&&Number(p.compare_at_price)<=b.price)){j.stage='REPAIR_PRODUCT_PRICE';return this.summary(this.save(j));}
  return conflict('PRODUCT_PRICE_MISMATCH',{expected:b.price,actual:p.price,variantPrices:p.variants?.map(v=>v.price),productId:p.id});
 }
 if(p.currency&& !['XAF','XOF'].includes(p.currency.code))return conflict('STORE_CURRENCY_MISMATCH',{actual:p.currency.code});
 j.productPriceVerified=true;
 if(b.publish&&p.track_inventory===undefined){j.stage='VERIFY_PRODUCT';return this.summary(this.save(j));}
 if(j.pageVerified&&b.publish){if(!j.productVisibility||j.trackInventory!==false){if(j.activationAttempted)return conflict('PRODUCT_ACTIVATION_FAILED',{visibility:j.productVisibility,trackInventory:j.trackInventory});j.stage='ACTIVATE_PRODUCT';}else j.stage=j.pageVisibility?'DONE':'PUBLISH_PAGE';}
 else j.stage='LOOKUP_PAGE';
 }else if(event.kind==='page_missing'&&j.stage==='LOOKUP_PAGE')j.stage='CREATE_PAGE';
 else if(event.kind==='page'&&['LOOKUP_PAGE_PRECREATE','LOOKUP_PAGE','CREATE_PAGE'].includes(j.stage)){
 if(event.page.slug!==b.slug)return conflict('UNEXPECTED_PAGE_SLUG',{actual:event.page.slug});
 j.pageId=uuid.parse(event.page.id);j.publicUrl=event.page.public_url;j.stage=j.stage==='LOOKUP_PAGE_PRECREATE'?'READ_EXISTING_PAGE':'VERIFY_PAGE';
 }else if(event.kind==='verified'&&['VERIFY_PAGE','READ_EXISTING_PAGE'].includes(j.stage)){
 const p=event.page,checkout=p.sections.find(s=>s.name==='express-checkout-form');
 if(p.id!==j.pageId||p.slug!==b.slug)return conflict('PAGE_IDENTITY_MISMATCH');
 j.pageVisibility=isVisible(p.visibility);j.pageName=p.name||b.name;
 const bound=checkout?.blocks?.parameters?.['product-id'];
 if(!j.productId||bound!==j.productId||p.settings?.['page-product-ids']?.[0]!==j.productId)return conflict('EXISTING_PAGE_PRODUCT_MISMATCH',{pageId:j.pageId,expectedProductId:j.productId||null,actualProductId:bound||null,actualVisibility:j.pageVisibility,explanation:'Existing page has a different checkout product. Do not create duplicates, overwrite or rebind without the seller choosing the intended product.'});
 const expected=page(b,j.productId);
 if(!b.publish&&j.pageVisibility)return conflict('PAGE_ALREADY_LIVE',{actual:true,expected:false,pageId:j.pageId});
 if(JSON.stringify(p.sections.map(s=>s.name))!==JSON.stringify(expected.sections.map(s=>s.name)))return conflict('PAGE_LAYOUT_MISMATCH',{actual:p.sections.map(s=>s.name),expected:expected.sections.map(s=>s.name)});
 for(let i=0;i<p.sections.length;i++){const s=p.sections[i],e=expected.sections[i];if(s.name==='image'&&s.blocks?.parameters?.image!==e.blocks.parameters.image)return conflict('PAGE_IMAGE_MISMATCH',{index:i});if(['image','link-button'].includes(s.name)&&s.blocks?.parameters?.['target-section']!==e.blocks.parameters['target-section'])return conflict('PAGE_CTA_MISMATCH',{index:i});if(s.name==='express-checkout-form'&&s.blocks.parameters['button-text']!==e.blocks.parameters['button-text'])return conflict('PAGE_PRICE_MISMATCH',{actual:s.blocks.parameters['button-text'],expected:e.blocks.parameters['button-text']});}
 j.pageVerified=true;j.productPriceVerified=true;
 if(b.publish){if(!j.productVisibility||j.trackInventory!==false){if(j.activationAttempted)return conflict('PRODUCT_ACTIVATION_FAILED');j.stage='ACTIVATE_PRODUCT';}else if(!j.pageVisibility){if(j.pagePublishAttempted)return conflict('PAGE_PUBLISH_FAILED');j.stage='PUBLISH_PAGE';}else j.stage='DONE';}else j.stage='DONE';
 }else throw Error('Unexpected event for current job stage; inspect status. Never replay uncertain saves.');
 return this.summary(this.save(j));
 }

}
const event=z.discriminatedUnion('kind',[
 z.object({kind:z.literal('product_missing')}),
 z.object({kind:z.literal('product_created'),id:uuid}),
 z.object({kind:z.literal('price_updated')}),
 z.object({kind:z.literal('product_activated')}),
 z.object({kind:z.literal('page_published')}),
 z.object({kind:z.literal('product'),product:z.object({id:uuid,name:z.string(),slug,price:money,compare_at_price:money.nullish(),currency:z.object({code:z.string()}).optional(),variants:z.array(z.object({price:money})).optional(),has_variants:booleanish,track_inventory:booleanish.optional(),visibility})}),
 z.object({kind:z.literal('page_missing')}),
 z.object({kind:z.literal('page'),page:z.object({id:uuid,slug,public_url:https.optional()})}),
 z.object({kind:z.literal('verified'),page:z.object({id:uuid,name:z.string().optional(),slug,visibility,settings:z.record(z.string(),z.unknown()),sections:z.array(z.object({name:z.string(),blocks:z.record(z.string(),z.any())}))})})
]);
module.exports={Jobs,brief,event,page,roles,uuid,draft:brief.omit({images:true})};
