'use strict';
const path=require('node:path');
const {req,z}=require('../schema.cjs');
const {Jobs,brief,event,uuid,roles}=require('./workflow.cjs');
const browser=require('./browser.cjs');
const {McpServer}=req('@modelcontextprotocol/sdk/server/mcp.js');
const {StdioServerTransport}=req('@modelcontextprotocol/sdk/server/stdio.js');
const root=process.env.YOUCAN_MCP_DATA||path.join(__dirname,'private');
const jobs=new Jobs(path.join(root,'jobs'));
const fields={action:z.enum(['status','start','advance','job','upload']),brief:brief.optional(),jobId:uuid.optional(),event:event.optional(),files:z.object(Object.fromEntries(roles.map(k=>[k,z.string()]))).strict().optional()};
async function run(a){
 if(a.action==='status')return browser.status();
 if(a.action==='upload'){if(!a.files)throw Error('Four local image paths required');return browser.upload(a.files,path.join(root,'uploads'))}
 if(a.action==='start'){if(!a.brief)throw Error('Product brief required');return jobs.start(a.brief)}
 if(a.action==='job')return jobs.summary(jobs.get(a.jobId));
 if(a.action==='advance'){if(!a.event)throw Error('Observed connector event required');return jobs.advance(a.jobId,a.event)}
}
if(require.main===module){
 const server=new McpServer({name:'youcan-fast',version:'0.1.0'},{instructions:'Run YouCan product and landing page jobs. Local upload uses dedicated signed-in browser. Execute returned next actions using connected YouCan tools, with seller authorization. Submit observed results only. Check exact product by slug, create if absent, search exact page slug, create if absent, verify saved builder. Read current schema before page creation. Never replay uncertain writes; lookup by slug first. Page visibility follows explicit request. No order or billing edits.'});
 server.registerTool('youcan_run',{description:'One durable YouCan workflow: status/login readiness, upload four local images, start with name/slug/price/offer/hero-benefits-use-offer URLs, advance with observed connector facts, job status. New page uses real express checkout after hero and CTA.',inputSchema:fields},async input=>{try{return {content:[{type:'text',text:JSON.stringify(await run(z.object(fields).strict().parse(input)))}]}}catch(e){return {isError:true,content:[{type:'text',text:e.message}]}}});
 server.connect(new StdioServerTransport());
}
module.exports={fields,run};
