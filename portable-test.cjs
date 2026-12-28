'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process');
const {Client}=require('@modelcontextprotocol/sdk/client/index.js'),{StdioClientTransport}=require('@modelcontextprotocol/sdk/client/stdio.js');
async function main(){
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'afircano-portable-'));
 const env={...process.env,CUTLINE_MCP_HOME:path.join(temp,'projects')};delete env.CUTLINE_RUNTIME;
 const c=new Client({name:'portable-smoke',version:'1'});
 const t=new StdioClientTransport({command:process.execPath,args:[path.join(__dirname,'cutline-server.cjs')],env,stderr:'inherit'});
 try{
  const clip=path.join(temp,'motion.mp4');
  const r=spawnSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=size=96x160:rate=30:duration=1','-pix_fmt','yuv420p','-y',clip],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);
  await c.connect(t);const list=await c.listTools();assert(list.tools.some(x=>x.name==='draft_ad'));
  const call=async(name,args)=>{const x=await c.callTool({name,arguments:args});assert(!x.isError,x.content?.[0]?.text);return x.structuredContent||JSON.parse(x.content[0].text);};
  const wait=async(jobId)=>{for(let i=0;i<20;i++){const j=await call('job',{jobId,waitSeconds:5});if(j.status==='done')return j.result;if(j.status!=='running')throw Error(j.error||j.status);}throw Error('Smoke job timeout');};
  const draft=await call('draft_ad',{name:'Portable synthetic test',ratio:'9:16',footage:[clip],motionOnly:true,captions:'none',framing:'cover'});
  const d=await wait(draft.jobId);assert(d.sourceOk);assert(fs.existsSync(d.contactSheet));
  const exp=await call('deliver',{projectId:draft.projectId,expectedRevision:d.revision,reviewApproved:true,format:'mp4',height:360});
  const v=await wait(exp.jobId);assert(fs.existsSync(v.path));assert.equal(v.height,360);assert(v.verification);
  console.log('PASS bundled MIT runtime with no CUTLINE_RUNTIME: actual stdio MCP, draft, contact sheet and verified rendered MP4.');
 }finally{await c.close().catch(()=>{});fs.rmSync(temp,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;});
