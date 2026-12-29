'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process');
const {Client}=require('@modelcontextprotocol/sdk/client/index.js'),{StdioClientTransport}=require('@modelcontextprotocol/sdk/client/stdio.js');
async function main(){
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'afircano-portable-'));
 const env={...process.env,CUTLINE_MCP_HOME:path.join(temp,'projects')};delete env.CUTLINE_RUNTIME;
 const c=new Client({name:'portable-smoke',version:'1'});
 const t=new StdioClientTransport({command:process.execPath,args:[process.env.CUTLINE_TEST_SERVER||path.join(__dirname,'cutline-server.cjs')],env,stderr:'inherit'});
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
  const src=path.join(temp,'source.mp4'),hook=path.join(temp,'hook.mp4');
  assert.equal(spawnSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=size=108x192:rate=30:duration=5','-f','lavfi','-i','sine=frequency=440:duration=5','-metadata','comment=incidental fixture','-shortest','-y',src]).status,0);
  assert.equal(spawnSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=size=108x192:rate=30:duration=3','-vf','hue=h=90','-y',hook]).status,0);
  const reference=await call('source_reference',{source:src,time:.25,ratio:'9:16'});assert(fs.existsSync(reference.path));
  const refresh=await call('draft_hook_refresh',{name:'Native refresh fixture',source:src,hook,seconds:3});const rd=await wait(refresh.jobId);assert(rd.sourceOk,rd.sourceError);const ri=await call('inspect',{projectId:refresh.projectId,full:true});assert.equal(ri.project.clips.length,2);assert.equal(ri.project.clips.find(c=>c.track==='video').duration,5);const overlay=ri.project.clips.find(c=>c.track==='overlay');assert.equal(overlay.duration,3);assert.equal(overlay.audioMuted,true);
  const re=await call('deliver',{projectId:refresh.projectId,expectedRevision:rd.revision,reviewApproved:true,format:'mp4',height:192});const rv=await wait(re.jobId);assert(rv.verification);assert.equal(rv.duration,5);
  const meta=JSON.parse(spawnSync('ffprobe',['-v','error','-show_format','-show_streams','-of','json',rv.path],{encoding:'utf8'}).stdout);assert(!meta.format.tags.comment);assert(meta.streams.some(s=>s.codec_type==='audio'));
  const tail=spawnSync('ffmpeg',['-v','info','-ss','3.2','-i',src,'-ss','3.2','-i',rv.path,'-filter_complex','[0:v][1:v]psnr','-an','-f','null','-'],{encoding:'utf8'});assert.equal(tail.status,0,tail.stderr);const psnr=tail.stderr.match(/average:([\d.]+|inf)/);assert(psnr&&Number(psnr[1])>25,'Body must match original after Cutline overlay: '+psnr);
  const rangeJob=await call('draft_ad',{name:'Native source-range fixture',ratio:'9:16',footage:[src,src],footageRanges:[{in:2.5,duration:2.5},{in:0,duration:2.5}],motionOnly:true});const rangeDraft=await wait(rangeJob.jobId);assert(rangeDraft.sourceOk);const rangeProject=await call('inspect',{projectId:rangeJob.projectId,full:true});assert.equal(rangeProject.assets.length,1);assert.deepEqual(rangeProject.project.clips.map(c=>c.in),[2.5,0]);
  console.log('PASS actual Cutline native hook overlay, original audio, matching body after cut, fresh metadata, source reference and verified export');
  console.log('PASS '+(process.env.CUTLINE_TEST_SERVER?'installed Cutline wrapper':'bundled MIT runtime with no CUTLINE_RUNTIME')+': actual stdio MCP, draft, contact sheet and verified rendered MP4.');
 }finally{await c.close().catch(()=>{});fs.rmSync(temp,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;});
