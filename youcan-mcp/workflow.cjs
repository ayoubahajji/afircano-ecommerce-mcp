'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {z}=require('../schema.cjs');
const roles=['hero','benefits','use','offer'];
const slug=z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).min(3).max(100);
const https=z.string().url().refine(v=>v.startsWith('https://'));
const visibility=z.union([z.boolean(),z.literal('0'),z.literal('1'),z.literal(0),z.literal(1)]);
const isVisible=v=>v===true||v===1||v==='1';
const uuid=z.string().uuid();
const images=z.object(Object.fromEntries(roles.map(k=>[k,https]))).strict().refine(a=>new Set(Object.values(a)).size===4,'Four distinct images required');
const brief=z.object({name:z.string().trim().min(3).max(60),slug,price:z.number().int().positive(),country:z.enum(['TD','CI','BF','ML']),offerLabel:z.string().min(1).max(160),hook:z.string().min(1).max(180),images,faq:z.array(z.object({question:z.string().min(1),answer:z.string().min(1)})).max(8).default([]),publish:z.boolean().default(false)}).strict();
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
 for(const f of fs.readdirSync(this.root).filter(x=>x.endsWith('.json'))){const j=this.get(f.slice(0,-5));if(j.brief.slug===b.slug){if(hash(j.brief)!==hash(b))throw Error('Slug already has a different saved job. Choose a new slug or inspect existing job.');return this.summary(j)}}
 return this.summary(this.save({id:crypto.randomUUID(),brief:b,stage:'LOOKUP_PRODUCT'}));
 }
 summary(j){return {jobId:j.id,stage:j.stage,slug:j.brief.slug,price:j.brief.price,...(j.productId?{productId:j.productId}:{}),...(j.pageId?{pageId:j.pageId}:{}),...(j.publicUrl?{publicUrl:j.publicUrl}:{}),note:'Before every create, recheck the exact slug if any earlier attempt is uncertain. Use live YouCan schema before creating page.',next:({
 LOOKUP_PRODUCT:{tool:'youcan.get_product_by_slug',args:{slug:j.brief.slug,include:['images']}},
 CREATE_PRODUCT:{tool:'youcan.create_product',args:{name:j.brief.name,slug:j.brief.slug,price:j.brief.price,has_variants:false,track_inventory:false,description:'<p>'+esc(j.brief.hook)+'</p>',visibility:j.brief.publish,images:roles.map((k,order)=>({name:j.brief.images[k],type:1,order}))}},
 LOOKUP_PAGE:{tool:'youcan.list_pages',args:{q:j.brief.slug}},
 CREATE_PAGE:{tool:'youcan.create_builder_page',args:page(j.brief,j.productId)},
 VERIFY_PAGE:{tool:'youcan.get_page_builder',args:{id:j.pageId}},
 DONE:null
 })[j.stage]}}
 advance(id,event){
 const j=this.get(id),b=j.brief;
 if(event.kind==='product_missing'&&j.stage==='LOOKUP_PRODUCT'){j.stage='CREATE_PRODUCT'}
 else if(event.kind==='product'&&['LOOKUP_PRODUCT','CREATE_PRODUCT'].includes(j.stage)){
 const p=event.product;if(p.slug!==b.slug||p.name!==b.name||Number(p.price)!==b.price||p.has_variants!==false||b.publish&&!isVisible(p.visibility))throw Error('Existing product differs from brief. Do not overwrite it.');
 j.productId=uuid.parse(p.id);j.stage='LOOKUP_PAGE';
 }else if(event.kind==='page_missing'&&j.stage==='LOOKUP_PAGE')j.stage='CREATE_PAGE';
 else if(event.kind==='page'&&['LOOKUP_PAGE','CREATE_PAGE'].includes(j.stage)){
 if(event.page.slug!==b.slug)throw Error('Unexpected page slug');j.pageId=uuid.parse(event.page.id);j.publicUrl=event.page.public_url;j.stage='VERIFY_PAGE';
 }else if(event.kind==='verified'&&j.stage==='VERIFY_PAGE'){
 const p=event.page,expected=page(b,j.productId);
 if(p.id!==j.pageId||p.slug!==b.slug||isVisible(p.visibility)!==b.publish||JSON.stringify(p.sections.map(s=>s.name))!==JSON.stringify(expected.sections.map(s=>s.name))||p.settings?.['page-product-ids']?.[0]!==j.productId)throw Error('Page layout/binding mismatch');
 for(let i=0;i<p.sections.length;i++){const s=p.sections[i],e=expected.sections[i];if(s.name==='image'&&s.blocks?.parameters?.image!==e.blocks.parameters.image)throw Error('Unexpected page image');if(['image','link-button'].includes(s.name)&&s.blocks?.parameters?.['target-section']!==e.blocks.parameters['target-section'])throw Error('Order button target mismatch');if(s.name==='express-checkout-form'&&(s.blocks?.parameters?.['product-id']!==j.productId||s.blocks.parameters['button-text']!==e.blocks.parameters['button-text']))throw Error('Checkout product or price mismatch');}
 j.stage='DONE';
 }else throw Error('Unexpected event for current job stage; inspect status. Never replay uncertain saves.');
 return this.summary(this.save(j));
 }
}
const event=z.discriminatedUnion('kind',[
 z.object({kind:z.literal('product_missing')}),
 z.object({kind:z.literal('product'),product:z.object({id:uuid,name:z.string(),slug,price:z.number().positive(),has_variants:z.boolean(),visibility})}),
 z.object({kind:z.literal('page_missing')}),
 z.object({kind:z.literal('page'),page:z.object({id:uuid,slug,public_url:https.optional()})}),
 z.object({kind:z.literal('verified'),page:z.object({id:uuid,slug,visibility,settings:z.record(z.string(),z.unknown()),sections:z.array(z.object({name:z.string(),blocks:z.record(z.string(),z.any())}))})})
]);
module.exports={Jobs,brief,event,page,roles,uuid};
