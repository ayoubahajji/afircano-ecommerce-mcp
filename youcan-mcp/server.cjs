'use strict';
const path=require('node:path');
const {req,z}=require('../schema.cjs');
const {Jobs,brief,event,uuid,roles,draft}=require('./workflow.cjs');
const browser=require('./browser.cjs');
const {McpServer}=req('@modelcontextprotocol/sdk/server/mcp.js');
const {StdioServerTransport}=req('@modelcontextprotocol/sdk/server/stdio.js');
const root=process.env.YOUCAN_MCP_DATA||path.join(__dirname,'private');
const jobs=new Jobs(path.join(root,'jobs'));
const fields={action:z.enum(['status','start','advance','job','upload','upload_start','activate_test']),brief:brief.optional(),draft:draft.optional(),jobId:uuid.optional(),event:event.optional(),files:z.object(Object.fromEntries(roles.map(k=>[k,z.string()]))).strict().optional()};
async function run(a){
 if(a.action==='activate_test'){if(!a.jobId)throw Error('Existing job ID required');return jobs.activate(a.jobId)}
 if(a.action==='status')return browser.status();
 if(a.action==='upload_start'){if(!a.draft||!a.files)throw Error('draft and four local images required');const existing=jobs.find(a.draft.slug);if(existing){const {images,...saved}=existing.brief;if(JSON.stringify(saved)!==JSON.stringify(a.draft)){if(a.draft.publish&&!saved.publish&&JSON.stringify({...saved,publish:true})===JSON.stringify(a.draft))return jobs.activate(existing.id);throw Error('Slug is already assigned to a different brief');}return jobs.summary(existing);}const uploaded=await browser.upload(a.files,path.join(root,'uploads'));return jobs.start({...a.draft,images:uploaded.images});}
 if(a.action==='upload'){if(!a.files)throw Error('Four local image paths required');const result=await browser.upload(a.files,path.join(root,'uploads'));return {...result,productSaved:false,pageSaved:false,next:'Images only. Immediately call start with the four hosted URLs and AFIRCANO calculated price, then follow next connector actions until DONE or CONFLICT. Prefer upload_start to combine these steps.'}}
 if(a.action==='start'){if(!a.brief)throw Error('Product brief required');return jobs.start(a.brief)}
 if(a.action==='job')return jobs.summary(jobs.get(a.jobId));
 if(a.action==='advance'){if(!a.event)throw Error('Observed connector event required');return jobs.advance(a.jobId,a.event)}
}
if(require.main===module){
 const server=new McpServer({name:'youcan-fast',version:'0.3.0'},{instructions:'Run YouCan product and landing page jobs. Local upload uses dedicated signed-in browser. Execute returned next actions using connected YouCan tools, with seller authorization. Submit observed results only. Use upload_start for a full job with local images. Merely uploading is not complete. Follow next actions until DONE or CONFLICT; check page slug before creating new product, verify actual product and variant price, and verify native Pages checkout. Existing page with another product ID is a conflict, never overwrite automatically. Read current schema before page creation. Never replay uncertain writes; lookup by slug first. Product-test jobs default to live: verify saved page, disable inventory tracking, activate product, then publish page and re-read. Explicit publish:false is draft only. Activate an existing verified hidden job with activate_test when the seller asks to test it. No order or billing edits.'});
 server.registerTool('youcan_run',{description:'One durable YouCan workflow: status/login readiness, upload_start (four local images plus draft without images), start with name/slug/price/offer/hero-benefits-use-offer URLs, advance with observed connector facts, job status. New page uses real express checkout after hero and CTA.',inputSchema:fields},async input=>{try{return {content:[{type:'text',text:JSON.stringify(await run(z.object(fields).strict().parse(input)))}]}}catch(e){return {isError:true,content:[{type:'text',text:e.message}]}}});
 server.connect(new StdioServerTransport());
}
module.exports={fields,run};
