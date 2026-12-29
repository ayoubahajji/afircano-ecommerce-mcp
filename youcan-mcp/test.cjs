'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {Jobs,brief,event,page}=require('./workflow.cjs');
const {req}=require('../schema.cjs');
const {Client}=req('@modelcontextprotocol/sdk/client/index.js'),{StdioClientTransport}=req('@modelcontextprotocol/sdk/client/stdio.js');
(async()=>{
const root=fs.mkdtempSync(path.join(os.tmpdir(),'youcan-test-'));
try{
 const j=new Jobs(root),b=brief.parse({name:'Produit fixture',slug:'fixture-test',price:23000,country:'TD',offerLabel:'1 produit',hook:'Un geste simple',images:{hero:'https://example.com/h.webp',benefits:'https://example.com/b.webp',use:'https://example.com/u.webp',offer:'https://example.com/o.webp'},faq:[{question:'Que recevoir ?',answer:'Un produit.'}]});
 const start=j.start(b),id=start.jobId;assert.equal(j.start(b).jobId,id);
 assert.throws(()=>j.start({...b,price:20000}),/different/);
 assert.equal(j.advance(id,{kind:'product_missing'}).next.tool,'youcan.create_product');
 const pid=crypto.randomUUID(),pageId=crypto.randomUUID();
 const product={id:pid,slug:b.slug,name:b.name,price:b.price,has_variants:false,visibility:false};
 assert.throws(()=>j.advance(id,{kind:'product',product:{...product,price:1}}),/differs/);
 assert.equal(j.advance(id,{kind:'product',product}).stage,'LOOKUP_PAGE');
 const next=j.advance(id,{kind:'page_missing'}).next.args;
 assert.equal(next.visibility,false);assert.equal(next.sections[2].name,'express-checkout-form');assert.equal(next.sections[2].blocks.parameters['product-id'],pid);assert.equal(next.sections.filter(s=>s.name==='image').length,4);
 assert.equal(j.advance(id,{kind:'page',page:{id:pageId,slug:b.slug}}).stage,'VERIFY_PAGE');
 assert.throws(()=>j.advance(id,{kind:'verified',page:{id:pageId,slug:b.slug,visibility:'0',settings:next.settings,sections:next.sections.slice(1)}}),/mismatch/);
 assert.equal(j.advance(id,event.parse({kind:'verified',page:{id:pageId,slug:b.slug,visibility:'0',settings:next.settings,sections:next.sections}})).stage,'DONE');
 assert.equal(new Jobs(root).start(b).stage,'DONE');
 const client=new Client({name:'test',version:'1'});await client.connect(new StdioClientTransport({command:process.execPath,args:[path.join(__dirname,'server.cjs')],env:{...process.env,YOUCAN_MCP_DATA:path.join(root,'mcp')},stderr:'ignore'}));
 try{assert.equal((await client.listTools()).tools.length,1);const r=await client.callTool({name:'youcan_run',arguments:{action:'start',brief:b}});assert(!r.isError);assert.equal(JSON.parse(r.content[0].text).stage,'LOOKUP_PRODUCT')}finally{await client.close()}
 console.log('PASS durable jobs, duplicate slug, price and checkout binding, four-image layout, saved builder verification, standalone stdio MCP');
}finally{fs.rmSync(root,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
